import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GET as cronMaintenanceGet,
  POST as cronMaintenancePost,
} from '@/app/api/internal/cron/maintenance/route';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { resetEnvCacheForTesting } from '@/lib/env';
import {
  getTelemetryMetricsSnapshot,
  resetTelemetryMetricsForTest,
} from '@/lib/telemetry';
import { TABLES_IN_BACKUP_ORDER } from '../../scripts/backup-encrypted-snapshot';
import {
  DEFAULT_BACKUP_CHUNK_SIZE,
  decryptBackupStream,
  encryptBackupStream,
} from '../../scripts/lib/authenticated-backup-stream.mjs';
import { ALL_PROTECTED_BUSINESS_TABLES } from '../../scripts/verify-supabase-postgrest-pentest';

const WORKSPACE_ROOT = process.cwd();
const LEAKED_ORIGIN_IP = ['129', '221', '231', '232'].join('.');
const REAL_OCI_OCID_REGEX =
  /ocid1\.[a-z0-9_-]+\.oc1\.[a-z0-9-]*\.(?!example_replace_me|replace_me)[a-z2-7]{24,}/i;

function walkAllFiles(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  const results: string[] = [];
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next') {
        continue;
      }
      results.push(...walkAllFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

async function collectPassThroughBuffer(
  stream: PassThrough
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const piece of stream) {
    chunks.push(Buffer.isBuffer(piece) ? piece : Buffer.from(piece));
  }
  return Buffer.concat(chunks);
}

