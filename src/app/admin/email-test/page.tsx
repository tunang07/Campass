import { redirect } from 'next/navigation';
import { AdminForbiddenView } from '@/components/admin/shell/AdminForbiddenView';
import { resolveAdminPageAccess } from '@/lib/admin/page-guard';

/**
 * Route cũ `/admin/email-test` được giữ lại để không vỡ liên kết:
 * công cụ kiểm thử mail .edu.vn đã được tích hợp vào `/admin#system-health`.
 */
export default async function AdminEmailTestLegacyPage(): Promise<React.JSX.Element> {
  const access = await resolveAdminPageAccess('/admin/email-test');
  if (!access.ok) {
    return <AdminForbiddenView />;
  }
  redirect('/admin#system-health');
}
