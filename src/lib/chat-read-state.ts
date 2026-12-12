'use client';

const CHAT_READ_STORAGE_KEY = 'campass:chat-read-timestamps:v1';
export const CHAT_READ_UPDATED_EVENT = 'campass:chat-read-updated';

export type ChatReadMap = Record<string, number>;

export function readChatReadMap(): ChatReadMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CHAT_READ_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const clean: ChatReadMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function markConversationAsRead(
  conversationId: string,
  atMs: number = Date.now()
): void {
  if (typeof window === 'undefined' || !conversationId) return;
  try {
    const current = readChatReadMap();
    const prev = current[conversationId] ?? 0;
    const nextTs = Math.max(prev, atMs);
    if (nextTs === prev) return;
    current[conversationId] = nextTs;
    window.localStorage.setItem(CHAT_READ_STORAGE_KEY, JSON.stringify(current));
    window.dispatchEvent(new CustomEvent(CHAT_READ_UPDATED_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

export function isConversationUnread(
  conversationId: string,
  lastIncomingAtIso: string | null | undefined,
  readMap: ChatReadMap
): boolean {
  if (!lastIncomingAtIso) return false;
  const incomingMs = Date.parse(lastIncomingAtIso);
  if (Number.isNaN(incomingMs)) return false;
  const lastReadMs = readMap[conversationId] ?? 0;
  return incomingMs > lastReadMs;
}
