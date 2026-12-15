import crypto from 'node:crypto';

export interface OciS3Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface SignOciS3RequestInput {
  method: 'PUT' | 'DELETE' | 'GET' | 'HEAD';
  config: OciS3Config;
  objectKey: string;
  payload: Uint8Array;
  contentType?: string;
  cacheControl?: string;
  now?: Date;
}

export interface SignedOciS3Request {
  url: string;
  headers: Record<string, string>;
}

function sha256Hex(data: string | Uint8Array): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function encodeRfc3986Segment(segment: string): string {
  return encodeURIComponent(segment).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

export function normalizeS3ObjectKey(rawKey: string): string {
  return rawKey
    .trim()
    .replace(/^\/+/, '')
    .split('/')
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .join('/');
}

function encodeCanonicalPath(bucket: string, objectKey: string): string {
  const cleanBucket = encodeRfc3986Segment(bucket.trim());
  const cleanSegments = normalizeS3ObjectKey(objectKey)
    .split('/')
    .map(encodeRfc3986Segment);
  return `/${cleanBucket}/${cleanSegments.join('/')}`;
}

function formatAmzDates(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

/**
 * Ký HTTP request theo chuẩn AWS Signature Version 4 (tương thích 100% với
 * Oracle Cloud Infrastructure Object Storage S3 Compatibility API) bằng `node:crypto` thuần.
 */
export function signOciS3Request(
  input: SignOciS3RequestInput
): SignedOciS3Request {
  const parsedEndpoint = new URL(input.config.endpoint.trim());
  const host = parsedEndpoint.host;
  const canonicalUri = encodeCanonicalPath(input.config.bucket, input.objectKey);
  const payloadHash = sha256Hex(input.payload);
  const { amzDate, dateStamp } = formatAmzDates(input.now ?? new Date());

  const headerMap: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };

  if (input.contentType) {
    headerMap['content-type'] = input.contentType;
  }
  if (input.cacheControl) {
    headerMap['cache-control'] = input.cacheControl;
  }

  const sortedHeaderKeys = Object.keys(headerMap).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((key) => `${key}:${headerMap[key]!.trim()}\n`)
    .join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const canonicalRequest = [
    input.method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const region = input.config.region.trim() || 'ap-singapore-1';
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${input.config.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = hmacSha256(kSigning, stringToSign).toString('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${input.config.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const outboundHeaders: Record<string, string> = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: authorization,
  };
  if (input.contentType) {
    outboundHeaders['Content-Type'] = input.contentType;
  }
  if (input.cacheControl) {
    outboundHeaders['Cache-Control'] = input.cacheControl;
  }

  const baseOrigin = `${parsedEndpoint.protocol}//${host}`;
  return {
    url: `${baseOrigin}${canonicalUri}`,
    headers: outboundHeaders,
  };
}

export function buildOciPublicMediaUrl(
  cdnBaseUrl: string,
  objectKey: string
): string {
  const cleanBase = cdnBaseUrl.trim().replace(/\/+$/, '');
  const cleanKey = normalizeS3ObjectKey(objectKey);
  return `${cleanBase}/${cleanKey}`;
}

export async function putObjectToOciS3(params: {
  config: OciS3Config;
  objectKey: string;
  body: Uint8Array;
  contentType: string;
  cacheControl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<{ etag: string | null; status: number }> {
  const signed = signOciS3Request({
    method: 'PUT',
    config: params.config,
    objectKey: params.objectKey,
    payload: params.body,
    contentType: params.contentType,
    cacheControl: params.cacheControl,
  });

  const fetchFn = params.fetchImpl ?? fetch;
  const response = await fetchFn(signed.url, {
    method: 'PUT',
    headers: signed.headers,
    body: Buffer.from(params.body),
    signal: AbortSignal.timeout(params.timeoutMs ?? 12_000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      `[OCI Object Storage PUT Failed] HTTP ${response.status}: ${errText.slice(0, 300)}`
    );
  }

  return {
    etag: response.headers.get('etag'),
    status: response.status,
  };
}

export async function deleteObjectFromOciS3(params: {
  config: OciS3Config;
  objectKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<{ deleted: boolean; status: number }> {
  const signed = signOciS3Request({
    method: 'DELETE',
    config: params.config,
    objectKey: params.objectKey,
    payload: new Uint8Array(0),
  });

  const fetchFn = params.fetchImpl ?? fetch;
  const response = await fetchFn(signed.url, {
    method: 'DELETE',
    headers: signed.headers,
    signal: AbortSignal.timeout(params.timeoutMs ?? 8_000),
  });

  if (response.status === 204 || response.status === 200 || response.status === 404) {
    return { deleted: true, status: response.status };
  }

  const errText = await response.text().catch(() => '');
  throw new Error(
    `[OCI Object Storage DELETE Failed] HTTP ${response.status}: ${errText.slice(0, 300)}`
  );
}
