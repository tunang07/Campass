import 'server-only';

/**
 * Shared Lightweight In-Memory Circuit Breaker cho toàn bộ các gọi Google Gemini Vision API
 * (Snap-to-Bundle lẫn Analyze-Photo):
 * - Tự động ngắt mạch (open) trong 30 giây sau 3 lỗi upstream liên tiếp.
 * - Khi mạch mở, mọi yêu cầu AI lập tức fallback thủ công trong 0ms thay vì làm treo request.
 */
export const GEMINI_CIRCUIT_BREAKER_THRESHOLD = 3;
export const GEMINI_CIRCUIT_BREAKER_COOLDOWN_MS = 30_000;

let consecutiveUpstreamFailures = 0;
let circuitOpenUntilMs = 0;

export function isGeminiCircuitOpen(nowMs: number = Date.now()): boolean {
  return circuitOpenUntilMs > nowMs;
}

export function recordGeminiUpstreamSuccess(): void {
  consecutiveUpstreamFailures = 0;
  circuitOpenUntilMs = 0;
}

export function recordGeminiUpstreamFailure(nowMs: number = Date.now()): void {
  consecutiveUpstreamFailures += 1;
  if (consecutiveUpstreamFailures >= GEMINI_CIRCUIT_BREAKER_THRESHOLD) {
    circuitOpenUntilMs = nowMs + GEMINI_CIRCUIT_BREAKER_COOLDOWN_MS;
  }
}

export function resetGeminiCircuitBreakerForTesting(): void {
  consecutiveUpstreamFailures = 0;
  circuitOpenUntilMs = 0;
}
