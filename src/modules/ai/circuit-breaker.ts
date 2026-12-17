import 'server-only';

import { executeValkeyPipeline } from '@/lib/cache/valkey-resp';
import { getEnv } from '@/lib/env';

/**
 * Shared Lightweight In-Memory + Valkey 8 Circuit Breaker & Behavioral AI Quota (Q15)
 * cho toàn bộ các gọi Google Gemini Vision API (Snap-to-Bundle lẫn Analyze-Photo):
 * - Hạn ngạch hành vi: 2 lượt/ngày cho tài khoản mới chưa xác thực; 5 lượt/ngày cho tài khoản .edu.vn hoặc uy tín.
 * - Tự động ngắt mạch (open) trong 30 giây sau 3 lỗi upstream liên tiếp.
 */
export const GEMINI_CIRCUIT_BREAKER_THRESHOLD = 3;
export const GEMINI_CIRCUIT_BREAKER_COOLDOWN_MS = 30_000;
export const NEW_ACCOUNT_DAILY_AI_QUOTA = 2;
export const TRUSTED_ACCOUNT_DAILY_AI_QUOTA = 5;

let consecutiveUpstreamFailures = 0;
let circuitOpenUntilMs = 0;

export function evaluateBehavioralDailyAiQuota(user: {
  isEduVerified: boolean;
  completedPassesCount: number;
  trustScore: number;
  noShowFlags: number;
  createdAt: Date;
  now?: Date;
}): { dailyLimit: number; tier: 'NEW' | 'TRUSTED' } {
  const nowMs = (user.now ?? new Date()).getTime();
  const ageDays = Math.max(
    0,
    (nowMs - user.createdAt.getTime()) / (24 * 3600 * 1000)
  );
  const isTrusted =
    user.noShowFlags === 0 &&
    (user.isEduVerified ||
      user.completedPassesCount >= 2 ||
      (ageDays >= 14 && user.trustScore >= 105));

  return {
    dailyLimit: isTrusted
      ? TRUSTED_ACCOUNT_DAILY_AI_QUOTA
      : NEW_ACCOUNT_DAILY_AI_QUOTA,
    tier: isTrusted ? 'TRUSTED' : 'NEW',
  };
}

export function isGeminiCircuitOpen(nowMs: number = Date.now()): boolean {
  return circuitOpenUntilMs > nowMs;
}

export function recordGeminiUpstreamSuccess(): void {
  consecutiveUpstreamFailures = 0;
  circuitOpenUntilMs = 0;
  const valkeyUrl = getEnv().VALKEY_URL.trim();
  if (valkeyUrl) {
    void executeValkeyPipeline(valkeyUrl, [['DEL', 'cb:gemini:open', 'cb:gemini:fails']]);
  }
}

export function recordGeminiUpstreamFailure(nowMs: number = Date.now()): void {
  consecutiveUpstreamFailures += 1;
  if (consecutiveUpstreamFailures >= GEMINI_CIRCUIT_BREAKER_THRESHOLD) {
    circuitOpenUntilMs = nowMs + GEMINI_CIRCUIT_BREAKER_COOLDOWN_MS;
  }
  const valkeyUrl = getEnv().VALKEY_URL.trim();
  if (valkeyUrl) {
    void executeValkeyPipeline(valkeyUrl, [
      ['INCR', 'cb:gemini:fails'],
      ['PEXPIRE', 'cb:gemini:fails', GEMINI_CIRCUIT_BREAKER_COOLDOWN_MS],
    ]).then((rep) => {
      if (typeof rep?.[0] === 'number' && rep[0] >= GEMINI_CIRCUIT_BREAKER_THRESHOLD) {
        circuitOpenUntilMs = Math.max(
          circuitOpenUntilMs,
          Date.now() + GEMINI_CIRCUIT_BREAKER_COOLDOWN_MS
        );
      }
    });
  }
}

export function resetGeminiCircuitBreakerForTesting(): void {
  consecutiveUpstreamFailures = 0;
  circuitOpenUntilMs = 0;
}
