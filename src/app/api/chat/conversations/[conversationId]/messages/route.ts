import { NextResponse, type NextRequest } from 'next/server';
import { metric } from '@/lib/telemetry';
import { isDalAuthorizationError, requireUser } from '@/lib/dal/auth';
import {
  consumeChatPollMemoryRateLimit,
  queryConversationDeltaForUser,
} from '@/modules/messaging';

const PRIVATE_NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store, no-cache, must-revalidate',
} as const;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ conversationId: string }> }
): Promise<NextResponse> {
  const startedAt = performance.now();
  let metricOutcome = 'error';

  try {
    let user: Awaited<ReturnType<typeof requireUser>>;
    try {
      user = await requireUser();
    } catch (error) {
      metricOutcome = 'unauthorized';
      if (isDalAuthorizationError(error)) {
        return NextResponse.json(
          { ok: false, code: error.code, message: error.message },
          { status: error.status, headers: PRIVATE_NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        {
          ok: false,
          code: 'UNAUTHORIZED',
          message: 'Bạn cần đăng nhập để đồng bộ tin nhắn.',
        },
        { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    // Bộ bảo vệ đọc nhẹ trên RAM (90 req/phút/user, 0 ghi bảng PostgreSQL `rate_limits`)
    const memRl = consumeChatPollMemoryRateLimit(user.id);
    if (!memRl.allowed) {
      metricOutcome = 'rate_limited_memory';
      return NextResponse.json(
        {
          ok: false,
          code: 'RATE_LIMITED',
          message: 'Tần suất đồng bộ tin nhắn quá nhanh. Vui lòng chờ vài giây.',
          resetAt: new Date(memRl.resetAtMs).toISOString(),
        },
        { status: 429, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const { conversationId } = await context.params;
    const searchParams = request.nextUrl.searchParams;
    const rawAfterCreatedAt = searchParams.get('afterCreatedAt');
    const rawAfterId = searchParams.get('afterId');

    const deltaResult = await queryConversationDeltaForUser(user.id, {
      conversationId,
      afterCreatedAt:
        rawAfterCreatedAt && rawAfterCreatedAt.trim().length > 0
          ? rawAfterCreatedAt.trim()
          : undefined,
      afterId:
        rawAfterId && rawAfterId.trim().length > 0
          ? rawAfterId.trim()
          : undefined,
    });

    if (!deltaResult.ok) {
      metricOutcome = deltaResult.code.toLowerCase();
      return NextResponse.json(
        {
          ok: false,
          code: deltaResult.code,
          message: deltaResult.message,
        },
        { status: deltaResult.status, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    metricOutcome = 'success';
    return NextResponse.json(
      {
        ok: true,
        messages: deltaResult.data.messages,
        activeAppointment: deltaResult.data.activeAppointment,
        activePriceOffer: deltaResult.data.activePriceOffer,
      },
      { status: 200, headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch {
    metricOutcome = 'error';
    return NextResponse.json(
      {
        ok: false,
        code: 'INTERNAL_ERROR',
        message: 'Không thể đồng bộ tin nhắn lúc này.',
      },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS }
    );
  } finally {
    metric('campass.chat_delta_sync.requests', 1, { outcome: metricOutcome });
    metric(
      'campass.chat_delta_sync.duration_ms',
      performance.now() - startedAt,
      { outcome: metricOutcome }
    );
  }
}
