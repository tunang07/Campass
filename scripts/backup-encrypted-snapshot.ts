import fs from 'node:fs';
import path from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import dotenv from 'dotenv';
import { sql } from 'drizzle-orm';
import {
  closeDatabaseConnections,
  createDatabaseConnection,
  extractQueryRows,
} from '../src/db/index';
import { runDatabaseMigrations } from '../src/db/migrate-runner';
import { putObjectToOciS3 } from '../src/lib/oci/s3-sigv4';
import {
  decryptBackupStream,
  encryptBackupStream,
} from './lib/authenticated-backup-stream.mjs';

/**
 * Đầy đủ 26/26 bảng nghiệp vụ của CamPass (Phase 2..E5 & Migration 0013)
 * được sắp xếp theo đúng thứ tự phụ thuộc khóa ngoại (parent -> child) để
 * khôi phục tuần tự không vấp lỗi FK constraint.
 */
export const TABLES_IN_BACKUP_ORDER = [
  'cities',
  'city_districts',
  'city_safe_spots',
  'hanoi_landmarks',
  'categories',
  'auth_accounts',
  'users',
  'listing_bundles',
  'listings',
  'conversations',
  'messages',
  'meetup_appointments',
  'reviews',
  'favorites',
  'listing_wishlists',
  'reports',
  'edu_otps',
  'rate_limits',
  'camcoin_ledger_entries',
  'edu_verification_tombstones',
  'admin_audit_logs',
  'media_assets',
  'outbox_events',
  'notification_channels',
  'user_trust_events',
  'price_offers',
  'wanted_requests',
  'wanted_pitches',
  'giveaway_claims',
  'phone_reveal_audit_logs',
] as const;

export interface VerifiedSnapshotPayload {
  project: string;
  version: string;
  format: 'CAMPASS_BK_V2';
  createdAt: string;
  tableCount: number;
  totalRows: number;
  tables: Record<string, unknown[]>;
}

/**
 * Đọc, giải mã luồng `CAMPASS_BK_V2` (AES-256-GCM 64KB), giải nén gzip và kiểm chứng
 * toàn vẹn 100% đủ 26 bảng nghiệp vụ + tổng số bản ghi của tệp snapshot.
 */
export async function verifyEncryptedSnapshotFile(params: {
  filePath: string;
  passphrase: string;
  expectedTotalRows?: number;
}): Promise<VerifiedSnapshotPayload> {
  const chunks: Buffer[] = [];
  const collector = new PassThrough();
  collector.on('data', (chunk: Buffer) => {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  });

  await decryptBackupStream(
    fs.createReadStream(params.filePath),
    collector,
    params.passphrase
  );

  const gzippedPayload = Buffer.concat(chunks);
  const parsed = JSON.parse(
    zlib.gunzipSync(gzippedPayload).toString('utf8')
  ) as VerifiedSnapshotPayload;

  if (parsed.tableCount !== TABLES_IN_BACKUP_ORDER.length) {
    throw new Error(
      `Encrypted snapshot tableCount mismatch: expected ${TABLES_IN_BACKUP_ORDER.length}, got ${String(parsed.tableCount)}`
    );
  }

  let computedRows = 0;
  for (const tbl of TABLES_IN_BACKUP_ORDER) {
    const rows = parsed.tables?.[tbl];
    if (!Array.isArray(rows)) {
      throw new Error(`Encrypted snapshot missing table payload: public.${tbl}`);
    }
    computedRows += rows.length;
  }

  if (computedRows !== parsed.totalRows) {
    throw new Error(
      `Encrypted snapshot row sum mismatch: header=${String(parsed.totalRows)}, actual=${String(computedRows)}`
    );
  }

  if (
    params.expectedTotalRows !== undefined &&
    parsed.totalRows !== params.expectedTotalRows
  ) {
    throw new Error(
      `Encrypted snapshot expectedTotalRows mismatch: expected=${String(params.expectedTotalRows)}, actual=${String(parsed.totalRows)}`
    );
  }

  return parsed;
}

