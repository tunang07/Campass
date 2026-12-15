#!/usr/bin/env node
/**
 * CamPass v5.1 — Zero-Dependency OCI Object Storage S3 SigV4 File Uploader
 * Used by `campass-cron-worker` to push AES-256 encrypted pg_dump archives
 * into the private `OCI_S3_BACKUP_BUCKET` (20 GB Always Free).
 *
 * Usage:
 *   node /usr/local/bin/oci-s3-upload.mjs <local-file-path> <remote-object-key>
 */
import crypto from 'node:crypto';
import fs from 'node:fs';

const [, , filePath, rawKey] = process.argv;
if (!filePath || !rawKey) {
  console.error('Usage: oci-s3-upload.mjs <local-file-path> <remote-object-key>');
  process.exit(1);
}

const endpoint = (process.env.OCI_S3_ENDPOINT || '').trim().replace(/\/+$/, '');
const region = (process.env.OCI_S3_REGION || 'ap-singapore-1').trim();
const bucket = (process.env.OCI_S3_BACKUP_BUCKET || '').trim();
const accessKeyId = (process.env.OCI_S3_ACCESS_KEY_ID || '').trim();
const secretAccessKey = (process.env.OCI_S3_SECRET_ACCESS_KEY || '').trim();

if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
  console.warn(
    '[oci-s3-upload] OCI_S3_ENDPOINT / OCI_S3_BACKUP_BUCKET / credentials not set; skipping remote upload.'
  );
  process.exit(0);
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function encodeRfc3986(seg) {
  return encodeURIComponent(seg).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

const payload = fs.readFileSync(filePath);
const objectKey = rawKey.replace(/^\/+/, '');
const parsedEndpoint = new URL(endpoint);
const host = parsedEndpoint.host;
const encodedPath = `/${encodeRfc3986(bucket)}/${objectKey
  .split('/')
  .map(encodeRfc3986)
  .join('/')}`;
const url = `${parsedEndpoint.protocol}//${host}${encodedPath}`;

const now = new Date();
const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
const dateStamp = amzDate.slice(0, 8);
const payloadHash = sha256Hex(payload);
const contentType = 'application/octet-stream';

const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';
const canonicalHeaders = [
  `content-type:${contentType}`,
  `host:${host}`,
  `x-amz-content-sha256:${payloadHash}`,
  `x-amz-date:${amzDate}`,
].join('\n');

const canonicalRequest = [
  'PUT',
  encodedPath,
  '',
  `${canonicalHeaders}\n`,
  signedHeaders,
  payloadHash,
].join('\n');

const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
const stringToSign = [
  'AWS4-HMAC-SHA256',
  amzDate,
  credentialScope,
  sha256Hex(canonicalRequest),
].join('\n');

const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
const kRegion = hmacSha256(kDate, region);
const kService = hmacSha256(kRegion, 's3');
const kSigning = hmacSha256(kService, 'aws4_request');
const signature = crypto
  .createHmac('sha256', kSigning)
  .update(stringToSign, 'utf8')
  .digest('hex');

const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

const res = await fetch(url, {
  method: 'PUT',
  headers: {
    'content-type': contentType,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: authorization,
  },
  body: payload,
  signal: AbortSignal.timeout(60_000),
});

if (!res.ok) {
  const errBody = await res.text().catch(() => '');
  console.error(`[oci-s3-upload] Upload failed HTTP ${res.status}: ${errBody.slice(0, 400)}`);
  process.exit(1);
}

console.info(
  `[oci-s3-upload] Uploaded ${payload.byteLength} bytes to s3://${bucket}/${objectKey}`
);
