/**
 * CamPass — Automated Disaster Recovery Restore Drill (30-Table RTO / RPO Proof)
 * Giải mã tệp backup chuẩn thống nhất `CAMPASS_BK_V2` (`.dump.cbk2`, AES-256-GCM streaming 64KB)
 * được tạo bởi `.github/workflows/weekly-backup.yml` hoặc `scripts/backup-encrypted-snapshot.ts`
 * (kèm nhánh tương thích ngược cho tệp `.dump.gpg` cũ qua stdin `--passphrase-fd 0`),
 * nạp vào DB đích bằng `pg_restore`, kiểm chứng sự tồn tại + số dòng của **đủ 30 bảng nghiệp vụ**
 * trong `ALL_PROTECTED_PUBLIC_TABLES` và các Trigger bất biến sổ cái, rồi báo cáo RTO.
 *
 * Usage:
 *   BACKUP_FILE=backups/campass-2026-12-17.dump.cbk2 \
 *   BACKUP_ENCRYPTION_KEY="..." \
 *   DR_TARGET_DIRECT_URL="postgresql://..." \
 *   pnpm run verify:dr-drill
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import postgres from 'postgres';
import { decryptBackupStream } from './lib/authenticated-backup-stream.mjs';
import {
  ALL_PROTECTED_BUSINESS_TABLES,
  ALL_PROTECTED_PUBLIC_TABLES,
} from './verify-supabase-postgrest-pentest';

const REQUIRED_IMMUTABLE_TRIGGERS = [
  'trg_prevent_camcoin_ledger_mutation',
  'trg_admin_audit_logs_immutable',
  'trg_user_trust_events_immutable',
  'trg_phone_reveal_audit_logs_immutable',
  'trg_enforce_listing_moderation_fsm',
] as const;

export async function decryptCbk2Archive(params: {
  encryptedFile: string;
  outputFile: string;
  passphrase: string;
}): Promise<{ chunksProcessed: number; bytesIn: number; bytesOut: number }> {
  const inputStream = fs.createReadStream(params.encryptedFile);
  const outputStream = fs.createWriteStream(params.outputFile);
  try {
    const stats = await decryptBackupStream(
      inputStream,
      outputStream,
      params.passphrase,
      { expectMagic: 'PGDMP' }
    );
    return {
      chunksProcessed: stats.chunksProcessed,
      bytesIn: stats.bytesIn,
      bytesOut: stats.bytesOut,
    };
  } catch (err) {
    if (fs.existsSync(params.outputFile)) {
      fs.rmSync(params.outputFile, { force: true });
    }
    throw err;
  }
}

async function runLegacyGpgDecryptViaStdin(params: {
  gpgFile: string;
  outputFile: string;
  passphrase: string;
}): Promise<void> {
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  delete childEnv.BACKUP_GPG_PASSPHRASE;
  delete childEnv.BACKUP_ENCRYPTION_KEY;
  delete childEnv.DR_TARGET_DIRECT_URL;

  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      'gpg',
      [
        '--batch',
        '--yes',
        '--pinentry-mode',
        'loopback',
        '--passphrase-fd',
        '0',
        '--decrypt',
        '--output',
        params.outputFile,
        params.gpgFile,
      ],
      {
        stdio: ['pipe', 'inherit', 'inherit'],
        env: childEnv,
      }
    );

    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`gpg exited with code ${String(code)}`));
      }
    });

    child.stdin.on('error', reject);
    child.stdin.write(params.passphrase, 'utf8');
    child.stdin.end();
  });
}

async function runPgRestoreWithIsolatedEnv(params: {
  targetUrl: string;
  dumpFile: string;
}): Promise<void> {
  const parsedUrl = new URL(params.targetUrl);
  const PGPASSWORD = decodeURIComponent(parsedUrl.password);
  parsedUrl.password = '';
  const sanitizedTargetUrl = parsedUrl.toString();

  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    PGPASSWORD,
    PGOPTIONS: '-c statement_timeout=0',
  };
  delete childEnv.BACKUP_GPG_PASSPHRASE;
  delete childEnv.BACKUP_ENCRYPTION_KEY;
  delete childEnv.DR_TARGET_DIRECT_URL;

  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      'pg_restore',
      [
        '--clean',
        '--if-exists',
        '--no-owner',
        '--no-privileges',
        '--dbname',
        sanitizedTargetUrl,
        params.dumpFile,
      ],
      {
        stdio: 'inherit',
        env: childEnv,
      }
    );

    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`pg_restore exited with code ${String(code)}`));
      }
    });
  });
}

async function main(): Promise<void> {
  dotenv.config({ path: '.env.local' });
  dotenv.config();

  const backupFile = (
    process.env.BACKUP_FILE ??
    process.env.BACKUP_GPG_FILE ??
    ''
  ).trim();
  const passphrase = (
    process.env.BACKUP_ENCRYPTION_KEY ??
    process.env.BACKUP_GPG_PASSPHRASE ??
    ''
  ).trim();
  const targetUrl = (process.env.DR_TARGET_DIRECT_URL ?? '').trim();

  if (!backupFile || !passphrase || !targetUrl) {
    console.error(
      '[DR Drill] Required env vars: BACKUP_FILE (or BACKUP_GPG_FILE), BACKUP_ENCRYPTION_KEY, DR_TARGET_DIRECT_URL'
    );
    console.error(
      'NOTE: Never point DR_TARGET_DIRECT_URL to Production! Use a clean Staging/Scratch Postgres DB.'
    );
    process.exit(1);
  }

  if (!fs.existsSync(backupFile)) {
    console.error(`[DR Drill] Encrypted backup file not found: ${backupFile}`);
    process.exit(1);
  }

  const startedAt = Date.now();
  const tempDump = path.join(os.tmpdir(), `campass_dr_${Date.now()}.dump`);
  const isLegacyGpg = backupFile.toLowerCase().endsWith('.gpg');

  try {
    if (isLegacyGpg) {
      console.log(`[DR Drill] 1. Decrypting legacy GPG archive: ${backupFile}`);
      await runLegacyGpgDecryptViaStdin({
        gpgFile: backupFile,
        outputFile: tempDump,
        passphrase,
      });
    } else {
      console.log(
        `[DR Drill] 1. Decrypting unified CAMPASS_BK_V2 (AES-256-GCM 64KB stream): ${backupFile}`
      );
      const decStats = await decryptCbk2Archive({
        encryptedFile: backupFile,
        outputFile: tempDump,
        passphrase,
      });
      console.log(
        `    Verified ${decStats.chunksProcessed} authenticated GCM chunks (${decStats.bytesOut} raw dump bytes).`
      );
    }

    console.log('[DR Drill] 2. Restoring into target PostgreSQL via pg_restore...');
    await runPgRestoreWithIsolatedEnv({
      targetUrl,
      dumpFile: tempDump,
    });

    console.log(
      `[DR Drill] 3. Verifying all ${ALL_PROTECTED_BUSINESS_TABLES.length} business tables & immutable triggers...`
    );
    const client = postgres(targetUrl, { max: 1, prepare: false });
    try {
      const existingTablesRows = await client<{ tablename: string; rowsecurity: boolean }[]>`
        SELECT tablename, rowsecurity
        FROM pg_tables
        WHERE schemaname = 'public'
      `;
      const existingTableMap = new Map(
        existingTablesRows.map((row) => [row.tablename, row.rowsecurity])
      );

      const missingTables: string[] = [];
      const tablesWithoutRls: string[] = [];
      const tableCounts: Array<{ table: string; count: number }> = [];

      for (const tbl of ALL_PROTECTED_BUSINESS_TABLES) {
        if (!existingTableMap.has(tbl)) {
          missingTables.push(tbl);
          continue;
        }
        if (!existingTableMap.get(tbl)) {
          tablesWithoutRls.push(tbl);
        }
        const countRows = await client.unsafe<{ c: number }[]>(
          `SELECT count(*)::int AS c FROM public."${tbl}"`
        );
        tableCounts.push({ table: tbl, count: countRows[0]?.c ?? 0 });
      }

      const triggerRows = await client<{ tgname: string }[]>`
        SELECT DISTINCT tgname
        FROM pg_trigger
        WHERE NOT tgisinternal
      `;
      const presentTriggers = new Set(triggerRows.map((r) => r.tgname));
      const missingTriggers = REQUIRED_IMMUTABLE_TRIGGERS.filter(
        (t) => !presentTriggers.has(t)
      );

      const rtoSeconds = ((Date.now() - startedAt) / 1000).toFixed(2);
      console.log(
        `\n=== DR Restore Drill Report (${ALL_PROTECTED_BUSINESS_TABLES.length}-Table Verification) ===`
      );
      console.log(
        `  - Protected public registry size: ${ALL_PROTECTED_PUBLIC_TABLES.length} tables (${ALL_PROTECTED_BUSINESS_TABLES.length} business)`
      );
      for (const item of tableCounts) {
        console.log(`  - public.${item.table}: ${item.count} rows`);
      }
      console.log(`  - Missing business tables: ${missingTables.length}`);
      console.log(`  - Tables without RLS: ${tablesWithoutRls.length}`);
      console.log(
        `  - Missing critical triggers: ${missingTriggers.length} (${missingTriggers.join(', ') || 'none'})`
      );
      console.log(`  - Measured RTO: ${rtoSeconds}s`);
      console.log(
        '  - Configured RPO: <= 24h (Daily 02:30 ICT Oracle S3 CAMPASS_BK_V2 + Weekly Sunday GitHub Vault)'
      );

      if (
        missingTables.length > 0 ||
        tablesWithoutRls.length > 0 ||
        missingTriggers.length > 0
      ) {
        throw new Error(
          `[DR Drill Verification Failed] missingTables=[${missingTables.join(',')}], noRls=[${tablesWithoutRls.join(',')}], missingTriggers=[${missingTriggers.join(',')}]`
        );
      }
    } finally {
      await client.end({ timeout: 5 });
    }
  } finally {
    if (fs.existsSync(tempDump)) {
      fs.unlinkSync(tempDump);
    }
  }
}

const isDirectCliExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectCliExecution) {
  main().catch((err: unknown) => {
    console.error('[DR Drill Failed]', err);
    process.exit(1);
  });
}
