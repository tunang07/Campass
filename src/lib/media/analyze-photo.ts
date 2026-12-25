import 'server-only';

import { z } from 'zod';
import { db, type AppDatabase } from '@/db';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { VALID_CATEGORY_SLUGS } from '@/lib/constants/categories';
import { getEnv } from '@/lib/env';
import { validateUploadedImageBytes } from '@/lib/media/validate-upload';
import { moderateListingContent } from '@/lib/moderation';
import { consumeRateLimit } from '@/lib/rate-limit';
import { recordTelemetryEvent } from '@/lib/telemetry';
import {
  isGeminiCircuitOpen,
  recordGeminiUpstreamFailure,
  recordGeminiUpstreamSuccess,
} from '@/modules/ai';

export const MAX_ANALYZE_PHOTO_BYTES = 500 * 1024; // 500KB strict request ceiling
export const ANALYZE_PHOTO_RATE_LIMIT_PER_HOUR = 10;
const VISION_API_TIMEOUT_MS = 3_500;

export const ALLOWED_ANALYZE_CATEGORY_SLUGS = VALID_CATEGORY_SLUGS;

const AI_URL_SCRUB_REGEX =
  /(?:https?:\/\/[^\s]+|www\.[^\s]+|\b[a-z0-9-]+\.(?:com|vn|net|org|io|me|xyz|info|edu\.vn)(?:\/[^\s]*)?)/gi;
const AI_VN_PHONE_SCRUB_REGEX = /(?:\+?84|0)(?:[\s.-]*\d){8,10}\b/g;
const AI_BANK_ACCOUNT_SCRUB_REGEX =
  /(?:\b(?:stk|số\s*tài\s*khoản|so\s*tai\s*khoan)\b[:\s-]*\d{6,}|\b\d{9,19}\b)/gi;

function stripUnsafeText(input: string): string {
  const noTags = input.replace(/<[^>]*>/g, ' ');
  let cleaned = '';
  for (let i = 0; i < noTags.length; i += 1) {
    const code = noTags.charCodeAt(i);
    cleaned += code < 32 || code === 127 ? ' ' : noTags[i]!;
  }
  return cleaned.replace(/\s+/g, ' ').trim();
}

function scrubAiGeneratedPiiText(input: string): string {
  return stripUnsafeText(input)
    .replace(AI_URL_SCRUB_REGEX, ' ')
    .replace(AI_VN_PHONE_SCRUB_REGEX, ' ')
    .replace(AI_BANK_ACCOUNT_SCRUB_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const photoAnalysisSuggestionSchema = z.object({
  title: z
    .string()
    .transform(scrubAiGeneratedPiiText)
    .pipe(z.string().min(4).max(120)),
  categorySlug: z
    .enum(ALLOWED_ANALYZE_CATEGORY_SLUGS)
    .catch('noi-that-phong-tro'),
  condition: z
    .enum(['LIKE_NEW', 'GOOD', 'FAIR', 'WELL_USED'])
    .catch('GOOD'),
  suggestedPriceVnd: z
    .number()
    .int()
    .min(0)
    .max(5_000_000)
    .nullable()
    .optional()
    .default(null),
  courseCode: z
    .string()
    .optional()
    .default('')
    .transform((v) =>
      stripUnsafeText(v)
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 20)
    ),
  description: z
    .string()
    .optional()
    .default('')
    .transform((v) => scrubAiGeneratedPiiText(v).slice(0, 500)),
});

export type PhotoAnalysisSuggestion = z.infer<
  typeof photoAnalysisSuggestionSchema
>;

export type AnalyzePhotoServiceResult =
  | {
      ok: true;
      mode: 'ai_vision' | 'manual_fallback';
      aiAvailable: boolean;
      detectedMime: string;
      remainingQuotaThisHour: number;
      suggestion: PhotoAnalysisSuggestion | null;
      message?: string;
    }
  | {
      ok: false;
      status: 400 | 413 | 429;
      code:
        | 'EMPTY_FILE'
        | 'FILE_TOO_LARGE'
        | 'INVALID_MAGIC_BYTES'
        | 'MIME_MISMATCH'
        | 'RATE_LIMITED';
      message: string;
      resetAt?: string;
    };

/**
 * Validate + sanitize đầu ra từ Vision API bằng Zod và kiểm tra bộ lọc hàng cấm.
 */
export function sanitizePhotoAnalysisOutput(
  raw: unknown
): PhotoAnalysisSuggestion | null {
  const parsed = photoAnalysisSuggestionSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }

  const mod = moderateListingContent({
    title: parsed.data.title,
    description: parsed.data.description,
  });
  if (mod.verdict === 'HARD_BLOCK') {
    return null;
  }

  return parsed.data;
}

