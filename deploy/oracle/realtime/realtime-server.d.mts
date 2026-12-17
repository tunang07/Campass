import type http from 'node:http';

export interface RealtimeWsServerInstance {
  server: http.Server;
  dispatchRealtimePayload: (rawJson: string | Record<string, unknown>) => void;
  getStats: () => {
    connections: number;
    authenticatedUsers: number;
    rooms: number;
  };
  close: () => Promise<void>;
}

export function resolveSessionHmacSecret(
  env?: NodeJS.ProcessEnv
): Buffer;

export function verifySignedSessionCookie(
  rawCookieHeader: string | undefined,
  secretBuffer: Buffer,
  env?: NodeJS.ProcessEnv
): { userId: string; sver: number } | null;

export function encodeWsFrame(
  opcode: number,
  payloadBuffer?: Buffer
): Buffer;

export function createRealtimeWsServer(options?: {
  env?: NodeJS.ProcessEnv;
  heartbeatIntervalMs?: number;
}): RealtimeWsServerInstance;
