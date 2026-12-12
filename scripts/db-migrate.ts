import dotenv from 'dotenv';
import path from 'node:path';
import { closeDatabaseConnections } from '../src/db/index';
import { runDatabaseMigrations } from '../src/db/migrate-runner';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true });
dotenv.config({ path: path.resolve(process.cwd(), '.env'), quiet: true });

async function main(): Promise<void> {
  try {
    const result = await runDatabaseMigrations();
    console.info(
      `[CamPass DB Migrate] Mode=${result.mode} | Applied=${
        result.applied.length > 0 ? result.applied.join(', ') : 'up-to-date'
      }`
    );
  } finally {
    await closeDatabaseConnections();
  }
}

main().catch((err: unknown) => {
  console.error('[CamPass DB Migrate Failed]', err);
  process.exit(1);
});
