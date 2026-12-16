import 'server-only';

import { asc } from 'drizzle-orm';
import { db, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { hanoiLandmarks } from '@/db/schema';

export async function listAllHanoiLandmarks(database: AppDatabase = db) {
  if (database === db) {
    await ensureDatabaseReady();
  }
  return database
    .select()
    .from(hanoiLandmarks)
    .orderBy(asc(hanoiLandmarks.name))
    .limit(100);
}
