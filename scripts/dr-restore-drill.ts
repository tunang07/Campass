/**
 * CamPass v4.1 — Automated Disaster Recovery Restore Drill (RTO / RPO Proof)
 * Giải mã file backup `.dump.gpg` từ workflow `.github/workflows/weekly-backup.yml`,
 * nạp vào database đích qua `pg_restore`, kiểm chứng số lượng bản ghi và Trigger sổ cái bất biến,
 * rồi đo thời gian khôi phục thực tế (RTO tính bằng giây).
 *
 * Usage:
 *   BACKUP_GPG_FILE=backups/campass_20261212.dump.gpg \
 *   BACKUP_GPG_PASSPHRASE="..." \
 *   DR_TARGET_DIRECT_URL="postgresql://..." \
 *   pnpm run verify:dr-drill
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import postgres from 'postgres';

dotenv.config({ path: '.env.local' });
dotenv.config();

async function main(): Promise<void> {
  const gpgFile = process.env.BACKUP_GPG_FILE ?? '';
  const passphrase = process.env.BACKUP_GPG_PASSPHRASE ?? '';
  const targetUrl = process.env.DR_TARGET_DIRECT_URL ?? '';

  if (!gpgFile || !passphrase || !targetUrl) {
    console.error(
      '[DR Drill] Required env vars: BACKUP_GPG_FILE, BACKUP_GPG_PASSPHRASE, DR_TARGET_DIRECT_URL'
    );
    console.error(
      'NOTE: Never point DR_TARGET_DIRECT_URL to Production! Use a clean Staging/Scratch Postgres DB.'
    );
    process.exit(1);
  }

  if (!fs.existsSync(gpgFile)) {
    console.error(`[DR Drill] Encrypted backup file not found: ${gpgFile}`);
    process.exit(1);
  }

  const startedAt = Date.now();
  const tempDump = path.join(os.tmpdir(), `campass_dr_${Date.now()}.dump`);

  try {
    console.log(`[DR Drill] 1. Decrypting GPG AES-256 archive: ${gpgFile}`);
    execFileSync(
      'gpg',
      [
        '--batch',
        '--yes',
        '--passphrase',
        passphrase,
        '--decrypt',
        '--output',
        tempDump,
        gpgFile,
      ],
      { stdio: 'inherit' }
    );

    console.log('[DR Drill] 2. Restoring into target PostgreSQL via pg_restore...');
    execFileSync(
      'pg_restore',
      [
        '--clean',
        '--if-exists',
        '--no-owner',
        '--no-privileges',
        '--dbname',
        targetUrl,
        tempDump,
      ],
      { stdio: 'inherit' }
    );

    console.log('[DR Drill] 3. Verifying restored tables & immutable ledger trigger...');
    const client = postgres(targetUrl, { max: 1, prepare: false });
    try {
      const counts = await client<{ table_name: string; row_count: number }[]>`
        SELECT 'users' AS table_name, count(*)::int AS row_count FROM public.users
        UNION ALL SELECT 'hanoi_landmarks', count(*)::int FROM public.hanoi_landmarks
        UNION ALL SELECT 'listings', count(*)::int FROM public.listings
        UNION ALL SELECT 'meetup_appointments', count(*)::int FROM public.meetup_appointments
        UNION ALL SELECT 'camcoin_ledger_entries', count(*)::int FROM public.camcoin_ledger_entries
      `;

      const triggerRows = await client<{ tgname: string }[]>`
        SELECT tgname
        FROM pg_trigger
        WHERE tgname = 'trg_prevent_camcoin_ledger_mutation'
      `;

      const rtoSeconds = ((Date.now() - startedAt) / 1000).toFixed(2);
      console.log('\n=== DR Restore Drill Report ===');
      for (const row of counts) {
        console.log(`  - public.${row.table_name}: ${row.row_count} rows`);
      }
      console.log(
        `  - Ledger immutability trigger present: ${triggerRows.length > 0 ? 'YES' : 'NO'}`
      );
      console.log(`  - Measured RTO: ${rtoSeconds}s`);
      console.log('  - Configured RPO: <= 7 days (Sunday 02:00 VN GPG snapshot)');
    } finally {
      await client.end({ timeout: 5 });
    }
  } finally {
    if (fs.existsSync(tempDump)) {
      fs.unlinkSync(tempDump);
    }
  }
}

main().catch((err) => {
  console.error('[DR Drill Failed]', err);
  process.exit(1);
});
