import fs from 'node:fs';
import path from 'node:path';
import { isMainThread } from 'node:worker_threads';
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
  var __campassPgliteShutdownHooked: boolean | undefined;
  var __campassRuntimeShutdownHooked: boolean | undefined;
  var __campassPgliteLockPath: string | undefined;
}

export function isPgliteUrl(databaseUrl: string): boolean {
  return databaseUrl.startsWith('pglite://');
}

/**
 * Quyết định bật PostgreSQL Prepared Statements (`prepare: true`):
 * - Trả về `false` CHỈ khi đi qua Transaction Pooler / PgBouncer (`:6543`,
 *   `pgbouncer=true`, hoặc hostname chứa `pooler.supabase.com`).
 * - Trả về `true` khi kết nối trực tiếp tới PostgreSQL 16 (`:5432` trên `campass-postgres`
 *   Oracle ARM hoặc Postgres chuẩn), giúp tăng tốc 15–25% các câu truy vấn lặp lại.
 */
export function shouldUsePreparedStatements(connectionString: string): boolean {
  const trimmed = connectionString.trim();
  if (!trimmed) {
    return false;
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.includes('pgbouncer=true') ||
    lower.includes('pooler.supabase.com')
  ) {
    return false;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.port === '6543') {
      return false;
    }
    if (parsed.hostname.toLowerCase().includes('pooler.supabase.com')) {
      return false;
    }
    const pgbouncerParam = parsed.searchParams.get('pgbouncer');
    if (pgbouncerParam && pgbouncerParam.toLowerCase() === 'true') {
      return false;
    }
  } catch {
    if (/:6543(?:\/|\?|$)/.test(lower)) {
      return false;
    }
  }

  return true;
}

function getDefaultLocalPgDataDir(): string {
  return path.resolve(process.cwd(), '.local-pgdata');
}

export function isSharedLocalPgDataDir(resolvedPath: string): boolean {
  return path.resolve(resolvedPath) === getDefaultLocalPgDataDir();
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    return code === 'EPERM';
  }
}

function releaseLocalPgDataLock(): void {
  const lockPath = globalThis.__campassPgliteLockPath;
  if (!lockPath) return;
  globalThis.__campassPgliteLockPath = undefined;
  try {
    const holder = fs.readFileSync(lockPath, 'utf8').trim();
    if (Number(holder) === process.pid) {
      fs.unlinkSync(lockPath);
    }
  } catch {
    // Ignore if already removed
  }
}

function tryAcquireLocalPgDataLock(dataDir: string): boolean {
  const lockPath = `${dataDir}.pid.lock`;
  if (globalThis.__campassPgliteLockPath === lockPath) {
    return true;
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = fs.openSync(lockPath, 'wx');
      fs.writeFileSync(fd, String(process.pid), 'utf8');
      fs.closeSync(fd);
      globalThis.__campassPgliteLockPath = lockPath;
      return true;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code !== 'EEXIST') {
        return false;
      }
      try {
        const rawPid = fs.readFileSync(lockPath, 'utf8').trim();
        const holderPid = Number(rawPid);
        if (holderPid === process.pid) {
          globalThis.__campassPgliteLockPath = lockPath;
          return true;
        }
        if (isProcessAlive(holderPid)) {
          return false;
        }
        // Stale lockfile from an exited process -> remove and retry once
        fs.unlinkSync(lockPath);
      } catch {
        return false;
      }
    }
  }

  return false;
}

function isSecondaryWorkerProcess(): boolean {
  if (
    process.env.NEXT_PHASE === 'phase-production-build' ||
    process.env.VITEST === 'true' ||
    !isMainThread
  ) {
    return true;
  }
  const argvJoined = process.argv.join(' ');
  return (
    argvJoined.includes('use-cache-probe-worker') ||
    argvJoined.includes('jest-worker')
  );
}

