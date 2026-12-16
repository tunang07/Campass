#!/usr/bin/env node
/**
 * CamPass v5.5 — Standalone PostgreSQL Migration Runner (Zero devDependencies)
 * - Session hardening: statement_timeout = 0, lock_timeout = '15s'
 * - Session-level pg_advisory_lock(728194051) with guaranteed finally unlock
 * - Per-file atomic transaction (BEGIN ... COMMIT / ROLLBACK)
 * - LF-normalized SHA-256 checksum verification & legacy backfill
 *
 * Runs inside the production `campass-web` container using the traced `postgres` driver:
 *   docker compose -f deploy/oracle/docker-compose.prod.yml exec -T web node /app/deploy/oracle/run-migrations.mjs
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';

const ADVISORY_LOCK_ID = 728194051;

function computeMigrationChecksumSha256(sqlContent) {
  const normalizedLf = sqlContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  return crypto.createHash('sha256').update(normalizedLf, 'utf8').digest('hex');
}

const connectionUrl = (
  process.env.DATABASE_MIGRATOR_URL ||
  process.env.DIRECT_URL ||
  process.env.DATABASE_URL ||
  ''
).trim();

if (!connectionUrl || connectionUrl.startsWith('pglite://')) {
  console.error(
    '[CamPass Migrate] DATABASE_MIGRATOR_URL, DIRECT_URL, or DATABASE_URL must point to PostgreSQL.'
  );
  process.exit(1);
}

const migrationsDir = path.resolve(process.cwd(), 'src/db/migrations');
if (!fs.existsSync(migrationsDir)) {
  console.error(`[CamPass Migrate] Migrations directory missing: ${migrationsDir}`);
  process.exit(1);
}

const files = fs
  .readdirSync(migrationsDir)
  .filter((file) => /^\d{4}_.*\.sql$/.test(file))
  .sort((a, b) => a.localeCompare(b));

const sql = postgres(connectionUrl, {
  max: 1,
  prepare: false,
  connect_timeout: 15,
});

const reserved = await sql.reserve();
let advisoryLocked = false;

try {
  await reserved.unsafe("SET statement_timeout = 0; SET lock_timeout = '15s';");
  await reserved`SELECT pg_advisory_lock(${ADVISORY_LOCK_ID})`;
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

  const applied = [];
  for (const name of files) {
    const sqlContent = fs.readFileSync(path.join(migrationsDir, name), 'utf8');
    const checksumSha256 = computeMigrationChecksumSha256(sqlContent);

    const existing = await reserved`
      SELECT name, checksum_sha256
      FROM public._campass_migrations
      WHERE name = ${name}
    `;

    const existingRow = existing[0];
    if (existingRow) {
      if (existingRow.checksum_sha256 === null) {
        await reserved`
          UPDATE public._campass_migrations
          SET checksum_sha256 = ${checksumSha256}
          WHERE name = ${name}
        `;
      } else if (existingRow.checksum_sha256 !== checksumSha256) {
        throw new Error(
          `[CamPass Migrate] Checksum drift detected on already-applied migration "${name}": expected ${existingRow.checksum_sha256}, found ${checksumSha256}`
        );
      }
      continue;
    }

    console.info(`[CamPass Migrate] Applying ${name}...`);
    await reserved.unsafe('BEGIN');
    try {
      await reserved.unsafe(sqlContent);
      await reserved`
        INSERT INTO public._campass_migrations (name, checksum_sha256)
        VALUES (${name}, ${checksumSha256})
      `;
      await reserved.unsafe('COMMIT');
    } catch (error) {
      await reserved.unsafe('ROLLBACK').catch(() => undefined);
      throw error;
    }

    applied.push(name);
  }

  console.info(
    `[CamPass Migrate] Done. Newly applied: ${applied.length} (total available: ${files.length}).`,
    applied
  );
} finally {
  if (advisoryLocked) {
    try {
      await reserved`SELECT pg_advisory_unlock(${ADVISORY_LOCK_ID})`;
    } catch {
      // Closing connection automatically releases session advisory lock
    }
  }
  reserved.release();
  await sql.end({ timeout: 5 });
}
