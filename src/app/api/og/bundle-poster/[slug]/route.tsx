import type { NextRequest } from 'next/server';
import { renderBundlePoster4x5Response } from '@/lib/og/render-bundle-poster-4x5';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
): Promise<Response> {
  const { slug } = await context.params;
  const download = request.nextUrl.searchParams.get('download') === '1';

  return renderBundlePoster4x5Response({
    slug,
    download,
  });
}
