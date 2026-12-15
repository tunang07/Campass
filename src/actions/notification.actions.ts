'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { db } from '@/db';
import { createAuthenticatedAction } from '@/lib/security/action-gateway';
import {
  createTelegramConnectLinkForUser,
  disconnectTelegramForUser,
  getNotificationStatusForUser,
  type TelegramConnectLinkDto,
  type UserNotificationStatusDto,
} from '@/modules/notifications';
import { actionOk, type ActionResult } from '@/types/actions';

export type { TelegramConnectLinkDto, UserNotificationStatusDto };

const emptyInputSchema = z.undefined().optional();

const createTelegramConnectLinkGateway = createAuthenticatedAction(
  {
    actionName: 'notifications.create_telegram_link',
    rateLimit: {
      limit: 20,
      windowSeconds: 600,
      message:
        'Bạn đã tạo quá nhiều liên kết Telegram. Vui lòng thử lại sau ít phút.',
    },
    ipRateLimit: { limit: 120, windowSeconds: 600 },
  },
  emptyInputSchema,
  async ({ user }) => {
    const link = createTelegramConnectLinkForUser(user.id);
    return actionOk(link);
  }
);

export async function createTelegramConnectLinkAction(): Promise<
  ActionResult<TelegramConnectLinkDto>
> {
  return createTelegramConnectLinkGateway(undefined);
}

const disconnectTelegramGateway = createAuthenticatedAction(
  {
    actionName: 'notifications.disconnect_telegram',
    rateLimit: { limit: 20, windowSeconds: 600 },
    ipRateLimit: { limit: 120, windowSeconds: 600 },
  },
  emptyInputSchema,
  async ({ user }) => {
    const res = await disconnectTelegramForUser(user.id, db);
    revalidatePath('/dashboard');
    revalidatePath('/dashboard/profile');
    return actionOk(res);
  }
);

export async function disconnectTelegramAction(): Promise<
  ActionResult<{ disconnected: true }>
> {
  return disconnectTelegramGateway(undefined);
}

const getMyNotificationStatusGateway = createAuthenticatedAction(
  {
    actionName: 'notifications.get_status',
    rateLimit: { limit: 60, windowSeconds: 60 },
    ipRateLimit: { limit: 300, windowSeconds: 60 },
  },
  emptyInputSchema,
  async ({ user }) => {
    const status = await getNotificationStatusForUser(user.id, db);
    return actionOk(status);
  }
);

export async function getMyNotificationStatusAction(): Promise<
  ActionResult<UserNotificationStatusDto>
> {
  return getMyNotificationStatusGateway(undefined);
}