describe('Prompt 10 — CAMPASS_BK_V2 Streaming Backup, Maintenance Cron Security & Zero Secret Leakage', () => {
  const prevCronSecret = process.env.CRON_SECRET;

  afterEach(() => {
    resetTelemetryMetricsForTest();
    if (prevCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = prevCronSecret;
    }
    resetEnvCacheForTesting();
  });

  it('Test 1: CAMPASS_BK_V2 streaming AES-256-GCM (>200KB multi-chunk) round-trips byte-for-byte, rejects 1-byte tamper & truncation, and snapshot covers all protected tables', async () => {
    const passphrase =
      'a8f93c1e74b205d68129fa4c73e0b1d85f92a6c4e107b3d9284f6a1c0e5b7d39';

    const rawPayload = Buffer.concat([
      Buffer.from('PGDMP', 'utf8'),
      crypto.randomBytes(220_000),
    ]);
    expect(rawPayload.length).toBeGreaterThan(200_000);
    expect(rawPayload.length).toBeGreaterThan(DEFAULT_BACKUP_CHUNK_SIZE * 3);

    const encSink = new PassThrough();
    const encBufferPromise = collectPassThroughBuffer(encSink);
    const encStats = await encryptBackupStream(
      Readable.from([rawPayload]),
      encSink,
      passphrase
    );
    const encryptedBuffer = await encBufferPromise;

    expect(encStats.chunksProcessed).toBe(4);
    expect(encStats.bytesIn).toBe(rawPayload.length);
    expect(encryptedBuffer.subarray(0, 14).toString('utf8')).toBe(
      'CAMPASS_BK_V2\0'
    );

    const decSink = new PassThrough();
    const decBufferPromise = collectPassThroughBuffer(decSink);
    const decStats = await decryptBackupStream(
      Readable.from([encryptedBuffer]),
      decSink,
      passphrase,
      { expectMagic: 'PGDMP' }
    );
    const decryptedBuffer = await decBufferPromise;

    expect(decStats.chunksProcessed).toBe(4);
    expect(decStats.bytesOut).toBe(rawPayload.length);
    expect(decryptedBuffer.equals(rawPayload)).toBe(true);

    const tampered = Buffer.from(encryptedBuffer);
    const midIdx = Math.floor(tampered.length / 2);
    tampered[midIdx] = (tampered[midIdx] ?? 0) ^ 0x01;

    const tamperSink = new PassThrough();
    tamperSink.resume();
    await expect(
      decryptBackupStream(Readable.from([tampered]), tamperSink, passphrase)
    ).rejects.toThrow(/GCM authentication failed/i);

    const midTruncated = encryptedBuffer.subarray(
      0,
      encryptedBuffer.length - 1024
    );
    const midTruncSink = new PassThrough();
    midTruncSink.resume();
    await expect(
      decryptBackupStream(
        Readable.from([midTruncated]),
        midTruncSink,
        passphrase
      )
    ).rejects.toThrow(/Truncated backup stream/i);

    const boundaryTruncated = encryptedBuffer.subarray(0, 50 + 17 + 65_536 + 16);
    const boundaryTruncSink = new PassThrough();
    boundaryTruncSink.resume();
    await expect(
      decryptBackupStream(
        Readable.from([boundaryTruncated]),
        boundaryTruncSink,
        passphrase
      )
    ).rejects.toThrow(/missing authenticated final frame marker/i);

    const backupTableSet = new Set<string>(TABLES_IN_BACKUP_ORDER);
    const protectedTableSet = new Set<string>(ALL_PROTECTED_BUSINESS_TABLES);
    expect(TABLES_IN_BACKUP_ORDER.length).toBe(
      ALL_PROTECTED_BUSINESS_TABLES.length
    );
    expect(backupTableSet.size).toBe(TABLES_IN_BACKUP_ORDER.length);
    expect(protectedTableSet.size).toBe(ALL_PROTECTED_BUSINESS_TABLES.length);

    for (const tbl of ALL_PROTECTED_BUSINESS_TABLES) {
      expect(backupTableSet.has(tbl)).toBe(true);
    }
  });

  it('Test 2: /api/internal/cron/maintenance enforces header-only timingSafeEqual CRON_SECRET and executes SQL routines on live PGlite with telemetry', async () => {
    await ensureDatabaseReady();

    const validSecret = 'campass-cron-super-secret-2026-99887766';
    process.env.CRON_SECRET = validSecret;
    resetEnvCacheForTesting();
    resetTelemetryMetricsForTest();

    const resMissing = await cronMaintenancePost(
      new NextRequest(
        'http://localhost:3000/api/internal/cron/maintenance?task=expire_appointments',
        { method: 'POST' }
      )
    );
    expect(resMissing.status).toBe(401);

    const resWrong = await cronMaintenancePost(
      new NextRequest(
        'http://localhost:3000/api/internal/cron/maintenance?task=expire_appointments',
        {
          method: 'POST',
          headers: { Authorization: 'Bearer wrong-secret-value' },
        }
      )
    );
    expect(resWrong.status).toBe(401);

    const resQueryLeak = await cronMaintenanceGet(
      new NextRequest(
        `http://localhost:3000/api/internal/cron/maintenance?task=expire_appointments&secret=${encodeURIComponent(validSecret)}`,
        { method: 'GET' }
      )
    );
    expect(resQueryLeak.status).toBe(401);

    const resBadTask = await cronMaintenancePost(
      new NextRequest(
        'http://localhost:3000/api/internal/cron/maintenance?task=drop_everything',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${validSecret}` },
        }
      )
    );
    expect(resBadTask.status).toBe(400);

    const resExpire = await cronMaintenancePost(
      new NextRequest(
        'http://localhost:3000/api/internal/cron/maintenance?task=expire_appointments',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${validSecret}` },
        }
      )
    );
    expect(resExpire.status).toBe(200);
    const expireBody = (await resExpire.json()) as {
      ok: boolean;
      task: string;
      summary: Record<string, unknown>;
    };
    expect(expireBody.ok).toBe(true);
    expect(expireBody.task).toBe('expire_appointments');
    expect(expireBody.summary).toHaveProperty('expired_pending_count');

    const resCleanup = await cronMaintenancePost(
      new NextRequest('http://localhost:3000/api/internal/cron/maintenance', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${validSecret}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ task: 'nightly_cleanup' }),
      })
    );
    expect(resCleanup.status).toBe(200);
    const cleanupBody = (await resCleanup.json()) as {
      ok: boolean;
      task: string;
      summary: Record<string, unknown>;
    };
    expect(cleanupBody.ok).toBe(true);
    expect(cleanupBody.task).toBe('nightly_cleanup');
    expect(cleanupBody.summary).toHaveProperty('deleted_otps');
    expect(cleanupBody.summary).toHaveProperty('deleted_media_assets');

    const telemetry = getTelemetryMetricsSnapshot();
    expect(
      telemetry.metrics[
        'campass.cron.maintenance.runs|outcome=success,task=expire_appointments'
      ]?.count
    ).toBeGreaterThanOrEqual(1);
    expect(
      telemetry.metrics[
        'campass.cron.maintenance.runs|outcome=success,task=nightly_cleanup'
      ]?.count
    ).toBeGreaterThanOrEqual(1);
  });

  it('Test 3: zero leaked production origin IP and zero real OCI OCIDs across .github, src, scripts, and docs', () => {
    const dirsToScan = ['.github', 'src', 'scripts', 'docs'];
    const leakedIpHits: string[] = [];
    const leakedOcidHits: string[] = [];

    for (const relDir of dirsToScan) {
      for (const filePath of walkAllFiles(path.join(WORKSPACE_ROOT, relDir))) {
        const content = fs.readFileSync(filePath, 'utf8');
        const relPath = path.relative(WORKSPACE_ROOT, filePath);
        if (content.includes(LEAKED_ORIGIN_IP)) {
          leakedIpHits.push(relPath);
        }
        if (REAL_OCI_OCID_REGEX.test(content)) {
          leakedOcidHits.push(relPath);
        }
      }
    }

    expect(leakedIpHits).toEqual([]);
    expect(leakedOcidHits).toEqual([]);
  });
});