async function main(): Promise<void> {
  dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true });
  dotenv.config({ path: path.resolve(process.cwd(), '.env'), quiet: true });

  const encryptionKey = (
    process.env.BACKUP_ENCRYPTION_KEY ??
    process.env.ENCRYPTION_KEY_V1_HEX ??
    ''
  ).trim();
  if (!encryptionKey) {
    throw new Error(
      'Missing BACKUP_ENCRYPTION_KEY or ENCRYPTION_KEY_V1_HEX for encrypted snapshot.'
    );
  }

  try {
    await runDatabaseMigrations();
    const database = createDatabaseConnection();

    const tablesPayload: Record<string, unknown[]> = {};
    let totalRows = 0;

    for (const tbl of TABLES_IN_BACKUP_ORDER) {
      const raw = await database.execute(
        sql.raw(`SELECT * FROM public.${tbl}`)
      );
      const rows = extractQueryRows<Record<string, unknown>>(raw);
      tablesPayload[tbl] = rows;
      totalRows += rows.length;
    }

    const snapshot: VerifiedSnapshotPayload = {
      project: 'CAMPASS-HN-V5',
      version: '5.5.0',
      format: 'CAMPASS_BK_V2',
      createdAt: new Date().toISOString(),
      tableCount: TABLES_IN_BACKUP_ORDER.length,
      totalRows,
      tables: tablesPayload,
    };

    const compressedBuffer = zlib.gzipSync(
      Buffer.from(JSON.stringify(snapshot), 'utf8')
    );

    const outDir = path.resolve(process.cwd(), 'backups');
    fs.mkdirSync(outDir, { recursive: true });
    const outFile = path.join(outDir, 'campass_v5_snapshot.json.gz.cbk2');

    const encStats = await encryptBackupStream(
      Readable.from([compressedBuffer]),
      fs.createWriteStream(outFile),
      encryptionKey
    );

    // Kiểm chứng giải mã & tính toàn vẹn đủ 26 bảng ngay lập tức (Round-Trip Restore Proof)
    const verified = await verifyEncryptedSnapshotFile({
      filePath: outFile,
      passphrase: encryptionKey,
      expectedTotalRows: totalRows,
    });

    let ociBackupKey: string | null = null;
    const ociEndpoint = (process.env.OCI_S3_ENDPOINT ?? '').trim();
    const ociBackupBucket = (process.env.OCI_S3_BACKUP_BUCKET ?? '').trim();
    const ociRegion = (process.env.OCI_S3_REGION ?? 'ap-singapore-1').trim();
    const ociAccessKeyId = (process.env.OCI_S3_ACCESS_KEY_ID ?? '').trim();
    const ociSecretAccessKey = (process.env.OCI_S3_SECRET_ACCESS_KEY ?? '').trim();

    if (
      ociEndpoint &&
      ociBackupBucket &&
      ociAccessKeyId &&
      ociSecretAccessKey
    ) {
      const stamp = new Date()
        .toISOString()
        .replace(/[:.]/g, '-')
        .replace('T', '_')
        .replace('Z', '');
      ociBackupKey = `snapshots/campass-${stamp}.json.gz.cbk2`;
      await putObjectToOciS3({
        config: {
          endpoint: ociEndpoint,
          region: ociRegion || 'ap-singapore-1',
          bucket: ociBackupBucket,
          accessKeyId: ociAccessKeyId,
          secretAccessKey: ociSecretAccessKey,
        },
        objectKey: ociBackupKey,
        body: fs.readFileSync(outFile),
        contentType: 'application/octet-stream',
        cacheControl: 'no-store',
      });
    }

    console.info('[CamPass Encrypted Snapshot Verified (CAMPASS_BK_V2)]', {
      file: outFile,
      tablesBackedUp: verified.tableCount,
      totalRowsBackedUp: verified.totalRows,
      encryptedBytes: encStats.bytesOut,
      chunksProcessed: encStats.chunksProcessed,
      ociBackupBucket: ociBackupKey ? ociBackupBucket : null,
      ociBackupKey,
    });
  } finally {
    await closeDatabaseConnections();
  }
}

const isDirectCliExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectCliExecution) {
  main().catch((err: unknown) => {
    console.error('[CamPass Backup Failed]', err);
    process.exit(1);
  });
}
