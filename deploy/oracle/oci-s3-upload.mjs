#!/usr/bin/env node
/**
 * CamPass v5.5 — Zero-Dependency Streaming OCI Object Storage S3 SigV4 Uploader
 * - Strictly Fail-Closed: missing OCI S3 env config throws / exits with code 1 (NEVER silent success).
 * - Constant < 16 MB RAM: streams file twice (1: SHA-256 + byte length, 2: HTTP PUT Readable stream).
 * - Pure streaming I/O via fs.createReadStream (never buffers whole archive in memory).
 *
 * Usage:
 *   node /usr/local/bin/oci-s3-upload.mjs <local-file-path> <remote-object-key>
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

function sha256HexString(data) {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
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

/**
 * Computes exact SHA-256 hex digest and byte length by streaming from disk (< 16 MB RAM).
 */
export async function computeFileSha256AndSize(filePath) {
  const hash = crypto.createHash('sha256');
  let contentLength = 0;

  const readStream = fs.createReadStream(filePath);
  for await (const chunk of readStream) {
    hash.update(chunk);
    contentLength += chunk.length;
  }

  return {
    sha256Hex: hash.digest('hex'),
    contentLength,
  };
}

/**
 * Validates required OCI S3 backup environment variables (fail-closed) and uploads
 * the local file via streaming SigV4 HTTP PUT.
 */
export async function uploadFileToOciS3({
  filePath,
  objectKey: rawKey,
  env = process.env,
  fetchImpl = fetch,
  timeoutMs = 300_000,
}) {
  if (!filePath || !rawKey) {
    throw new Error(
      '[oci-s3-upload] Both filePath and objectKey are required.'
    );
  }

  const endpoint = (env.OCI_S3_ENDPOINT || '').trim().replace(/\/+$/, '');
  const region = (env.OCI_S3_REGION || 'ap-singapore-1').trim() || 'ap-singapore-1';
  const bucket = (env.OCI_S3_BACKUP_BUCKET || '').trim();
  const accessKeyId = (env.OCI_S3_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (env.OCI_S3_SECRET_ACCESS_KEY || '').trim();

  const missing = [];
  if (!endpoint) missing.push('OCI_S3_ENDPOINT');
  if (!bucket) missing.push('OCI_S3_BACKUP_BUCKET');
  if (!accessKeyId) missing.push('OCI_S3_ACCESS_KEY_ID');
  if (!secretAccessKey) missing.push('OCI_S3_SECRET_ACCESS_KEY');

  if (missing.length > 0) {
    throw new Error(
      `[oci-s3-upload] Fail-closed abort: missing required OCI S3 backup configuration (${missing.join(', ')}).`
    );
  }

  if (!fs.existsSync(filePath)) {
    throw new Error(`[oci-s3-upload] Backup file does not exist: ${filePath}`);
  }

  // Pass 1: Stream file to compute exact SHA-256 + byte length without loading file into RAM
  const { sha256Hex, contentLength } = await computeFileSha256AndSize(filePath);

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
  const contentType = 'application/octet-stream';

  const signedHeaders =
    'content-length;content-type;host;x-amz-content-sha256;x-amz-date';
  const canonicalHeaders = [
    `content-length:${String(contentLength)}`,
    `content-type:${contentType}`,
    `host:${host}`,
    `x-amz-content-sha256:${sha256Hex}`,
    `x-amz-date:${amzDate}`,
  ].join('\n');

  const canonicalRequest = [
    'PUT',
    encodedPath,
    '',
    `${canonicalHeaders}\n`,
    signedHeaders,
    sha256Hex,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256HexString(canonicalRequest),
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

  // Pass 2: Stream file body directly via HTTP PUT (`duplex: 'half'`)
  const bodyStream = fs.createReadStream(filePath);
  let res;
  try {
    res = await fetchImpl(url, {
      method: 'PUT',
      headers: {
        'content-length': String(contentLength),
        'content-type': contentType,
        'x-amz-content-sha256': sha256Hex,
        'x-amz-date': amzDate,
        Authorization: authorization,
      },
      body: bodyStream,
      duplex: 'half',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } finally {
    if (!bodyStream.destroyed) {
      bodyStream.destroy();
    }
  }

  if (res.status !== 200 && res.status !== 201) {
    const errBody = await res.text().catch(() => '');
    throw new Error(
      `[oci-s3-upload] Upload failed HTTP ${String(res.status)}: ${errBody.slice(0, 400)}`
    );
  }

  return {
    bucket,
    objectKey,
    bytesUploaded: contentLength,
    sha256Hex,
    status: res.status,
  };
}

async function runCli() {
  const [, , filePath, rawKey] = process.argv;
  if (!filePath || !rawKey) {
    console.error(
      'Usage: oci-s3-upload.mjs <local-file-path> <remote-object-key>'
    );
    process.exit(1);
  }

  const result = await uploadFileToOciS3({
    filePath,
    objectKey: rawKey,
    env: process.env,
  });

  console.info(
    `[oci-s3-upload] Uploaded ${String(result.bytesUploaded)} bytes (sha256=${result.sha256Hex.slice(0, 16)}...) to s3://${result.bucket}/${result.objectKey} (HTTP ${String(result.status)})`
  );
}

const isDirectCliExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectCliExecution) {
  runCli().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
