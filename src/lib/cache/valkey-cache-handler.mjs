/**
 * Runtime ESM wrapper cho `next.config.ts -> cacheHandlers.default` khi `VALKEY_URL` được bật trên Production.
 * Tuân thủ hợp đồng `CacheHandler` của Next.js 16.5 (`ReadableStream<Uint8Array>` single-use).
 */
import { Buffer } from 'node:buffer';
import net from 'node:net';
import process from 'node:process';
import { ReadableStream } from 'node:stream/web';
import { clearTimeout, setTimeout } from 'node:timers';
import tls from 'node:tls';
import { URL } from 'node:url';

const MAX_LOCAL_ENTRIES = 256;
const TAG_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const localCacheMap = new Map();
const localTagExpirations = new Map();

function encodeResp(args) {
  const chunks = [Buffer.from(`*${args.length}\r\n`, 'utf8')];
  for (const arg of args) {
    const buf = Buffer.from(String(arg), 'utf8');
    chunks.push(Buffer.from(`$${buf.length}\r\n`, 'utf8'), buf, Buffer.from('\r\n', 'utf8'));
  }
  return Buffer.concat(chunks);
}

function parseFrame(buffer, offset = 0) {
  if (offset >= buffer.length) return null;
  const prefix = buffer[offset];
  const lineEnd = buffer.indexOf('\r\n', offset);
  if (lineEnd === -1) return null;
  const head = buffer.subarray(offset + 1, lineEnd).toString('utf8');
  if (prefix === 0x2b) return { value: head, nextOffset: lineEnd + 2 };
  if (prefix === 0x2d) throw new Error(head);
  if (prefix === 0x3a) return { value: Number(head), nextOffset: lineEnd + 2 };
  if (prefix === 0x24) {
    const len = Number(head);
    if (len < 0) return { value: null, nextOffset: lineEnd + 2 };
    const start = lineEnd + 2;
    const end = start + len;
    if (buffer.length < end + 2) return null;
    return { value: buffer.subarray(start, end).toString('utf8'), nextOffset: end + 2 };
  }
  if (prefix === 0x2a) {
    const count = Number(head);
    if (count < 0) return { value: null, nextOffset: lineEnd + 2 };
    const arr = [];
    let cur = lineEnd + 2;
    for (let i = 0; i < count; i += 1) {
      const it = parseFrame(buffer, cur);
      if (!it) return null;
      arr.push(it.value);
      cur = it.nextOffset;
    }
    return { value: arr, nextOffset: cur };
  }
  throw new Error('Unsupported RESP');
}

function runPipeline(rawUrl, commands) {
  if (!rawUrl || commands.length === 0) return Promise.resolve(null);
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const all = [];
    let skip = 0;
    if (parsed.password) {
      all.push(
        parsed.username
          ? ['AUTH', decodeURIComponent(parsed.username), decodeURIComponent(parsed.password)]
          : ['AUTH', decodeURIComponent(parsed.password)]
      );
      skip = 1;
    }
    for (const c of commands) all.push(c);
    const sock =
      parsed.protocol === 'rediss:'
        ? tls.connect({ host: parsed.hostname, port: Number(parsed.port || 6379), servername: parsed.hostname })
        : net.createConnection({ host: parsed.hostname, port: Number(parsed.port || 6379) });
    const done = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      sock.destroy();
      resolve(val);
    };
    const timer = setTimeout(() => done(null), 800);
    timer.unref();
    let recv = Buffer.alloc(0);
    const replies = [];
    sock.on('connect', () => sock.write(Buffer.concat(all.map(encodeResp))));
    sock.on('data', (chunk) => {
      recv = Buffer.concat([recv, chunk]);
      try {
        let off = 0;
        while (off < recv.length) {
          const fr = parseFrame(recv, off);
          if (!fr) break;
          replies.push(fr.value);
          off = fr.nextOffset;
        }
        if (off > 0) recv = recv.subarray(off);
        if (replies.length >= all.length) done(replies.slice(skip));
      } catch {
        done(null);
      }
    });
    sock.on('error', () => done(null));
    sock.on('close', () => done(replies.length >= all.length ? replies.slice(skip) : null));
  });
}

