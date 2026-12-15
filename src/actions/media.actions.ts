'use server';

import { db } from '@/db';
import { executeAuthenticatedAction } from '@/lib/security/action-gateway';
import {
  cleanupOrphanedDraftImagesForUser,
  cleanupOrphanedDraftImagesSchema,
} from '@/modules/media';
import type { ActionResult } from '@/types/actions';

export async function cleanupOrphanedDraftImagesAction(
  fileIds: string[]
): Promise<ActionResult<{ deletedCount: number }>> {
  return executeAuthenticatedAction(
    {
      actionName: 'media.cleanup_draft_images',
      rateLimit: {
        limit: 30,
        windowSeconds: 3600,
        message:
          'Bạn đã gửi quá nhiều yêu cầu dọn ảnh nháp. Vui lòng thử lại sau.',
      },
      ipRateLimit: { limit: 180, windowSeconds: 3600 },
    },
    cleanupOrphanedDraftImagesSchema,
    fileIds,
    async ({ user, input }) =>
      cleanupOrphanedDraftImagesForUser(user.id, input, db)
  );
}
