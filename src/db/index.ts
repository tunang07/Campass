import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { drizzle as drizzlePostgres } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';
import { env } from '@/lib/env';

export type AppDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;

declare global {
  var __campassDbInstance: AppDatabase | undefined;
  var __campassPgliteClient: PGlite | undefined;
  var __campassPostgresClient: ReturnType<typeof postgres> | undefined;
}

export function isPgliteUrl(databaseUrl: string): boolean {
  return databaseUrl.startsWith('pglite://');
}

export function resolvePgliteDataDir(databaseUrl: string): string {
  const target = databaseUrl.replace(/^pglite:\/\//, '').trim();
  if (!target || target === 'memory' || target === ':memory:') {
    return 'memory://';
  }
  return path.isAbsolute(target) ? target : path.resolve(process.cwd(), target);
}

export function getPgliteClient(databaseUrl = env.DATABASE_URL): PGlite {
  if (!globalThis.__campassPgliteClient) {
    const dataDir = resolvePgliteDataDir(databaseUrl);
    globalThis.__campassPgliteClient =
      dataDir === 'memory://'
        ? new PGlite({
            extensions: { pg_trgm, unaccent },
          })
        : new PGlite(dataDir, {
            extensions: { pg_trgm, unaccent },
          });
  }
  return globalThis.__campassPgliteClient;
}

export function createDatabaseConnection(databaseUrl = env.DATABASE_URL): AppDatabase {
  if (isPgliteUrl(databaseUrl)) {
    const pglite = getPgliteClient(databaseUrl);
    return drizzlePglite(pglite, { schema }) as unknown as AppDatabase;
  }

  // BẮT BUỘC prepare: false khi dùng Supabase Transaction Pooler (port 6543) — Chương 5.1
  if (!globalThis.__campassPostgresClient) {
    globalThis.__campassPostgresClient = postgres(databaseUrl, {
      prepare: false,
      max: 10,
      idle_timeout: 20,
    });
  }

  return drizzlePostgres(globalThis.__campassPostgresClient, {
    schema,
  }) as unknown as AppDatabase;
}

function getSingletonDb(): AppDatabase {
  if (!globalThis.__campassDbInstance) {
    globalThis.__campassDbInstance = createDatabaseConnection(env.DATABASE_URL);
  }
  return globalThis.__campassDbInstance;
}

export const db: AppDatabase = new Proxy({} as AppDatabase, {
  get(_target, prop: string | symbol) {
    const instance = getSingletonDb();
    const value = Reflect.get(instance as object, prop);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});

export async function closeDatabaseConnections(): Promise<void> {
  if (globalThis.__campassPgliteClient) {
    await globalThis.__campassPgliteClient.close();
    globalThis.__campassPgliteClient = undefined;
  }
  if (globalThis.__campassPostgresClient) {
    await globalThis.__campassPostgresClient.end({ timeout: 2 });
    globalThis.__campassPostgresClient = undefined;
  }
  globalThis.__campassDbInstance = undefined;
}

export function extractQueryRows<T>(rawResult: unknown): T[] {
  if (Array.isArray(rawResult)) {
    return rawResult as T[];
  }
  if (
    rawResult &&
    typeof rawResult === 'object' &&
    'rows' in rawResult &&
    Array.isArray((rawResult as { rows: unknown }).rows)
  ) {
    return (rawResult as { rows: T[] }).rows;
  }
  return [];
}