export function createValkeyCacheHandler(options = {}) {
  const overrideUrl = (options.valkeyUrl ?? '').trim();
  const resolveUrl = () => overrideUrl || (process.env.VALKEY_URL ?? '').trim();
  return {
    async get(cacheKey, softTags = []) {
      const url = resolveUrl();
      let record;
      if (url) {
        const rep = await runPipeline(url, [['GET', `vcache:${cacheKey}`]]);
        if (typeof rep?.[0] === 'string') {
          try {
            record = JSON.parse(rep[0]);
          } catch {
            record = undefined;
          }
        }
      }
      if (!record) record = localCacheMap.get(cacheKey);
      if (!record) return undefined;
      if (Date.now() > record.timestamp + record.expire * 1000) {
        localCacheMap.delete(cacheKey);
        return undefined;
      }
      let maxInv = 0;
      const allTags = Array.from(new Set([...(record.tags ?? []), ...softTags]));
      for (const t of allTags) {
        const l = localTagExpirations.get(t) ?? 0;
        if (l > maxInv) maxInv = l;
      }
      if (url && allTags.length > 0) {
        const rep = await runPipeline(url, [['MGET', ...allTags.map((t) => `vtag:${t}`)]]);
        if (Array.isArray(rep?.[0])) {
          for (const v of rep[0]) {
            const n = typeof v === 'string' ? Number(v) : 0;
            if (Number.isFinite(n) && n > maxInv) maxInv = n;
          }
        }
      }
      if (maxInv >= record.timestamp) {
        localCacheMap.delete(cacheKey);
        return undefined;
      }
      const bytes = Buffer.from(record.valueB64, 'base64');
      return {
        value: new ReadableStream({
          start(c) {
            c.enqueue(new Uint8Array(bytes));
            c.close();
          },
        }),
        tags: record.tags,
        stale: record.stale,
        timestamp: record.timestamp,
        expire: record.expire,
        revalidate: record.revalidate,
      };
    },
    async set(cacheKey, pendingEntry) {
      const entry = await pendingEntry;
      const reader = entry.value.getReader();
      const chunks = [];
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
        }
      } finally {
        reader.releaseLock();
      }
      const buf = Buffer.concat(chunks);
      if (buf.byteLength > 2 * 1024 * 1024) return;
      const record = {
        valueB64: buf.toString('base64'),
        tags: entry.tags,
        stale: entry.stale,
        timestamp: entry.timestamp,
        expire: entry.expire,
        revalidate: entry.revalidate,
      };
      if (localCacheMap.size >= MAX_LOCAL_ENTRIES) {
        const first = localCacheMap.keys().next().value;
        if (first !== undefined) localCacheMap.delete(first);
      }
      localCacheMap.set(cacheKey, record);
      const url = resolveUrl();
      if (url) {
        const ttlMs = Math.max(1000, Math.min(entry.expire * 1000, 7 * 24 * 3600 * 1000));
        await runPipeline(url, [['SET', `vcache:${cacheKey}`, JSON.stringify(record), 'PX', ttlMs]]);
      }
    },
    async refreshTags() {},
    async getExpiration(tags) {
      if (!tags || tags.length === 0) return 0;
      const url = resolveUrl();
      let maxTs = 0;
      for (const t of tags) {
        const l = localTagExpirations.get(t) ?? 0;
        if (l > maxTs) maxTs = l;
      }
      if (url) {
        const rep = await runPipeline(url, [['MGET', ...tags.map((t) => `vtag:${t}`)]]);
        if (Array.isArray(rep?.[0])) {
          for (const v of rep[0]) {
            const n = typeof v === 'string' ? Number(v) : 0;
            if (Number.isFinite(n) && n > maxTs) maxTs = n;
          }
        }
      }
      return maxTs;
    },
    async updateTags(tags) {
      if (!tags || tags.length === 0) return;
      const nowMs = Date.now();
      for (const t of tags) localTagExpirations.set(t, nowMs);
      const url = resolveUrl();
      if (url) {
        await runPipeline(
          url,
          tags.map((t) => ['SET', `vtag:${t}`, nowMs, 'PX', TAG_TTL_MS])
        );
      }
    },
  };
}

const valkeyCacheHandler = createValkeyCacheHandler();
export default valkeyCacheHandler;
