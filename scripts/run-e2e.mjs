import { spawn } from 'node:child_process';

/**
 * Cloudflare Official Always-Pass Turnstile Testing Keys:
 * https://developers.cloudflare.com/turnstile/troubleshooting/testing/
 * Keeps the real Turnstile widget & server-side verification path active during E2E
 * instead of silently disabling Turnstile with empty keys.
 */
export const CLOUDFLARE_E2E_ALWAYS_PASS_SITE_KEY = '1x00000000000000000000AA';
export const CLOUDFLARE_E2E_ALWAYS_PASS_SECRET_KEY =
  '1x0000000000000000000000000000000AA';

async function waitForHealth(url, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Server booting
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function main() {
  const e2eEnv = {
    ...process.env,
    ALLOW_LOCAL_DEMO_AUTH: process.env.ALLOW_LOCAL_DEMO_AUTH || 'true',
    NEXT_PUBLIC_TURNSTILE_SITE_KEY:
      (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '').trim() ||
      CLOUDFLARE_E2E_ALWAYS_PASS_SITE_KEY,
    TURNSTILE_SECRET_KEY:
      (process.env.TURNSTILE_SECRET_KEY || '').trim() ||
      CLOUDFLARE_E2E_ALWAYS_PASS_SECRET_KEY,
  };

  console.info(
    `[CamPass E2E] Starting Next.js on :3100 with Turnstile siteKey=${e2eEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY}`
  );

  const server = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-p', '3100'],
    {
      stdio: 'inherit',
      env: e2eEnv,
    }
  );

  let exitCode = 1;
  try {
    await waitForHealth('http://localhost:3100/api/health');

    exitCode = await new Promise((resolve) => {
      const pw = spawn(
        process.execPath,
        ['node_modules/@playwright/test/cli.js', 'test'],
        {
          stdio: 'inherit',
          env: e2eEnv,
        }
      );
      pw.on('exit', (code) => resolve(code ?? 1));
    });
  } finally {
    server.kill('SIGTERM');
  }

  process.exit(exitCode);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
