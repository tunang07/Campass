import Link from 'next/link';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { CreateBundleForm } from '@/components/bundles/CreateBundleForm';
import { ensureDatabaseReady } from '@/db/ensure-ready';
import { db } from '@/db';
import { hanoiLandmarks, listings } from '@/db/schema';
import {
  getAuthenticatedIdentity,
  getCurrentUserProfile,
} from '@/lib/auth/session';
import { Button } from '@/components/ui/button';

export default async function NewBundlePage(): Promise<React.JSX.Element> {
  const identity = await getAuthenticatedIdentity();
  if (!identity) {
    redirect('/login?next=/bundles/new');
  }

  const profile = await getCurrentUserProfile();
  if (!profile) {
    redirect('/onboarding');
  }

  await ensureDatabaseReady();

  const [myActiveListings, landmarks] = await Promise.all([
    db
      .select({
        id: listings.id,
        title: listings.title,
        priceVnd: listings.priceVnd,
      })
      .from(listings)
      .where(
        and(
          eq(listings.sellerId, profile.id),
          eq(listings.status, 'ACTIVE'),
          isNull(listings.deletedAt)
        )
      ),
    db.select().from(hanoiLandmarks).orderBy(asc(hanoiLandmarks.name)),
  ]);

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Tạo Combo Chuyển Trọ 60 giây
          </h1>
          <p className="text-xs text-slate-500">
            Gom 3–15 món vào 1 link chia sẻ nhóm Facebook/Zalo trường
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/bundles">
            <ArrowLeft className="h-4 w-4" />
            Quay lại Combo Chuyển Trọ
          </Link>
        </Button>
      </div>

      <CreateBundleForm
        defaultOpen
        myActiveListings={myActiveListings}
        landmarks={landmarks.map((l) => ({
          id: l.id,
          name: l.name,
          district: l.district,
        }))}
        defaultDistrict={profile.hanoiDistrict}
        defaultLandmarkId={profile.primaryLandmarkId ?? landmarks[0]?.id ?? 1}
      />
    </div>
  );
}
