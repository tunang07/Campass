#!/usr/bin/env node
/**
 * CamPass v5.1 — Standalone PostgreSQL Migration Runner (Zero devDependencies)
 * Runs inside the production `campass-web` container using the traced `postgres` driver:
 *   docker compose -f deploy/oracle/docker-compose.prod.yml exec -T web node /app/deploy/oracle/run-migrations.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';

const connectionUrl = (
  process.env.DIRECT_URL ||
  process.env.DATABASE_URL ||
  ''
).trim();

if (!connectionUrl || connectionUrl.startsWith('pglite://')) {
  console.error(
    '[CamPass Migrate] DIRECT_URL or DATABASE_URL must point to PostgreSQL.'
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

try {
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS public._campass_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  const applied = [];
  for (const name of files) {
    const existing = await sql`
      SELECT name FROM public._campass_migrations WHERE name = ${name}
    `;
    if (existing.length > 0) {
      continue;
    }

    const sqlContent = fs.readFileSync(path.join(migrationsDir, name), 'utf8');
    console.info(`[CamPass Migrate] Applying ${name}...`);
    await sql.unsafe(sqlContent);
    await sql`
      INSERT INTO public._campass_migrations (name) VALUES (${name})
    `;
    applied.push(name);
  }

  console.info(
    `[CamPass Migrate] Done. Newly applied: ${applied.length} (total available: ${files.length}).`,
    applied
  );
} finally {
  await sql.end({ timeout: 5 });
}
