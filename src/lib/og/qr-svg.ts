import QRCode from 'qrcode';

export interface QrSvgVectorData {
  moduleCount: number;
  viewBoxSize: number;
  margin: number;
  pathData: string;
  svgString: string;
}

/**
 * Sinh ma trận QR thật 100% cục bộ bằng gói `qrcode` (errorCorrectionLevel: 'M')
 * dưới dạng SVG `<path>` nén ngang (run-length) để Satori render sắc nét không cần gọi API ngoài.
 */
export function generateQrSvgVectorData(
  targetUrl: string,
  margin = 2
): QrSvgVectorData {
  const trimmed = targetUrl.trim();
  if (!trimmed) {
    throw new Error('QR target URL must not be empty');
  }

  const safeMargin = Math.max(0, Math.min(8, Math.trunc(margin)));
  const qr = QRCode.create(trimmed, { errorCorrectionLevel: 'M' });
  const moduleCount = qr.modules.size;
  const data = qr.modules.data;
  const viewBoxSize = moduleCount + safeMargin * 2;

  const segments: string[] = [];
  for (let row = 0; row < moduleCount; row += 1) {
    let col = 0;
    while (col < moduleCount) {
      if (data[row * moduleCount + col] !== 1) {
        col += 1;
        continue;
      }
      let runLen = 1;
      while (
        col + runLen < moduleCount &&
        data[row * moduleCount + col + runLen] === 1
      ) {
        runLen += 1;
      }
      segments.push(
        `M${col + safeMargin} ${row + safeMargin}h${runLen}v1h-${runLen}z`
      );
      col += runLen;
    }
  }

  const pathData = segments.join('');
  const svgString = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewBoxSize} ${viewBoxSize}" shape-rendering="crispEdges"><rect width="${viewBoxSize}" height="${viewBoxSize}" fill="#FFFFFF"/><path d="${pathData}" fill="#111827"/></svg>`;

  return {
    moduleCount,
    viewBoxSize,
    margin: safeMargin,
    pathData,
    svgString,
  };
}

export function generateQrCodeSvg(targetUrl: string, margin = 2): string {
  return generateQrSvgVectorData(targetUrl, margin).svgString;
}
