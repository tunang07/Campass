import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import postgres from 'postgres';
import { getPgliteClient, isPgliteUrl } from './index';

export const CAMPASS_MIGRATION_ADVISORY_LOCK_ID = 728194051;

/**
 * Chuẩn hóa kết thúc dòng CRLF/CR về LF trước khi băm SHA-256
 * để checksum nhất quán 100% giữa Windows và Linux/Oracle.
 */
export function computeMigrationChecksumSha256(sqlContent: string): string {
  const normalizedLf = sqlContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  return crypto.createHash('sha256').update(normalizedLf, 'utf8').digest('hex');
}

export function listOrderedSqlMigrations(migrationsDir?: string): Array<{
  name: string;
  fullPath: string;
  sqlContent: string;
  checksumSha256: string;
}> {
  const dir = migrationsDir ?? path.resolve(process.cwd(), 'src/db/migrations');
  if (!fs.existsSync(dir)) {
    return [];
  }

  return fs
    .readdirSync(dir)
    .filter((file) => /^\d{4}_.*\.sql$/.test(file))
    .sort((a, b) => a.localeCompare(b))
    .map((name) => {
      const fullPath = path.join(dir, name);
      const sqlContent = fs.readFileSync(fullPath, 'utf8');
      return {
        name,
        fullPath,
        sqlContent,
        checksumSha256: computeMigrationChecksumSha256(sqlContent),
      };
    });
}

export async function applyMigrationsToPglite(
  pglite: PGlite,
  migrationsDir?: string
): Promise<string[]> {
  await pglite.exec(`
    CREATE TABLE IF NOT EXISTS public._campass_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      checksum_sha256 TEXT
    );
    ALTER TABLE public._campass_migrations
      ADD COLUMN IF NOT EXISTS checksum_sha256 TEXT;
  `);

  const files = listOrderedSqlMigrations(migrationsDir);
  const applied: string[] = [];

  for (const file of files) {
    const existing = await pglite.query<{
      name: string;
      checksum_sha256: string | null;
    }>(
      'SELECT name, checksum_sha256 FROM public._campass_migrations WHERE name = $1',
      [file.name]
    );

    const existingRow = existing.rows[0];
    if (existingRow) {
      if (existingRow.checksum_sha256 === null) {
        await pglite.query(
          'UPDATE public._campass_migrations SET checksum_sha256 = $1 WHERE name = $2',
          [file.checksumSha256, file.name]
        );
      } else if (existingRow.checksum_sha256 !== file.checksumSha256) {
        throw new Error(
          `[CamPass Migrate] Checksum drift detected on already-applied migration "${file.name}": expected ${existingRow.checksum_sha256}, found ${file.checksumSha256}`
        );
      }
      continue;
    }

    await pglite.exec('BEGIN');
    try {
      await pglite.exec(file.sqlContent);
      await pglite.query(
        'INSERT INTO public._campass_migrations (name, checksum_sha256) VALUES ($1, $2)',
        [file.name, file.checksumSha256]
      );
      await pglite.exec('COMMIT');
    } catch (error) {
      await pglite.exec('ROLLBACK').catch(() => undefined);
      throw error;
    }

    applied.push(file.name);
  }

  return applied;
}

export async function runDatabaseMigrations(targetUrl?: string): Promise<{
  mode: 'pglite' | 'postgres';
  applied: string[];
}> {
  const connectionUrl =
    targetUrl ??
    process.env.DIRECT_URL ??
    process.env.DATABASE_URL ??
    'pglite://./.local-pgdata';

  if (isPgliteUrl(connectionUrl)) {
    const pglite = getPgliteClient(connectionUrl);
    const applied = await applyMigrationsToPglite(pglite);
    return { mode: 'pglite', applied };
  }

  const sqlClient = postgres(connectionUrl, {
    max: 1,
    prepare: false,
  });

  const reserved = await sqlClient.reserve();
  let advisoryLocked = false;

  try {
    await reserved.unsafe("SET statement_timeout = 0; SET lock_timeout = '15s';");
    await reserved`SELECT pg_advisory_lock(${CAMPASS_MIGRATION_ADVISORY_LOCK_ID})`;
    advisoryLocked = true;

    await reserved.unsafe(`
      CREATE TABLE IF NOT EXISTS public._campass_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        checksum_sha256 TEXT
      );
      ALTER TABLE public._campass_migrations
        ADD COLUMN IF NOT EXISTS checksum_sha256 TEXT;
    `);

    const files = listOrderedSqlMigrations();
    const applied: string[] = [];

    for (const file of files) {
      const existing = await reserved<
        { name: string; checksum_sha256: string | null }[]
      >`
        SELECT name, checksum_sha256
        FROM public._campass_migrations
        WHERE name = ${file.name}
      `;

      const existingRow = existing[0];
      if (existingRow) {
        if (existingRow.checksum_sha256 === null) {
          await reserved`
            UPDATE public._campass_migrations
            SET checksum_sha256 = ${file.checksumSha256}
            WHERE name = ${file.name}
          `;
        } else if (existingRow.checksum_sha256 !== file.checksumSha256) {
          throw new Error(
            `[CamPass Migrate] Checksum drift detected on already-applied migration "${file.name}": expected ${existingRow.checksum_sha256}, found ${file.checksumSha256}`
          );
        }
        continue;
      }

      await reserved.unsafe('BEGIN');
      try {
        await reserved.unsafe(file.sqlContent);
        await reserved`
          INSERT INTO public._campass_migrations (name, checksum_sha256)
          VALUES (${file.name}, ${file.checksumSha256})
        `;
        await reserved.unsafe('COMMIT');
      } catch (error) {
        await reserved.unsafe('ROLLBACK').catch(() => undefined);
        throw error;
      }

      applied.push(file.name);
    }

    return { mode: 'postgres', applied };
  } finally {
    if (advisoryLocked) {
      try {
        await reserved`SELECT pg_advisory_unlock(${CAMPASS_MIGRATION_ADVISORY_LOCK_ID})`;
      } catch {
        // Phiên kết nối đóng cũng tự giải phóng advisory lock
      }
    }
    reserved.release();
    await sqlClient.end({ timeout: 5 });
  }
}
