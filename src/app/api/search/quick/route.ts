import { NextRequest, NextResponse } from 'next/server';
import { getCampusClusterBySlug } from '@/lib/constants/clusters';
import { searchListings } from '@/services/search.service';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get('q') ?? '').trim().slice(0, 80);
  const clusterSlug = searchParams.get('cluster');
  const cluster = getCampusClusterBySlug(clusterSlug);

  if (q.length < 2) {
    return NextResponse.json({ items: [] });
  }

  try {
    const res = await searchListings({
      query: q,
      district: cluster.district ?? undefined,
      limit: 5,
    });

    return NextResponse.json({
      items: res.items.map((it) => ({
        id: it.id,
        slug: it.slug,
        title: it.title,
        priceVnd: it.priceVnd,
        isGiveaway: it.isGiveaway,
        landmarkShortName: it.landmarkShortName,
        courseCode: it.academicMeta?.courseCode ?? null,
      })),
    });
  } catch {
    return NextResponse.json({ items: [] });
  }
}
