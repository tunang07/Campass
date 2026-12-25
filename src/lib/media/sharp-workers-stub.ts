/**
 * Cloudflare Workers (`workerd`) stub for the native C++ `sharp` addon.
 * - `webp-thumbnail.ts` catches this error and falls back cleanly to the single sanitized WebP.
 * - `/api/listings/analyze-photo` continues stripping WebP EXIF via pure-JS `sanitizeWebpRiffBuffer`
 *   and fails closed (422 EXIF_STRIP_FAILED) for JPEG/PNG when native `sharp` is unavailable.
 * Node.js runtimes (`next build`, `next dev`, `vitest`) continue using the real `sharp` package.
 */
function sharpWorkersStub(): never {
  throw new Error('SHARP_UNAVAILABLE_IN_WORKERS_RUNTIME');
}

export default sharpWorkersStub;
