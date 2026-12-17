/**
 * CamPass v6.0 — Zero-Dependency RFC 6455 Realtime WebSocket Sidecar (`campass-ws`)
 * Kiến trúc: Write-via-Action, Push-via-WS (< 30ms), Catchup-via-Delta
 * Bảo mật:
 *  - Xác thực cookie `campass_session` bằng HMAC-SHA256 / HKDF cục bộ (< 0.05ms, 0 RTT)
 *  - Lắng nghe PostgreSQL 16 `LISTEN campass_realtime` qua `postgres` driver
 *  - Heartbeat Ping 25s, giới hạn tối đa 5 kết nối/user, cắt kết nối chậm > 256KB backpressure
 *  - Nhận lệnh `FORCE_DISCONNECT` tức thì khi thu hồi phiên (`session_version`) hoặc khóa tài khoản
 */
import crypto from 'node:crypto';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import postgres from 'postgres';

const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_CONNECTIONS_PER_USER = 5;
const MAX_ROOMS_PER_SOCKET = 8;
const MAX_BACKPRESSURE_BYTES = 256 * 1024;
const MAX_INBOUND_FRAME_BYTES = 16 * 1024;
const HEARTBEAT_INTERVAL_MS = 25_000;
const CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;

export function resolveSessionHmacSecret(env = process.env) {
  const hmacHex = (env.HMAC_SECRET_HEX ?? '').trim();
  if (/^[0-9a-fA-F]{64}$/.test(hmacHex)) {
    return Buffer.from(hmacHex, 'hex');
  }
  const encV1Hex = (env.ENCRYPTION_KEY_V1_HEX ?? '').trim();
  if (!/^[0-9a-fA-F]{64}$/.test(encV1Hex)) {
    throw new Error('Missing valid HMAC_SECRET_HEX or ENCRYPTION_KEY_V1_HEX for campass-ws');
  }
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(encV1Hex, 'hex'),
      Buffer.from('campass-v41-hkdf-salt', 'utf8'),
      Buffer.from('campass-hmac-sha256-v1', 'utf8'),
      32
    )
  );
}

export function verifySignedSessionCookie(rawCookieHeader, secretBuffer, env = process.env) {
  if (!rawCookieHeader || typeof rawCookieHeader !== 'string') {
    return null;
  }

  const cookies = new Map();
  for (const part of rawCookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = decodeURIComponent(part.slice(idx + 1).trim());
    cookies.set(k, v);
  }

  const nativeToken = cookies.get('campass_session');
  if (nativeToken) {
    const dot = nativeToken.indexOf('.');
    if (dot > 0) {
      const b64 = nativeToken.slice(0, dot);
      const sigHex = nativeToken.slice(dot + 1);
      if (/^[0-9a-fA-F]{64}$/.test(sigHex)) {
        const expected = crypto
          .createHmac('sha256', secretBuffer)
          .update(`native_pg_session_v1:${b64}`, 'utf8')
          .digest();
        const provided = Buffer.from(sigHex, 'hex');
        if (
          provided.length === expected.length &&
          crypto.timingSafeEqual(provided, expected)
        ) {
          try {
            const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
            const nowMs = Date.now();
            if (
              parsed?.v === 1 &&
              typeof parsed.userId === 'string' &&
              typeof parsed.exp === 'number' &&
              typeof parsed.iat === 'number' &&
              parsed.iat <= nowMs + CLOCK_SKEW_TOLERANCE_MS &&
              nowMs < parsed.exp
            ) {
              return { userId: parsed.userId, sver: parsed.sver };
            }
          } catch {
            // Invalid JSON
          }
        }
      }
    }
  }

  if (env.ALLOW_LOCAL_DEMO_AUTH === 'true' && env.NODE_ENV !== 'production') {
    const demoToken = cookies.get('campass_local_session');
    if (demoToken) {
      const dot = demoToken.indexOf('.');
      if (dot > 0) {
        const b64 = demoToken.slice(0, dot);
        const sigHex = demoToken.slice(dot + 1);
        if (/^[0-9a-fA-F]{64}$/.test(sigHex)) {
          const expected = crypto
            .createHmac('sha256', secretBuffer)
            .update(`local_demo_session:${b64}`, 'utf8')
            .digest();
          const provided = Buffer.from(sigHex, 'hex');
          if (
            provided.length === expected.length &&
            crypto.timingSafeEqual(provided, expected)
          ) {
            try {
              const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
              if (typeof parsed?.userId === 'string') {
                return { userId: parsed.userId, sver: 1 };
              }
            } catch {
              // Invalid JSON
            }
          }
        }
      }
    }
  }

  return null;
}