function extractJsonObjectFromText(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    return null;
  }
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}

/**
 * Pipeline phân tích ảnh đăng tin 15 giây (Chốt chặn #5):
 * 1. Xác thực kích thước <= 500KB và magic bytes bằng `validate-upload.ts` TRƯỚC khi gọi Vision API.
 * 2. Áp rate-limit theo `userId` (mặc định 10 lượt/giờ).
 * 3. Graceful Degradation hoàn hảo khi không có Vision API key hoặc API ngoài gặp sự cố.
 * 4. Validate + sanitize đầu ra bằng `zod` và bộ lọc nội dung cấm.
 */
export async function analyzeListingPhotoForUser(params: {
  userId: string;
  imageBytes: Uint8Array;
  declaredMime?: string | null;
  database?: AppDatabase;
  apiKeyOverride?: string;
  fetchImpl?: typeof fetch;
  now?: Date;
  skipHourlyRateLimit?: boolean;
}): Promise<AnalyzePhotoServiceResult> {
  const database = params.database ?? db;
  if (database === db) {
    await ensureDatabaseReady();
  }
  const now = params.now ?? new Date();
  const nowMs = now.getTime();

  // 1. Kiểm tra kích thước <= 500KB + Magic Bytes TRƯỚC khi tốn quota hay gọi Vision API
  const validation = validateUploadedImageBytes(params.imageBytes, {
    declaredMime: params.declaredMime,
    maxBytes: MAX_ANALYZE_PHOTO_BYTES,
    allowHeic: false,
  });

  if (!validation.ok) {
    return {
      ok: false,
      status: validation.code === 'FILE_TOO_LARGE' ? 413 : 400,
      code: validation.code,
      message: validation.message,
    };
  }

  // 2. Rate-limit theo userId (tối đa 10 lượt/giờ — có thể bỏ qua khi route đã áp hạn mức ngày tập trung)
  let remainingQuotaThisHour = ANALYZE_PHOTO_RATE_LIMIT_PER_HOUR;
  if (!params.skipHourlyRateLimit) {
    const rl = await consumeRateLimit({
      key: `analyze_photo:${params.userId}`,
      limit: ANALYZE_PHOTO_RATE_LIMIT_PER_HOUR,
      windowSeconds: 3600,
      database,
      now,
    });

    if (!rl.allowed) {
      return {
        ok: false,
        status: 429,
        code: 'RATE_LIMITED',
        message:
          'Bạn đã dùng hết 10 lượt gợi ý AI từ ảnh trong giờ này. Bạn vẫn có thể điền nhanh bằng các chip 1 chạm bên dưới!',
        resetAt: rl.resetAt.toISOString(),
      };
    }
    remainingQuotaThisHour = rl.remaining;
  }

  // 3. Kiểm tra Vision API key -> Graceful Degradation hoàn hảo khi không cấu hình
  const apiKey = (
    params.apiKeyOverride !== undefined
      ? params.apiKeyOverride
      : getEnv().GEMINI_API_KEY
  ).trim();

  if (!apiKey) {
    recordTelemetryEvent('listing.photo_analyzed', {
      mode: 'manual_fallback',
    });
    return {
      ok: true,
      mode: 'manual_fallback',
      aiAvailable: false,
      detectedMime: validation.detectedMime,
      remainingQuotaThisHour,
      suggestion: null,
      message:
        'Gợi ý tự động AI chưa kích hoạt — bạn vẫn có thể chọn nhanh danh mục & giá 1 chạm ngay bên dưới.',
    };
  }

  // 3.5. Shared Gemini Circuit Breaker (3 lỗi liên tiếp / 30s -> fallback 0ms không treo request)
  if (isGeminiCircuitOpen(nowMs)) {
    recordTelemetryEvent('listing.photo_analyzed', {
      mode: 'manual_fallback',
    });
    return {
      ok: true,
      mode: 'manual_fallback',
      aiAvailable: false,
      detectedMime: validation.detectedMime,
      remainingQuotaThisHour,
      suggestion: null,
      message:
        'Dịch vụ gợi ý ảnh đang tạm nghỉ sau nhiều lỗi liên tiếp — bạn hãy điền nhanh bằng các chip bên dưới.',
    };
  }

  // 4. Gọi Gemini Vision API (chỉ khi đã qua magic-byte & rate-limit)
  const fetchImpl = params.fetchImpl ?? fetch;
  try {
    const base64Image = Buffer.from(params.imageBytes).toString('base64');
    const prompt = [
      'Bạn là trợ lý điền tin pass đồ sinh viên Hà Nội (tiếng Việt, ngắn gọn, phi thương mại).',
      'Trả về DUY NHẤT 1 đối tượng JSON (không markdown) gồm các trường:',
      '{ "title": string (6-90 ký tự tiếng Việt có dấu), "categorySlug": one of ["giao-trinh-dai-hoc","on-thi-thpt-ielts-hsa-tsa","dung-cu-hoc-tap-casio","noi-that-phong-tro","dien-gia-dung-sinh-vien","phu-kien-cong-nghe","thiet-bi-gia-tri-cao-18-plus","xe-dap-di-hoc","thoi-trang-dong-phuc","phuong-tien-dang-ky-18-plus"], "condition": one of ["LIKE_NEW","GOOD","FAIR","WELL_USED"], "suggestedPriceVnd": integer | null, "courseCode": string (nếu thấy mã môn trên bìa sách, ngược lại ""), "description": string (mô tả ngắn 1-2 câu) }.',
    ].join(' ');

    const response = await fetchImpl(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal: AbortSignal.timeout(VISION_API_TIMEOUT_MS),
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inline_data: {
                    mime_type: validation.detectedMime,
                    data: base64Image,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 320,
            responseMimeType: 'application/json',
          },
        }),
      }
    );

    if (!response.ok) {
      recordGeminiUpstreamFailure(nowMs);
      return {
        ok: true,
        mode: 'manual_fallback',
        aiAvailable: false,
        detectedMime: validation.detectedMime,
        remainingQuotaThisHour,
        suggestion: null,
        message:
          'Dịch vụ gợi ý ảnh tạm bận — bạn vẫn có thể điền nhanh bằng các chip bên dưới.',
      };
    }

    const payload = (await response.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const rawText =
      payload.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('\n') ?? '';

    const rawJson = extractJsonObjectFromText(rawText);
    const suggestion = sanitizePhotoAnalysisOutput(rawJson);

    recordGeminiUpstreamSuccess();
    recordTelemetryEvent('listing.photo_analyzed', {
      mode: suggestion ? 'ai_vision' : 'manual_fallback',
    });

    return {
      ok: true,
      mode: suggestion ? 'ai_vision' : 'manual_fallback',
      aiAvailable: true,
      detectedMime: validation.detectedMime,
      remainingQuotaThisHour,
      suggestion,
      message: suggestion
        ? 'Đã gợi ý nhanh thông tin từ ảnh — bạn hãy kiểm tra lại trước khi đăng!'
        : 'Chưa nhận diện rõ món đồ — bạn hãy chọn nhanh bằng chip bên dưới.',
    };
  } catch {
    recordGeminiUpstreamFailure(nowMs);
    return {
      ok: true,
      mode: 'manual_fallback',
      aiAvailable: false,
      detectedMime: validation.detectedMime,
      remainingQuotaThisHour,
      suggestion: null,
      message:
        'Không thể kết nối gợi ý AI lúc này — form đăng tin thủ công vẫn hoạt động bình thường.',
    };
  }
}
