import net from 'node:net';
import tls from 'node:tls';

export interface ValkeyConnectionConfig {
  host: string;
  port: number;
  password?: string;
  username?: string;
  useTls: boolean;
}

export function parseValkeyUrl(rawUrl: string): ValkeyConnectionConfig | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
      return null;
    }
    return {
      host: parsed.hostname || '127.0.0.1',
      port: parsed.port ? Number(parsed.port) : 6379,
      username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
      useTls: parsed.protocol === 'rediss:',
    };
  } catch {
    return null;
  }
}

export function encodeRespCommand(args: readonly (string | number)[]): Buffer {
  const chunks: Buffer[] = [Buffer.from(`*${args.length}\r\n`, 'utf8')];
  for (const arg of args) {
    const buf = Buffer.from(String(arg), 'utf8');
    chunks.push(Buffer.from(`$${buf.length}\r\n`, 'utf8'), buf, Buffer.from('\r\n', 'utf8'));
  }
  return Buffer.concat(chunks);
}

type RespValue = string | number | null | RespValue[];

function tryParseRespFrame(
  buffer: Buffer,
  offset = 0
): { value: RespValue; nextOffset: number } | null {
  if (offset >= buffer.length) return null;
  const prefix = buffer[offset];
  const lineEnd = buffer.indexOf('\r\n', offset);
  if (lineEnd === -1) return null;
  const headerPayload = buffer.subarray(offset + 1, lineEnd).toString('utf8');

  // Simple String (+)
  if (prefix === 0x2b) {
    return { value: headerPayload, nextOffset: lineEnd + 2 };
  }
  // Error (-)
  if (prefix === 0x2d) {
    throw new Error(`Valkey RESP Error: ${headerPayload}`);
  }
  // Integer (:)
  if (prefix === 0x3a) {
    return { value: Number(headerPayload), nextOffset: lineEnd + 2 };
  }
  // Bulk String ($)
  if (prefix === 0x24) {
    const len = Number(headerPayload);
    if (len < 0) {
      return { value: null, nextOffset: lineEnd + 2 };
    }
    const start = lineEnd + 2;
    const end = start + len;
    if (buffer.length < end + 2) return null;
    return {
      value: buffer.subarray(start, end).toString('utf8'),
      nextOffset: end + 2,
    };
  }
  // Array (*)
  if (prefix === 0x2a) {
    const count = Number(headerPayload);
    if (count < 0) {
      return { value: null, nextOffset: lineEnd + 2 };
    }
    const arr: RespValue[] = [];
    let cursor = lineEnd + 2;
    for (let i = 0; i < count; i += 1) {
      const item = tryParseRespFrame(buffer, cursor);
      if (!item) return null;
      arr.push(item.value);
      cursor = item.nextOffset;
    }
    return { value: arr, nextOffset: cursor };
  }

  throw new Error('Unsupported RESP frame prefix');
}

/**
 * Thực thi lô lệnh RESP2 trên 1 kết nối TCP ngắn/tái sử dụng với timeout cứng 800ms:
 * Fail-open tức thì về RAM / PostgreSQL nếu Valkey chưa cấu hình hoặc bảo trì.
 */
export async function executeValkeyPipeline(
  rawValkeyUrl: string,
  commands: ReadonlyArray<readonly (string | number)[]>,
  timeoutMs = 800
): Promise<RespValue[] | null> {
  const cfg = parseValkeyUrl(rawValkeyUrl);
  if (!cfg || commands.length === 0) {
    return null;
  }

  return new Promise<RespValue[] | null>((resolve) => {
    let settled = false;
    const allCommands: Array<readonly (string | number)[]> = [];
    let skipAuthReplies = 0;

    if (cfg.password) {
      allCommands.push(
        cfg.username
          ? ['AUTH', cfg.username, cfg.password]
          : ['AUTH', cfg.password]
      );
      skipAuthReplies = 1;
    }
    for (const cmd of commands) {
      allCommands.push(cmd);
    }

    const expectedReplies = allCommands.length;
    const payload = Buffer.concat(allCommands.map((c) => encodeRespCommand(c)));

    const socket = cfg.useTls
      ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host })
      : net.createConnection({ host: cfg.host, port: cfg.port });

    const finish = (result: RespValue[] | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(result);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);
    timer.unref();

    let recv = Buffer.alloc(0);
    const replies: RespValue[] = [];

    socket.on('connect', () => {
      socket.write(payload);
    });

    socket.on('data', (chunk: Buffer) => {
      recv = Buffer.concat([recv, chunk]);
      try {
        let offset = 0;
        while (offset < recv.length) {
          const parsed = tryParseRespFrame(recv, offset);
          if (!parsed) break;
          replies.push(parsed.value);
          offset = parsed.nextOffset;
        }
        if (offset > 0) {
          recv = recv.subarray(offset);
        }
        if (replies.length >= expectedReplies) {
          finish(replies.slice(skipAuthReplies));
        }
      } catch {
        finish(null);
      }
    });

    socket.on('error', () => finish(null));
    socket.on('close', () => {
      if (!settled) {
        finish(replies.length >= expectedReplies ? replies.slice(skipAuthReplies) : null);
      }
    });
  });
}

export async function consumeValkeyFixedWindowRateLimit(params: {
  valkeyUrl: string;
  key: string;
  limit: number;
  windowSeconds: number;
  nowMs?: number;
}): Promise<{ allowed: boolean; remaining: number; resetAt: Date } | null> {
  const nowMs = params.nowMs ?? Date.now();
  const windowMs = Math.max(1, params.windowSeconds) * 1000;
  const bucketIndex = Math.floor(nowMs / windowMs);
  const bucketKey = `rl:${params.key}:${bucketIndex}`;
  const resetAtMs = (bucketIndex + 1) * windowMs;
  const ttlMs = Math.max(1000, resetAtMs - nowMs + 1000);

  const replies = await executeValkeyPipeline(params.valkeyUrl, [
    ['INCR', bucketKey],
    ['PEXPIRE', bucketKey, ttlMs, 'NX'],
  ]);
  if (!replies || typeof replies[0] !== 'number') {
    return null;
  }

  const currentCount = replies[0];
  return {
    allowed: currentCount <= params.limit,
    remaining: Math.max(0, params.limit - currentCount),
    resetAt: new Date(resetAtMs),
  };
}