export function encodeWsFrame(opcode, payloadBuffer = Buffer.alloc(0)) {
  const len = payloadBuffer.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65_536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return len > 0 ? Buffer.concat([header, payloadBuffer]) : header;
}

export function createRealtimeWsServer(options = {}) {
  const env = options.env ?? process.env;
  const secretBuffer = resolveSessionHmacSecret(env);

  /** @type {Map<string, Set<import('node:net').Socket>>} */
  const socketsByUser = new Map();
  /** @type {Map<string, Set<import('node:net').Socket>>} */
  const socketsByRoom = new Map();
  /** @type {Set<import('node:net').Socket>} */
  const allSockets = new Set();

  function cleanupSocket(socket) {
    allSockets.delete(socket);
    const meta = socket.__campassMeta;
    if (!meta) return;
    if (meta.userId) {
      const userSet = socketsByUser.get(meta.userId);
      if (userSet) {
        userSet.delete(socket);
        if (userSet.size === 0) socketsByUser.delete(meta.userId);
      }
    }
    for (const room of meta.rooms) {
      const roomSet = socketsByRoom.get(room);
      if (roomSet) {
        roomSet.delete(socket);
        if (roomSet.size === 0) socketsByRoom.delete(room);
      }
    }
  }

  function safeWriteFrame(socket, frameBuffer) {
    if (socket.destroyed || !socket.writable) {
      cleanupSocket(socket);
      return;
    }
    if (socket.writableLength > MAX_BACKPRESSURE_BYTES) {
      cleanupSocket(socket);
      socket.destroy();
      return;
    }
    socket.write(frameBuffer);
  }

  function dispatchRealtimePayload(rawJson) {
    let event;
    try {
      event = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    } catch {
      return;
    }
    if (!event || typeof event !== 'object') return;

    if (event.type === 'FORCE_DISCONNECT' && Array.isArray(event.targetUserIds)) {
      const closeFrame = encodeWsFrame(0x8, Buffer.from([0x0f, 0xa1])); // 4001 Session Revoked
      for (const uid of event.targetUserIds) {
        const set = socketsByUser.get(String(uid));
        if (!set) continue;
        for (const sock of Array.from(set)) {
          safeWriteFrame(sock, closeFrame);
          cleanupSocket(sock);
          sock.end();
        }
      }
      return;
    }

    const outBuffer = encodeWsFrame(
      0x1,
      Buffer.from(typeof rawJson === 'string' ? rawJson : JSON.stringify(event), 'utf8')
    );

    const notified = new Set();
    if (Array.isArray(event.targetUserIds)) {
      for (const uid of event.targetUserIds) {
        const set = socketsByUser.get(String(uid));
        if (!set) continue;
        for (const sock of set) {
          if (!notified.has(sock)) {
            notified.add(sock);
            safeWriteFrame(sock, outBuffer);
          }
        }
      }
    }

    if (typeof event.broadcastRoom === 'string' && event.broadcastRoom.length > 0) {
      const roomSet = socketsByRoom.get(event.broadcastRoom);
      if (roomSet) {
        for (const sock of roomSet) {
          if (!notified.has(sock)) {
            notified.add(sock);
            safeWriteFrame(sock, outBuffer);
          }
        }
      }
    }
  }

  const server = http.createServer((req, res) => {
    if (req.url === '/healthz' || req.url === '/ws/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          connections: allSockets.size,
          authenticatedUsers: socketsByUser.size,
        })
      );
      return;
    }
    res.writeHead(426, { 'Content-Type': 'text/plain' });
    res.end('Upgrade Required');
  });

  server.on('upgrade', (req, socket) => {
    const parsedUrl = new URL(req.url ?? '/ws', 'http://localhost');
    if (!parsedUrl.pathname.startsWith('/ws')) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    const wsKey = req.headers['sec-websocket-key'];
    if (!wsKey || typeof wsKey !== 'string') {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const authSession = verifySignedSessionCookie(
      req.headers.cookie,
      secretBuffer,
      env
    );
    const rawRooms = (parsedUrl.searchParams.get('rooms') ?? '')
      .split(',')
      .map((r) => r.trim())
      .filter((r) => /^(?:bundle|listing):[a-z0-9-]{2,160}$/i.test(r))
      .slice(0, MAX_ROOMS_PER_SOCKET);

    // Chặn kết nối ẩn danh không đăng ký bất kỳ public room hợp lệ nào
    if (!authSession && rawRooms.length === 0) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    if (authSession) {
      const existing = socketsByUser.get(authSession.userId);
      if (existing && existing.size >= MAX_CONNECTIONS_PER_USER) {
        const oldest = existing.values().next().value;
        if (oldest) {
          cleanupSocket(oldest);
          oldest.destroy();
        }
      }
    }

    const acceptDigest = crypto
      .createHash('sha1')
      .update(`${wsKey.trim()}${WS_MAGIC_GUID}`, 'utf8')
      .digest('base64');

    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${acceptDigest}`,
        '\r\n',
      ].join('\r\n')
    );

    socket.setNoDelay(true);
    socket.__campassMeta = {
      userId: authSession?.userId ?? null,
      rooms: new Set(rawRooms),
      isAlive: true,
    };

    allSockets.add(socket);
    if (authSession) {
      let set = socketsByUser.get(authSession.userId);
      if (!set) {
        set = new Set();
        socketsByUser.set(authSession.userId, set);
      }
      set.add(socket);
    }
    for (const room of rawRooms) {
      let rSet = socketsByRoom.get(room);
      if (!rSet) {
        rSet = new Set();
        socketsByRoom.set(room, rSet);
      }
      rSet.add(socket);
    }

    let recvBuf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      socket.__campassMeta.isAlive = true;
      recvBuf = Buffer.concat([recvBuf, chunk]);
      if (recvBuf.length > MAX_INBOUND_FRAME_BYTES) {
        cleanupSocket(socket);
        socket.destroy();
        return;
      }

      while (recvBuf.length >= 2) {
        const firstByte = recvBuf[0];
        const secondByte = recvBuf[1];
        const opcode = firstByte & 0x0f;
        const isMasked = (secondByte & 0x80) !== 0;
        let payloadLen = secondByte & 0x7f;
        let offset = 2;

        if (!isMasked) {
          // RFC 6455: Client-to-server frames MUST be masked
          cleanupSocket(socket);
          socket.destroy();
          return;
        }
        if (payloadLen === 126) {
          if (recvBuf.length < 4) return;
          payloadLen = recvBuf.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          cleanupSocket(socket);
          socket.destroy();
          return;
        }

        const totalFrameLen = offset + 4 + payloadLen;
        if (recvBuf.length < totalFrameLen) return;

        const maskKey = recvBuf.subarray(offset, offset + 4);
        const payload = Buffer.from(
          recvBuf.subarray(offset + 4, totalFrameLen)
        );
        for (let i = 0; i < payload.length; i += 1) {
          payload[i] ^= maskKey[i & 3];
        }
        recvBuf = recvBuf.subarray(totalFrameLen);

        if (opcode === 0x8) {
          // Close
          safeWriteFrame(socket, encodeWsFrame(0x8));
          cleanupSocket(socket);
          socket.end();
          return;
        }
        if (opcode === 0x9) {
          // Ping -> Pong
          safeWriteFrame(socket, encodeWsFrame(0xa, payload.subarray(0, 125)));
        }
      }
    });

    socket.on('close', () => cleanupSocket(socket));
    socket.on('error', () => cleanupSocket(socket));
  });

  const heartbeatTimer = setInterval(() => {
    const pingFrame = encodeWsFrame(0x9);
    for (const sock of Array.from(allSockets)) {
      if (!sock.__campassMeta?.isAlive) {
        cleanupSocket(sock);
        sock.destroy();
        continue;
      }
      sock.__campassMeta.isAlive = false;
      safeWriteFrame(sock, pingFrame);
    }
  }, options.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS);
  heartbeatTimer.unref();

  return {
    server,
    dispatchRealtimePayload,
    getStats: () => ({
      connections: allSockets.size,
      authenticatedUsers: socketsByUser.size,
      rooms: socketsByRoom.size,
    }),
    close: async () => {
      clearInterval(heartbeatTimer);
      for (const sock of Array.from(allSockets)) {
        cleanupSocket(sock);
        sock.destroy();
      }
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

async function startStandaloneRealtimeDaemon() {
  const port = Number(process.env.REALTIME_WS_PORT ?? '3001');
  const dbUrl = process.env.DIRECT_URL || process.env.DATABASE_URL || '';
  if (!dbUrl) {
    throw new Error('DATABASE_URL or DIRECT_URL is required for campass-ws');
  }

  const wsApp = createRealtimeWsServer();
  const pgClient = postgres(dbUrl, {
    max: 2,
    idle_timeout: 0,
    connect_timeout: 10,
  });

  const listener = await pgClient.listen('campass_realtime', (payload) => {
    wsApp.dispatchRealtimePayload(payload);
  });

  wsApp.server.listen(port, '0.0.0.0', () => {
    console.info(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'info',
        event: 'campass_ws.started',
        port,
      })
    );
  });

  const shutdown = async () => {
    try {
      await listener.unlisten();
    } catch {
      // ignore
    }
    await wsApp.close();
    await pgClient.end({ timeout: 5 });
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  startStandaloneRealtimeDaemon().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
