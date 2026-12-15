'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { db } from '@/db';
import { executeAuthenticatedAction } from '@/lib/security/action-gateway';
import {
  listMyConversationsPreviewForUser,
  markConversationRead,
  markConversationReadSchema,
  sendChatMessageForUser,
  sendMessageSchema,
  startConversationForListingForBuyer,
  startConversationSchema,
  syncConversationMessagesForUser,
  syncConversationMessagesSchema,
  type MarkConversationReadInput,
  type PublicChatMessageMetadata,
  type QuickConversationThreadDto,
  type SendChatMessageInput,
  type StartConversationInput,
  type SyncConversationMessagesInput,
  type SyncedChatMessageDto,
} from '@/modules/messaging';
import type { ActionResult } from '@/types/actions';

export type {
  MarkConversationReadInput,
  PublicChatMessageMetadata,
  QuickConversationThreadDto,
  SendChatMessageInput,
  StartConversationInput,
  SyncConversationMessagesInput,
  SyncedChatMessageDto,
};

export async function sendChatMessageAction(
  rawInput: SendChatMessageInput
): Promise<
  ActionResult<{
    id: string;
    content: string;
    messageType: string;
    metadata: PublicChatMessageMetadata | null;
    createdAt: string;
  }>
> {
  return executeAuthenticatedAction(
    {
      actionName: 'messaging.send_message',
      rateLimit: {
        limit: 30,
        windowSeconds: 60,
        message: 'Bạn gửi tin quá nhanh. Vui lòng chờ vài giây rồi thử lại.',
      },
      ipRateLimit: { limit: 300, windowSeconds: 60 },
    },
    sendMessageSchema,
    rawInput,
    async ({ user, input }) => sendChatMessageForUser(user.id, input, db)
  );
}

export async function markConversationReadAction(
  params: MarkConversationReadInput
): Promise<
  ActionResult<{
    conversationId: string;
    role: 'BUYER' | 'SELLER';
    unreadCountBuyer: number;
    unreadCountSeller: number;
  }>
> {
  return executeAuthenticatedAction(
    {
      actionName: 'messaging.mark_read',
      rateLimit: { limit: 120, windowSeconds: 60 },
    },
    markConversationReadSchema,
    params,
    async ({ user, input }) =>
      markConversationRead(user.id, input.conversationId, db)
  );
}

export async function syncConversationMessagesAction(
  params: SyncConversationMessagesInput
): Promise<ActionResult<SyncedChatMessageDto[]>> {
  return executeAuthenticatedAction(
    {
      actionName: 'messaging.sync_messages',
      rateLimit: { limit: 120, windowSeconds: 60 },
    },
    syncConversationMessagesSchema,
    params,
    async ({ user, input }) =>
      syncConversationMessagesForUser(user.id, input, db)
  );
}

const emptySchema = z.undefined();

export async function listMyConversationsPreviewAction(): Promise<
  ActionResult<QuickConversationThreadDto[]>
> {
  return executeAuthenticatedAction(
    {
      actionName: 'messaging.list_previews',
      rateLimit: { limit: 60, windowSeconds: 60 },
    },
    emptySchema,
    undefined,
    async ({ user }) => listMyConversationsPreviewForUser(user.id, db)
  );
}

export async function startConversationForListingAction(
  params: StartConversationInput
): Promise<ActionResult<{ conversationId: string }>> {
  return executeAuthenticatedAction(
    {
      actionName: 'messaging.start_conversation',
      rateLimit: { limit: 20, windowSeconds: 60 },
      ipRateLimit: { limit: 180, windowSeconds: 60 },
    },
    startConversationSchema,
    params,
    async ({ user, input }) => {
      const res = await startConversationForListingForBuyer(user.id, input, db);
      if (res.ok) {
        revalidatePath('/messages');
      }
      return res;
    }
  );
}
