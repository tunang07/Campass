import { env } from '@/lib/env';
import { isPgliteUrl } from './index';
import { runDatabaseMigrations } from './migrate-runner';
import { seedDatabase } from './seed';

declare global {
  var __campassDbBootstrappedPromise: Promise<void> | undefined;
}

export async function ensureDatabaseReady(): Promise<void> {
  if (!isPgliteUrl(env.DATABASE_URL)) {
    return;
  }

  if (!globalThis.__campassDbBootstrappedPromise) {
    globalThis.__campassDbBootstrappedPromise = (async () => {
      const result = await runDatabaseMigrations(env.DATABASE_URL);
      if (result.applied.length > 0) {
        await seedDatabase();
      }
    })();
  }

  await globalThis.__campassDbBootstrappedPromise;
}
