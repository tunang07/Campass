import type { NextRequest } from 'next/server';
import {
  renderBundlePosterResponse,
  type BundlePosterFormat,
} from '@/lib/og/render-bundle-poster';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
): Promise<Response> {
  const { slug } = await context.params;
  const rawFormat = request.nextUrl.searchParams.get('format');
  const format: BundlePosterFormat =
    rawFormat === 'story' ? 'story' : 'square';
  const download = request.nextUrl.searchParams.get('download') === '1';

  return renderBundlePosterResponse({
    slug,
    format,
    download,
  });
}
