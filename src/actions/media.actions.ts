'use server';

import { and, isNotNull, isNull } from 'drizzle-orm';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { listings, users } from '@/db/schema';
import { getCurrentUserProfile } from '@/lib/auth/session';
import { consumeRateLimit } from '@/lib/rate-limit';
import { captureServerException } from '@/lib/telemetry';
import { deleteImageKitFiles } from '@/services/imagekit.service';
import { actionErr, actionOk, type ActionResult } from '@/types/actions';

export async function cleanupOrphanedDraftImagesAction(
  fileIds: string[]
): Promise<ActionResult<{ deletedCount: number }>> {
  try {
    const profile = await getCurrentUserProfile();
    if (!profile) {
      return actionErr('UNAUTHORIZED', 'Vui lòng đăng nhập để thực hiện thao tác.');
    }

    const validIds = Array.from(
      new Set(
        fileIds
          .map((id) => id.trim())
          .filter((id) => id.length > 0 && id.length <= 128)
      )
    ).slice(0, 10);

    if (validIds.length === 0) {
      return actionOk({ deletedCount: 0 });
    }

    const rl = await consumeRateLimit({
      key: `cleanup_draft_img:${profile.id}`,
      limit: 30,
      windowSeconds: 3600,
    });
    if (!rl.allowed) {
      return actionErr(
        'RATE_LIMITED',
        'Bạn đã gửi quá nhiều yêu cầu dọn ảnh nháp. Vui lòng thử lại sau.'
      );
    }

    await ensureDatabaseReady();

    // Chống IDOR tuyệt đối: Tuyệt đối không cho phép xóa bất kỳ fileId nào đã được gắn vào tin đăng hoặc avatar hiện hữu
    const [activeListingImages, userAvatarFiles] = await Promise.all([
      db
        .select({ images: listings.images })
        .from(listings)
        .where(and(isNull(listings.deletedAt))),
      db
        .select({ avatarFileId: users.avatarFileId })
        .from(users)
        .where(isNotNull(users.avatarFileId)),
    ]);

    const protectedFileIds = new Set<string>();
    for (const row of activeListingImages) {
      for (const img of row.images) {
        if (img.fileId) {
          protectedFileIds.add(img.fileId);
        }
      }
    }
    for (const row of userAvatarFiles) {
      if (row.avatarFileId) {
        protectedFileIds.add(row.avatarFileId);
      }
    }

    const safeOrphanIds = validIds.filter((id) => !protectedFileIds.has(id));
    if (safeOrphanIds.length === 0) {
      return actionOk({ deletedCount: 0 });
    }

    const res = await deleteImageKitFiles(safeOrphanIds);
    return actionOk({ deletedCount: res.deletedCount });
  } catch (error) {
    captureServerException(error, { action: 'cleanupOrphanedDraftImagesAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể dọn ảnh nháp lúc này.');
  }
}
