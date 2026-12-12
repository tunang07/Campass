import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getCurrentUserProfile } from '@/lib/auth/session';
import { extractClientIp } from '@/lib/client-ip';
import { getEnv } from '@/lib/env';
import { consumeRateLimit } from '@/lib/rate-limit';
import { verifyCloudflareTurnstileToken } from '@/lib/turnstile';
import { createImageKitUploadSignature } from '@/services/imagekit.service';

const uploadAuthPayloadSchema = z
  .object({
    turnstileToken: z.string().optional(),
  })
  .optional();

export async function POST(request: NextRequest): Promise<NextResponse> {
  const profile = await getCurrentUserProfile();
  if (!profile) {
    return NextResponse.json(
      {
        ok: false,
        code: 'UNAUTHORIZED',
        message: 'Bạn cần đăng nhập để tải ảnh sản phẩm lên.',
      },
      { status: 401 }
    );
  }

  let turnstileToken: string | undefined;
  try {
    const contentType = request.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      const parsed = uploadAuthPayloadSchema.safeParse(await request.json());
      if (parsed.success) {
        turnstileToken = parsed.data?.turnstileToken;
      }
    }
  } catch {
    // Empty body is valid for default client POST
  }

  const clientIp = extractClientIp(request.headers);

  // 1. Cloudflare Turnstile Bot Check (No-op locally when TURNSTILE_SECRET_KEY is empty)
  const turnstile = await verifyCloudflareTurnstileToken({
    token: turnstileToken,
    remoteIp: clientIp,
  });
  if (!turnstile.success) {
    return NextResponse.json(
      {
        ok: false,
        code: 'FORBIDDEN',
        message: 'Xác thực chống bot Cloudflare Turnstile không hợp lệ. Vui lòng tải lại trang.',
      },
      { status: 403 }
    );
  }

  // 2. Giới hạn theo tài khoản: tối đa 10 ảnh/giờ/user
  const userRl = await consumeRateLimit({
    key: `imagekit_upload:${profile.id}`,
    limit: 10,
    windowSeconds: 3600,
  });

  if (!userRl.allowed) {
    return NextResponse.json(
      {
        ok: false,
        code: 'RATE_LIMITED',
        message:
          'Bạn đã tải lên tối đa 10 ảnh trong 1 giờ qua. Vui lòng chờ ít phút để tiếp tục.',
        resetAt: userRl.resetAt.toISOString(),
      },
      { status: 429 }
    );
  }

  // 3. Giới hạn theo IP biên Cloudflare nhưng NỚI RỘNG mức chịu tải NAT Ký túc xá / Giảng đường (120 ảnh/giờ/IP)
  if (clientIp !== 'unknown') {
    const ipRl = await consumeRateLimit({
      key: `imagekit_upload_ip:${clientIp}`,
      limit: 120,
      windowSeconds: 3600,
    });
    if (!ipRl.allowed) {
      return NextResponse.json(
        {
          ok: false,
          code: 'RATE_LIMITED',
          message:
            'Mạng khu vực hiện có lưu lượng tải ảnh bất thường. Vui lòng thử lại sau ít phút.',
          resetAt: ipRl.resetAt.toISOString(),
        },
        { status: 429 }
      );
    }
  }

  const env = getEnv();
  const authParams = createImageKitUploadSignature();
  const isLocalStubMode =
    env.IMAGEKIT_PRIVATE_KEY === 'private_local_dev_key' ||
    env.IMAGEKIT_PRIVATE_KEY === 'private_example_key';

  return NextResponse.json(
    {
      ok: true,
      data: {
        ...authParams,
        remainingQuotaThisHour: userRl.remaining,
        isLocalStubMode,
        constraints: {
          maxWebpBytes: 200 * 1024,
          maxHeicFallbackBytes: 5 * 1024 * 1024,
          allowedMimes: [
            'image/webp',
            'image/jpeg',
            'image/png',
            'image/heic',
            'image/heif',
          ],
        },
      },
    },
    { status: 200 }
  );
}
