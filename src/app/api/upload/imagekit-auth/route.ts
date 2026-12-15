import { NextResponse } from 'next/server';

function buildDisabledResponse(): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      code: 'DIRECT_UPLOAD_DISABLED',
      message:
        'Cổng ký tải ảnh trực tiếp từ trình duyệt đã bị khóa theo kiến trúc Media Zero-Trust. Vui lòng gửi tệp WebP qua POST /api/media/upload.',
    },
    { status: 410 }
  );
}

export async function POST(): Promise<NextResponse> {
  return buildDisabledResponse();
}

export async function GET(): Promise<NextResponse> {
  return buildDisabledResponse();
}
