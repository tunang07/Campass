import fs from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import postgres from 'postgres';
import { getPgliteClient, isPgliteUrl } from './index';

export function listOrderedSqlMigrations(migrationsDir?: string): Array<{
  name: string;
  fullPath: string;
  sqlContent: string;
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
      return {
        name,
        fullPath,
        sqlContent: fs.readFileSync(fullPath, 'utf8'),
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
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  const files = listOrderedSqlMigrations(migrationsDir);
  const applied: string[] = [];

  for (const file of files) {
    const existing = await pglite.query<{ name: string }>(
      'SELECT name FROM public._campass_migrations WHERE name = $1',
      [file.name]
    );
    if (existing.rows.length > 0) {
      continue;
    }

    await pglite.exec(file.sqlContent);
    await pglite.query(
      'INSERT INTO public._campass_migrations (name) VALUES ($1)',
      [file.name]
    );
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

  try {
    await sqlClient.unsafe(`
      CREATE TABLE IF NOT EXISTS public._campass_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    const files = listOrderedSqlMigrations();
    const applied: string[] = [];

    for (const file of files) {
      const existing = await sqlClient<{ name: string }[]>`
        SELECT name FROM public._campass_migrations WHERE name = ${file.name}
      `;
      if (existing.length > 0) {
        continue;
      }

      await sqlClient.unsafe(file.sqlContent);
      await sqlClient`
        INSERT INTO public._campass_migrations (name) VALUES (${file.name})
      `;
      applied.push(file.name);
    }

    return { mode: 'postgres', applied };
  } finally {
    await sqlClient.end({ timeout: 5 });
  }
}
