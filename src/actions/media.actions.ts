'use server';

import { getCurrentUserProfile } from '@/lib/auth/session';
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

    const validIds = fileIds
      .map((id) => id.trim())
      .filter((id) => id.length > 0)
      .slice(0, 10);

    const res = await deleteImageKitFiles(validIds);
    return actionOk({ deletedCount: res.deletedCount });
  } catch (error) {
    captureServerException(error, { action: 'cleanupOrphanedDraftImagesAction' });
    return actionErr('INTERNAL_ERROR', 'Không thể dọn ảnh nháp lúc này.');
  }
}
