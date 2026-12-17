import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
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
import { uploadFileToOciS3 } from '../../deploy/oracle/oci-s3-upload.mjs';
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

describe('Prompt 10 — Oracle PAYG $0 Infrastructure Fortress, CAMPASS_BK_V2 Streaming Backup, 26-Table Cron & CI/CD Gates', () => {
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

  it('Test 1: CAMPASS_BK_V2 streaming AES-256-GCM (>200KB multi-chunk) round-trips byte-for-byte, rejects 1-byte tamper & truncation, and snapshot covers 26/26 business tables', async () => {
    const passphrase =
      'a8f93c1e74b205d68129fa4c73e0b1d85f92a6c4e107b3d9284f6a1c0e5b7d39';

    // >200 KB binary payload starting with PGDMP magic across 4 x 64 KB chunks
    const rawPayload = Buffer.concat([
      Buffer.from('PGDMP', 'utf8'),
      crypto.randomBytes(220_000),
    ]);
    expect(rawPayload.length).toBeGreaterThan(200_000);
    expect(rawPayload.length).toBeGreaterThan(DEFAULT_BACKUP_CHUNK_SIZE * 3);

    // 1a. Encrypt streaming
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

    // 1b. Decrypt streaming -> exact byte-for-byte round-trip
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

    // 1c. Tamper 1 byte in the middle of ciphertext -> GCM authentication MUST reject
    const tampered = Buffer.from(encryptedBuffer);
    const midIdx = Math.floor(tampered.length / 2);
    tampered[midIdx] = (tampered[midIdx] ?? 0) ^ 0x01;

    const tamperSink = new PassThrough();
    tamperSink.resume();
    await expect(
      decryptBackupStream(Readable.from([tampered]), tamperSink, passphrase)
    ).rejects.toThrow(/GCM authentication failed/i);

    // 1d. Truncate mid-frame (simulates crashed pg_dump / full disk) -> MUST reject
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

    // 1e. Truncate cleanly at frame boundary (dropping the final chunk, leaving only valid intermediate frames)
    // Header (50B) + Frame 0 (17 + 65536 + 16 = 65569B) => valid frame 0 with isFinalChunk=0, missing final frame!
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

    // 1f. Encrypted snapshot table registry covers 100% protected business tables
    const backupTableSet = new Set<string>(TABLES_IN_BACKUP_ORDER);
    const protectedTableSet = new Set<string>(ALL_PROTECTED_BUSINESS_TABLES);
    expect(TABLES_IN_BACKUP_ORDER.length).toBeGreaterThanOrEqual(27);
    expect(TABLES_IN_BACKUP_ORDER.length).toBe(
      ALL_PROTECTED_BUSINESS_TABLES.length
    );
    expect(backupTableSet.size).toBe(TABLES_IN_BACKUP_ORDER.length);
    expect(protectedTableSet.size).toBe(ALL_PROTECTED_BUSINESS_TABLES.length);

    for (const tbl of ALL_PROTECTED_BUSINESS_TABLES) {
      expect(backupTableSet.has(tbl)).toBe(true);
    }
  });

  it('Test 2: streaming OCI S3 uploader fails closed when bucket/credentials missing, uses zero readFileSync, and signs exact SHA-256 stream PUT', async () => {
    const uploaderSource = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'deploy/oracle/oci-s3-upload.mjs'),
      'utf8'
    );
    expect(uploaderSource).not.toContain('readFileSync');
    expect(uploaderSource).not.toContain('process.exit(0)');

    const tmpFile = path.join(
      os.tmpdir(),
      `campass-s3-stream-test-${Date.now()}.cbk2`
    );
    const payload = crypto.randomBytes(80_000);
    const expectedSha256 = crypto
      .createHash('sha256')
      .update(payload)
      .digest('hex');
    fs.writeFileSync(tmpFile, payload);

    try {
      // 2a. Missing OCI_S3_BACKUP_BUCKET -> fail-closed rejection (never silent success)
      await expect(
        uploadFileToOciS3({
          filePath: tmpFile,
          objectKey: 'pgdump/test.dump.cbk2',
          env: {
            OCI_S3_ENDPOINT:
              'https://demo.compat.objectstorage.ap-singapore-1.oraclecloud.com',
            OCI_S3_REGION: 'ap-singapore-1',
            OCI_S3_BACKUP_BUCKET: '',
            OCI_S3_ACCESS_KEY_ID: 'access-key',
            OCI_S3_SECRET_ACCESS_KEY: 'secret-key',
          },
        })
      ).rejects.toThrow(/OCI_S3_BACKUP_BUCKET/);

      // 2b. Valid streaming SigV4 PUT -> exact SHA-256 header + Readable stream body + duplex:'half'
      let capturedUrl = '';
      let capturedMethod = '';
      let capturedHeaders: Record<string, string> = {};
      let capturedDuplex: string | undefined;
      let capturedBodyIsStream = false;
      let capturedBodyBytes = Buffer.alloc(0);

      const result = await uploadFileToOciS3({
        filePath: tmpFile,
        objectKey: 'pgdump/campass-2026-12-17.dump.cbk2',
        env: {
          OCI_S3_ENDPOINT:
            'https://demo.compat.objectstorage.ap-singapore-1.oraclecloud.com',
          OCI_S3_REGION: 'ap-singapore-1',
          OCI_S3_BACKUP_BUCKET: 'campass-backups',
          OCI_S3_ACCESS_KEY_ID: 'oci-access-id',
          OCI_S3_SECRET_ACCESS_KEY: 'oci-secret-key',
        },
        fetchImpl: async (input, init) => {
          capturedUrl = String(input);
          capturedMethod = init?.method ?? '';
          capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
          capturedDuplex = init?.duplex;
          const body: unknown = init?.body;
          capturedBodyIsStream =
            body instanceof fs.ReadStream ||
            (typeof body === 'object' &&
              body !== null &&
              Symbol.asyncIterator in body);

          if (
            capturedBodyIsStream &&
            typeof body === 'object' &&
            body !== null &&
            Symbol.asyncIterator in body
          ) {
            const received: Buffer[] = [];
            for await (const chunk of body as AsyncIterable<Uint8Array>) {
              received.push(Buffer.from(chunk));
            }
            capturedBodyBytes = Buffer.concat(received);
          }

          return new Response('', { status: 200 });
        },
      });

      expect(result.status).toBe(200);
      expect(result.bucket).toBe('campass-backups');
      expect(result.bytesUploaded).toBe(payload.length);
      expect(result.sha256Hex).toBe(expectedSha256);
      expect(capturedMethod).toBe('PUT');
      expect(capturedUrl).toBe(
        'https://demo.compat.objectstorage.ap-singapore-1.oraclecloud.com/campass-backups/pgdump/campass-2026-12-17.dump.cbk2'
      );
      expect(capturedDuplex).toBe('half');
      expect(capturedBodyIsStream).toBe(true);
      expect(capturedBodyBytes.equals(payload)).toBe(true);
      expect(capturedHeaders['x-amz-content-sha256']).toBe(expectedSha256);
      expect(capturedHeaders['content-length']).toBe(String(payload.length));
      expect(capturedHeaders.Authorization).toMatch(/^AWS4-HMAC-SHA256 /);
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  });

  it('Test 3: /api/internal/cron/maintenance enforces header-only timingSafeEqual CRON_SECRET and executes both 26-table SQL routines on live PGlite with telemetry', async () => {
    await ensureDatabaseReady();

    const validSecret = 'campass-cron-super-secret-2026-99887766';
    process.env.CRON_SECRET = validSecret;
    resetEnvCacheForTesting();
    resetTelemetryMetricsForTest();

    // 3a. Missing secret -> 401
    const resMissing = await cronMaintenancePost(
      new NextRequest(
        'http://localhost:3000/api/internal/cron/maintenance?task=expire_appointments',
        { method: 'POST' }
      )
    );
    expect(resMissing.status).toBe(401);

    // 3b. Wrong secret -> 401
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

    // 3c. Valid secret passed via query string (without header) MUST be rejected 401
    const resQueryLeak = await cronMaintenanceGet(
      new NextRequest(
        `http://localhost:3000/api/internal/cron/maintenance?task=expire_appointments&secret=${encodeURIComponent(validSecret)}`,
        { method: 'GET' }
      )
    );
    expect(resQueryLeak.status).toBe(401);

    // 3d. Valid Bearer header + invalid task -> 400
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

    // 3e. Valid Bearer header -> expire_appointments runs live SQL function on PGlite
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
      durationMs: number;
      summary: Record<string, unknown>;
    };
    expect(expireBody.ok).toBe(true);
    expect(expireBody.task).toBe('expire_appointments');
    expect(expireBody.summary).toHaveProperty('expired_pending_count');
    expect(expireBody.summary).toHaveProperty('expired_unconfirmed_count');
    expect(expireBody.summary).toHaveProperty(
      'restored_giveaway_listings_count'
    );

    // 3f. Valid Bearer header -> nightly_cleanup runs 26-table SQL routine on PGlite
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
    expect(cleanupBody.summary).toHaveProperty('deleted_rate_limits');
    expect(cleanupBody.summary).toHaveProperty('deleted_outbox_events');
    expect(cleanupBody.summary).toHaveProperty('expired_price_offers');
    expect(cleanupBody.summary).toHaveProperty('expired_wanted_requests');
    expect(cleanupBody.summary).toHaveProperty('closed_listing_bundles');
    expect(cleanupBody.summary).toHaveProperty('deleted_giveaway_claims');
    expect(cleanupBody.summary).toHaveProperty('deleted_media_assets');

    // 3g. Verify telemetry metrics recorded both tasks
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

  it('Test 4: zero leaked production origin IP and zero real OCI OCIDs across deploy, infra, .github, src, scripts, and docs', () => {
    const dirsToScan = [
      'deploy',
      'infra',
      '.github',
      'src',
      'scripts',
      'docs',
    ];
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

    // Operational scripts must contain ZERO hardcoded ocid1.* literals
    for (const opFile of [
      'deploy/oracle/Caddyfile',
      'deploy/oracle/retry-arm-fd-sniper.sh',
      'deploy/oracle/retry-orm-apply.sh',
    ]) {
      const content = fs.readFileSync(path.join(WORKSPACE_ROOT, opFile), 'utf8');
      expect(content).not.toMatch(/ocid1\./i);
    }
  });

  it('Test 5: infrastructure fortress invariants hold across Caddy mTLS, Compose isolation, Postgres tuning, Terraform CIDR lockdown, and Bastion CI/CD exit 1', () => {
    const caddyfile = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'deploy/oracle/Caddyfile'),
      'utf8'
    );
    expect(caddyfile).toContain('client_auth');
    expect(caddyfile).toContain('mode require_and_verify');
    expect(caddyfile).toContain('/etc/caddy/certs/cloudflare-origin-pull-ca.pem');
    expect(caddyfile).toContain('CF-Connecting-IP');
    expect(caddyfile).toContain('CF-Ray');

    const composeProd = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'deploy/oracle/docker-compose.prod.yml'),
      'utf8'
    );
    expect(composeProd).toMatch(/campass_db_internal:\s*\r?\n\s*driver:\s*bridge\s*\r?\n\s*internal:\s*true/);
    expect(composeProd).toContain('max-size: "20m"');
    expect(composeProd).toContain('max-file: "5"');
    expect(composeProd).not.toContain('apk add');
    expect(composeProd).toContain('POSTGRES_SUPERUSER');
    expect(composeProd).toContain('DATABASE_MIGRATOR_URL');
    expect(composeProd).toContain('profiles: ["local-monitor"]');
    // Ensure web service explicitly scrubs superuser credentials and never runs as POSTGRES_SUPERUSER
    const webSectionMatch = composeProd.match(/ {2}web:[\s\S]*?(?=\r?\n {2}caddy:)/);
    expect(webSectionMatch).not.toBeNull();
    expect(webSectionMatch![0]).toContain('POSTGRES_SUPERUSER: ""');
    expect(webSectionMatch![0]).toContain('POSTGRES_SUPERUSER_PASSWORD: ""');

    const dockerfileCron = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'deploy/oracle/Dockerfile.cron'),
      'utf8'
    );
    expect(dockerfileCron).toContain('postgresql16-client');
    expect(dockerfileCron).toContain('authenticated-backup-stream.mjs');
    expect(dockerfileCron).toContain('*/5 * * * *');
    expect(dockerfileCron).toContain('0 2 * * *');

    const pgConf = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'deploy/oracle/postgres/postgresql.conf'),
      'utf8'
    );
    expect(pgConf).toMatch(/^statement_timeout\s*=\s*0\b/m);
    expect(pgConf).toMatch(/^max_connections\s*=\s*40\b/m);
    expect(pgConf).toMatch(/^shared_buffers\s*=\s*1024MB\b/m);
    expect(pgConf).toMatch(/^work_mem\s*=\s*8MB\b/m);
    expect(pgConf).toContain("shared_preload_libraries = 'pg_stat_statements'");

    const networkTf = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'infra/oci-terraform/network.tf'),
      'utf8'
    );
    expect(networkTf).toContain('var.cloudflare_ipv4_cidrs');
    // Must NEVER open port 80 or 443 to 0.0.0.0/0 in any ingress_security_rules block
    const ingressBlocks = networkTf.match(/ingress_security_rules\s*\{[\s\S]*?\n\s*\}/g) ?? [];
    for (const block of ingressBlocks) {
      if (/\b(80|443)\b/.test(block)) {
        expect(block).not.toContain('0.0.0.0/0');
      }
    }

    const variablesTf = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'infra/oci-terraform/variables.tf'),
      'utf8'
    );
    expect(variablesTf).toMatch(/variable\s+"arm_assign_public_ip"[\s\S]*?default\s*=\s*false/);
    expect(variablesTf).toMatch(/variable\s+"enable_amd_monitor_vm"[\s\S]*?default\s*=\s*true/);
    expect(variablesTf).toContain('variable "enable_dedicated_db_arm_vm"');

    const sniperSh = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'deploy/oracle/retry-arm-fd-sniper.sh'),
      'utf8'
    );
    expect(sniperSh).not.toContain('"1:6"');
    expect(sniperSh).toContain('FAULT-DOMAIN-1 FAULT-DOMAIN-2 FAULT-DOMAIN-3');

    const deployWorkflow = fs.readFileSync(
      path.join(WORKSPACE_ROOT, '.github/workflows/deploy-oracle.yml'),
      'utf8'
    );
    expect(deployWorkflow).toContain('ProxyCommand');
    expect(deployWorkflow).toContain('HEALTH_OK=0');
    expect(deployWorkflow).toContain('exit 1');
    expect(deployWorkflow).toContain('logs --tail=100 web');
  });
});
