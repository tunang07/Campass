import { spawn } from 'node:child_process';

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
  const server = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-p', '3100'],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        ALLOW_LOCAL_DEMO_AUTH: 'true',
      },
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
          env: process.env,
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
