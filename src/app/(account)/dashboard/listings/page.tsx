import { MyListingsManager } from '@/components/listings/MyListingsManager';
import { requireAccountPageUser } from '@/lib/dal/page-guard';
import { listSellerListingsForDashboard } from '@/modules/catalog';

export default async function DashboardListingsPage(): Promise<React.JSX.Element> {
  const profile = await requireAccountPageUser('/dashboard/listings');

  const rows = await listSellerListingsForDashboard(profile.id);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      <MyListingsManager
        camcoinBalance={profile.camcoinBalance}
        camcoinStaked={profile.camcoinStaked}
        items={rows.map((r) => ({
          id: r.id,
          slug: r.slug,
          title: r.title,
          priceVnd: r.priceVnd,
          isGiveaway: r.isGiveaway,
          status: r.status,
          hanoiDistrict: r.hanoiDistrict,
          coverImageUrl: r.images[0]?.url ?? null,
          viewsCount: r.viewsCount,
          favoritesCount: r.favoritesCount,
          boostedUntil: r.boostedUntil ? r.boostedUntil.toISOString() : null,
          createdAt: r.createdAt.toISOString(),
        }))}
      />
    </div>
  );
}
