import { executeValkeyPipeline } from './valkey-resp';

/**
 * Chuẩn Next.js 16.5 `CacheHandler` cho `'use cache'` (`cacheComponents: true`):
 * Tham chiếu chính thức: `node_modules/next/dist/docs/app/api-reference/config/next-config-js/cacheHandlers.md`
 * - `entry.value` là `ReadableStream<Uint8Array>` chỉ được đọc 1 lần duy nhất (`getReader()`) trong `set()`,
 *   và được tái tạo thành một `ReadableStream<Uint8Array>` mới tinh trong mỗi lần `get()`.
 * - Đồng bộ hóa nhãn (`updateTag` / `revalidateTag`) xuyên suốt nhiều worker qua khóa `vtag:<tag>` trên Valkey 8,
 *   kèm bộ đệm L1 LRU giới hạn 256 mục trên RAM khi chạy đơn tiến trình hoặc Valkey chưa bật.
 */
export interface Next16CacheEntry {
  value: ReadableStream<Uint8Array>;
  tags: string[];
  stale: number;
  timestamp: number;
  expire: number;
  revalidate: number;
}

interface SerializedCacheRecord {
  valueB64: string;
  tags: string[];
  stale: number;
  timestamp: number;
  expire: number;
  revalidate: number;
}

const MAX_LOCAL_ENTRIES = 256;
const TAG_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const localCacheMap = new Map<string, SerializedCacheRecord>();
const localTagExpirations = new Map<string, number>();

function setLocalLru(key: string, record: SerializedCacheRecord): void {
  if (localCacheMap.has(key)) {
    localCacheMap.delete(key);
  } else if (localCacheMap.size >= MAX_LOCAL_ENTRIES) {
    const oldest = localCacheMap.keys().next().value;
    if (oldest !== undefined) {
      localCacheMap.delete(oldest);
    }
  }
  localCacheMap.set(key, record);
}

async function consumeStreamOnceToBuffer(
  stream: ReadableStream<Uint8Array>
): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Buffer[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(
          Buffer.from(value.buffer, value.byteOffset, value.byteLength)
        );
      }
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

function bufferToFreshStream(buf: Buffer): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(buf));
      controller.close();
    },
  });
}

export function createValkeyCacheHandler(options?: { valkeyUrl?: string }) {
  const getValkeyUrl = () =>
    (options?.valkeyUrl ?? process.env.VALKEY_URL ?? '').trim();

  async function resolveMaxTagExpiration(tags: string[]): Promise<number> {
    if (tags.length === 0) return 0;
    let maxTs = 0;
    for (const tag of tags) {
      const localTs = localTagExpirations.get(tag) ?? 0;
      if (localTs > maxTs) maxTs = localTs;
    }

    const url = getValkeyUrl();
    if (url) {
      const replies = await executeValkeyPipeline(url, [
        ['MGET', ...tags.map((t) => `vtag:${t}`)],
      ]);
      const arr = replies?.[0];
      if (Array.isArray(arr)) {
        for (const item of arr) {
          const parsed = typeof item === 'string' ? Number(item) : 0;
          if (Number.isFinite(parsed) && parsed > maxTs) {
            maxTs = parsed;
          }
        }
      }
    }
    return maxTs;
  }

  return {
    async get(
      cacheKey: string,
      softTags: string[] = []
    ): Promise<Next16CacheEntry | undefined> {
      const url = getValkeyUrl();
      let record: SerializedCacheRecord | undefined;

      if (url) {
        const replies = await executeValkeyPipeline(url, [
          ['GET', `vcache:${cacheKey}`],
        ]);
        const raw = replies?.[0];
        if (typeof raw === 'string' && raw.length > 0) {
          try {
            record = JSON.parse(raw) as SerializedCacheRecord;
          } catch {
            record = undefined;
          }
        }
      }

      if (!record) {
        record = localCacheMap.get(cacheKey);
      }
      if (!record) {
        return undefined;
      }

      const nowMs = Date.now();
      if (nowMs > record.timestamp + record.expire * 1000) {
        localCacheMap.delete(cacheKey);
        return undefined;
      }

      const allTags = Array.from(new Set([...record.tags, ...softTags]));
      const maxTagInvalidatedAt = await resolveMaxTagExpiration(allTags);
      if (maxTagInvalidatedAt >= record.timestamp) {
        localCacheMap.delete(cacheKey);
        return undefined;
      }

      const bytes = Buffer.from(record.valueB64, 'base64');
      return {
        value: bufferToFreshStream(bytes),
        tags: record.tags,
        stale: record.stale,
        timestamp: record.timestamp,
        expire: record.expire,
        revalidate: record.revalidate,
      };
    },

    async set(
      cacheKey: string,
      pendingEntry: Promise<Next16CacheEntry>
    ): Promise<void> {
      const entry = await pendingEntry;
      const payloadBytes = await consumeStreamOnceToBuffer(entry.value);

      // Bỏ qua các stream quá lớn (> 2MB) để giữ RAM Valkey luôn gọn nhẹ
      if (payloadBytes.byteLength > 2 * 1024 * 1024) {
        return;
      }

      const record: SerializedCacheRecord = {
        valueB64: payloadBytes.toString('base64'),
        tags: entry.tags,
        stale: entry.stale,
        timestamp: entry.timestamp,
        expire: entry.expire,
        revalidate: entry.revalidate,
      };

      setLocalLru(cacheKey, record);

      const url = getValkeyUrl();
      if (url) {
        const ttlMs = Math.max(
          1000,
          Math.min(entry.expire * 1000, 7 * 24 * 3600 * 1000)
        );
        await executeValkeyPipeline(url, [
          ['SET', `vcache:${cacheKey}`, JSON.stringify(record), 'PX', ttlMs],
        ]);
      }
    },

    async refreshTags(): Promise<void> {
      // Nhãn được đồng bộ trực tiếp qua MGET vtag:<tag> trong getExpiration / get
    },

    async getExpiration(tags: string[]): Promise<number> {
      return resolveMaxTagExpiration(tags);
    },

    async updateTags(tags: string[], _durations?: string[]): Promise<void> {
      if (tags.length === 0) return;
      const nowMs = Date.now();
      for (const tag of tags) {
        localTagExpirations.set(tag, nowMs);
      }

      const url = getValkeyUrl();
      if (url) {
        await executeValkeyPipeline(
          url,
          tags.map((tag) => ['SET', `vtag:${tag}`, nowMs, 'PX', TAG_TTL_MS])
        );
      }
    },
  };
}

const defaultValkeyCacheHandler = createValkeyCacheHandler();
export default defaultValkeyCacheHandler;