export function resolvePgliteDataDir(databaseUrl: string): string {
  const target = databaseUrl.replace(/^pglite:\/\//, '').trim();
  if (!target || target === 'memory' || target === ':memory:') {
    return 'memory://';
  }
  const resolvedPath = path.isAbsolute(target)
    ? target
    : path.resolve(process.cwd(), target);

  // PGlite chỉ hỗ trợ single-process; cô lập hoàn toàn worker build (next build),
  // worker probe ('use cache') và tiến trình test Vitest sang memory:// để tuyệt đối
  // không bao giờ làm hỏng WAL checkpoint của `.local-pgdata` đang chạy trên `next dev`.
  if (isSharedLocalPgDataDir(resolvedPath) && isSecondaryWorkerProcess()) {
    return 'memory://';
  }

  return resolvedPath;
}

function registerPgliteShutdownHook(): void {
  if (
    globalThis.__campassPgliteShutdownHooked ||
    process.env.VITEST === 'true'
  ) {
    return;
  }
  globalThis.__campassPgliteShutdownHooked = true;
  const closeGracefully = () => {
    const client = globalThis.__campassPgliteClient;
    if (client) {
      globalThis.__campassPgliteClient = undefined;
      globalThis.__campassDbInstance = undefined;
      void client.close().catch(() => undefined);
    }
    releaseLocalPgDataLock();
  };
  process.once('exit', releaseLocalPgDataLock);
  process.once('beforeExit', closeGracefully);
  process.once('SIGINT', closeGracefully);
  process.once('SIGTERM', closeGracefully);
}

export function getPgliteClient(databaseUrl = env.DATABASE_URL): PGlite {
  if (!globalThis.__campassPgliteClient) {
    const dataDir = resolvePgliteDataDir(databaseUrl);
    if (
      dataDir !== 'memory://' &&
      isSharedLocalPgDataDir(dataDir) &&
      !tryAcquireLocalPgDataLock(dataDir)
    ) {
      globalThis.__campassPgliteClient = new PGlite({
        extensions: { pg_trgm, unaccent },
      });
      return globalThis.__campassPgliteClient;
    }

    globalThis.__campassPgliteClient =
      dataDir === 'memory://'
        ? new PGlite({
            extensions: { pg_trgm, unaccent },
          })
        : new PGlite(dataDir, {
            extensions: { pg_trgm, unaccent },
          });
    registerPgliteShutdownHook();
  }
  return globalThis.__campassPgliteClient;
}

/**
 * Phục hồi an toàn khi `.local-pgdata` cục bộ bị lỗi WAL checkpoint (ví dụ máy tắt đột ngột
 * hoặc có tiến trình khác đụng file). Tuyệt đối chỉ áp dụng cho `pglite://` dev cục bộ.
 */
export async function resetPgliteClientForRecovery(options: {
  databaseUrl?: string;
  wipeCorruptedDataDir?: boolean;
  fallbackToMemory?: boolean;
}): Promise<PGlite> {
  const existing = globalThis.__campassPgliteClient;
  globalThis.__campassPgliteClient = undefined;
  globalThis.__campassDbInstance = undefined;

  if (existing) {
    try {
      await existing.close();
    } catch {
      // Bỏ qua lỗi khi đóng handle PGlite đã hỏng
    }
  }

  const databaseUrl = options.databaseUrl ?? env.DATABASE_URL;
  const dataDir = resolvePgliteDataDir(databaseUrl);

  if (
    options.wipeCorruptedDataDir &&
    dataDir !== 'memory://' &&
    isSharedLocalPgDataDir(dataDir)
  ) {
    try {
      fs.rmSync(dataDir, { recursive: true, force: true });
    } catch {
      // Nếu thư mục đang bị tiến trình khác giữ lock trên Windows, sẽ fallback sang memory://
    }
  }

  if (
    options.fallbackToMemory ||
    dataDir === 'memory://' ||
    (isSharedLocalPgDataDir(dataDir) && !tryAcquireLocalPgDataLock(dataDir))
  ) {
    releaseLocalPgDataLock();
    globalThis.__campassPgliteClient = new PGlite({
      extensions: { pg_trgm, unaccent },
    });
    return globalThis.__campassPgliteClient;
  }

  globalThis.__campassPgliteClient = new PGlite(dataDir, {
    extensions: { pg_trgm, unaccent },
  });
  registerPgliteShutdownHook();
  return globalThis.__campassPgliteClient;
}

function registerRuntimeShutdownHooks(): void {
  if (
    globalThis.__campassRuntimeShutdownHooked ||
    process.env.VITEST === 'true'
  ) {
    return;
  }
  globalThis.__campassRuntimeShutdownHooked = true;

  const onShutdownSignal = () => {
    void closeDatabaseAndPoolResources().catch(() => undefined);
  };

  process.once('SIGTERM', onShutdownSignal);
  process.once('SIGINT', onShutdownSignal);
}

export function createDatabaseConnection(databaseUrl = env.DATABASE_URL): AppDatabase {
  if (isPgliteUrl(databaseUrl)) {
    const pglite = getPgliteClient(databaseUrl);
    return drizzlePglite(pglite, { schema }) as unknown as AppDatabase;
  }

  const isDirectPostgres = shouldUsePreparedStatements(databaseUrl);
  if (!globalThis.__campassPostgresClient) {
    globalThis.__campassPostgresClient = postgres(databaseUrl, {
      prepare: isDirectPostgres,
      max: isDirectPostgres ? 15 : 10,
      idle_timeout: 20,
      connect_timeout: 10,
    });
    registerRuntimeShutdownHooks();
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

export async function closeDatabaseAndPoolResources(): Promise<void> {
  if (globalThis.__campassPgliteClient) {
    try {
      await globalThis.__campassPgliteClient.close();
    } catch {
      // Ignore close error on already-closed PGlite instance
    }
    globalThis.__campassPgliteClient = undefined;
  }
  releaseLocalPgDataLock();

  if (globalThis.__campassPostgresClient) {
    const client = globalThis.__campassPostgresClient;
    globalThis.__campassPostgresClient = undefined;
    try {
      await client.end({ timeout: 5 });
    } catch {
      // Ignore shutdown close errors
    }
  }

  try {
    const emailModule = await import('@/lib/email');
    emailModule.closeSmtpTransportPool();
  } catch {
    // Ignore if email module was not initialized or fails during teardown
  }

  globalThis.__campassDbInstance = undefined;
}

export async function closeDatabaseConnections(): Promise<void> {
  if (globalThis.__campassPgliteClient) {
    try {
      await globalThis.__campassPgliteClient.close();
    } catch {
      // Ignore close error on already-closed PGlite instance
    }
    globalThis.__campassPgliteClient = undefined;
  }
  releaseLocalPgDataLock();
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
