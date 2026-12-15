import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import dotenv from 'dotenv';
import { sql } from 'drizzle-orm';
import {
  closeDatabaseConnections,
  createDatabaseConnection,
  extractQueryRows,
} from '../src/db/index';
import { runDatabaseMigrations } from '../src/db/migrate-runner';
import { decryptSensitiveText, encryptSensitiveText } from '../src/lib/crypto';
import { putObjectToOciS3 } from '../src/lib/oci/s3-sigv4';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true });
dotenv.config({ path: path.resolve(process.cwd(), '.env'), quiet: true });

const TABLES_IN_BACKUP_ORDER = [
  'hanoi_landmarks',
  'categories',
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
] as const;

async function main(): Promise<void> {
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

    const snapshot = {
      project: 'CAMPASS-HN-V4',
      version: '4.0.0',
      createdAt: new Date().toISOString(),
      tableCount: TABLES_IN_BACKUP_ORDER.length,
      totalRows,
      tables: tablesPayload,
    };

    const compressedBase64 = zlib
      .gzipSync(Buffer.from(JSON.stringify(snapshot), 'utf8'))
      .toString('base64');

    const encryptedEnvelope = encryptSensitiveText(compressedBase64, {
      preferredVersion: 'v1',
    });

    const outDir = path.resolve(process.cwd(), 'backups');
    fs.mkdirSync(outDir, { recursive: true });
    const outFile = path.join(outDir, 'campass_v4_initial_backup.enc');
    fs.writeFileSync(outFile, encryptedEnvelope, 'utf8');

    // Kiểm chứng giải mã toàn vẹn ngay lập tức (Round-trip Restore Verification)
    const decryptedBase64 = decryptSensitiveText(
      fs.readFileSync(outFile, 'utf8')
    );
    const restoredJson = JSON.parse(
      zlib.gunzipSync(Buffer.from(decryptedBase64, 'base64')).toString('utf8')
    ) as { tableCount: number; totalRows: number };

    if (
      restoredJson.tableCount !== 15 ||
      restoredJson.totalRows !== totalRows
    ) {
      throw new Error('Encrypted backup verification mismatch');
    }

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
      ociBackupKey = `snapshots/campass-${stamp}.enc`;
      await putObjectToOciS3({
        config: {
          endpoint: ociEndpoint,
          region: ociRegion || 'ap-singapore-1',
          bucket: ociBackupBucket,
          accessKeyId: ociAccessKeyId,
          secretAccessKey: ociSecretAccessKey,
        },
        objectKey: ociBackupKey,
        body: Buffer.from(encryptedEnvelope, 'utf8'),
        contentType: 'application/octet-stream',
        cacheControl: 'no-store',
      });
    }

    console.info('[CamPass Encrypted Backup Verified]', {
      file: outFile,
      tablesBackedUp: restoredJson.tableCount,
      totalRowsBackedUp: restoredJson.totalRows,
      encryptedBytes: Buffer.byteLength(encryptedEnvelope, 'utf8'),
      ociBackupBucket: ociBackupKey ? ociBackupBucket : null,
      ociBackupKey,
    });
  } finally {
    await closeDatabaseConnections();
  }
}

main().catch((err: unknown) => {
  console.error('[CamPass Backup Failed]', err);
  process.exit(1);
});
