#!/usr/bin/env node
/**
 * CamPass v5.5 — Unified Authenticated Streaming Backup Format (`CAMPASS_BK_V2`)
 * Zero external binary dependencies; runs identically on Linux Alpine ARM64,
 * GitHub Actions Ubuntu, and Windows with constant < 16 MB RAM usage.
 *
 * Binary Wire Format:
 *   Header (50 bytes):
 *     [0..13]  Magic: "CAMPASS_BK_V2\0" (14 bytes)
 *     [14..17] ChunkSize: uint32BE (default 65536 = 64 KiB)
 *     [18..49] Salt: 32 random bytes (HKDF-SHA256 salt)
 *
 *   Key Derivation:
 *     key = HKDF-SHA256(ikm=passphrase, salt=Salt, info="campass-authenticated-backup-v2", len=32)
 *
 *   Repeating Frames (chunkIndex = 0, 1, 2, ...):
 *     [0]      Flags: uint8 (0x00 = intermediate, 0x01 = final frame)
 *     [1..12]  IV: 12 random bytes (AES-256-GCM nonce)
 *     [13..16] CipherLen: uint32BE (0 <= CipherLen <= ChunkSize)
 *     [17..]   Ciphertext (CipherLen bytes) || GCM AuthTag (16 bytes)
 *     AAD:     Buffer(9 bytes) = chunkIndex (uint64BE) || isFinalChunk (uint8)
 *
 * CLI Usage (key read strictly from env BACKUP_ENCRYPTION_KEY or ENCRYPTION_KEY_V1_HEX):
 *   node scripts/lib/authenticated-backup-stream.mjs encrypt --in <file|-> --out <file>
 *   node scripts/lib/authenticated-backup-stream.mjs decrypt --in <file|-> --out <file|-|/dev/null> [--expect-magic PGDMP]
 */
import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import { Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';

export const BACKUP_FORMAT_MAGIC = Buffer.from('CAMPASS_BK_V2\0', 'utf8');
export const DEFAULT_BACKUP_CHUNK_SIZE = 65_536;
export const MIN_BACKUP_CHUNK_SIZE = 1_024;
export const MAX_BACKUP_CHUNK_SIZE = 4 * 1024 * 1024;

const SALT_LENGTH = 32;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const HEADER_LENGTH = BACKUP_FORMAT_MAGIC.length + 4 + SALT_LENGTH; // 50 bytes
const FRAME_HEADER_LENGTH = 1 + IV_LENGTH + 4; // 17 bytes
const HKDF_INFO = Buffer.from('campass-authenticated-backup-v2', 'utf8');

function resolvePassphraseBuffer(passphrase) {
  const buf = Buffer.isBuffer(passphrase)
    ? passphrase
    : Buffer.from(String(passphrase ?? '').trim(), 'utf8');

  if (buf.length < 8) {
    throw new Error(
      '[CAMPASS_BK_V2] Backup encryption key must be at least 8 bytes (recommended: 64 hex chars).'
    );
  }
  return buf;
}

function deriveStreamKey(passphrase, salt) {
  const ikm = resolvePassphraseBuffer(passphrase);
  return Buffer.from(crypto.hkdfSync('sha256', ikm, salt, HKDF_INFO, 32));
}

function buildFrameAad(chunkIndex, isFinalChunk) {
  const aad = Buffer.allocUnsafe(9);
  aad.writeBigUInt64BE(chunkIndex, 0);
  aad.writeUInt8(isFinalChunk ? 1 : 0, 8);
  return aad;
}

async function writeChunkSafe(outputStream, chunk) {
  if (chunk.length === 0) {
    return;
  }
  if (!outputStream.write(chunk)) {
    await once(outputStream, 'drain');
  }
}

async function endOutputIfManaged(outputStream, endOutput) {
  if (!endOutput || outputStream === process.stdout) {
    return;
  }
  const finished = new Promise((resolve, reject) => {
    outputStream.once('finish', resolve);
    outputStream.once('error', reject);
  });
  outputStream.end();
  await finished;
}

function createDiscardWritable() {
  return new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
}

function encryptSingleFrame(key, plaintextChunk, chunkIndex, isFinalChunk) {
  const iv = crypto.randomBytes(IV_LENGTH);
  const aad = buildFrameAad(chunkIndex, isFinalChunk);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);

  const encryptedPart = cipher.update(plaintextChunk);
  const finalPart = cipher.final();
  const ciphertext =
    finalPart.length > 0
      ? Buffer.concat([encryptedPart, finalPart])
      : encryptedPart;
  const authTag = cipher.getAuthTag();

  const frameHeader = Buffer.allocUnsafe(FRAME_HEADER_LENGTH);
  frameHeader.writeUInt8(isFinalChunk ? 1 : 0, 0);
  iv.copy(frameHeader, 1);
  frameHeader.writeUInt32BE(ciphertext.length, 1 + IV_LENGTH);

  return Buffer.concat([frameHeader, ciphertext, authTag]);
}

/**
 * Streaming AES-256-GCM authenticated encryption (64 KiB framed chunks, constant memory).
 */
export async function encryptBackupStream(
  inputStream,
  outputStream,
  passphrase,
  options = {}
) {
  const chunkSize = options.chunkSize ?? DEFAULT_BACKUP_CHUNK_SIZE;
  const endOutput = options.endOutput ?? true;

  if (
    !Number.isInteger(chunkSize) ||
    chunkSize < MIN_BACKUP_CHUNK_SIZE ||
    chunkSize > MAX_BACKUP_CHUNK_SIZE
  ) {
    throw new Error(
      `[CAMPASS_BK_V2] Invalid chunkSize=${String(chunkSize)} (allowed: ${MIN_BACKUP_CHUNK_SIZE}..${MAX_BACKUP_CHUNK_SIZE}).`
    );
  }

  const salt = crypto.randomBytes(SALT_LENGTH);
  const key = deriveStreamKey(passphrase, salt);

  const header = Buffer.allocUnsafe(HEADER_LENGTH);
  BACKUP_FORMAT_MAGIC.copy(header, 0);
  header.writeUInt32BE(chunkSize, BACKUP_FORMAT_MAGIC.length);
  salt.copy(header, BACKUP_FORMAT_MAGIC.length + 4);

  let bytesIn = 0;
  let bytesOut = 0;
  let chunkIndex = 0n;

  await writeChunkSafe(outputStream, header);
  bytesOut += header.length;

  let buffered = Buffer.alloc(0);

  for await (const rawPiece of inputStream) {
    const piece = Buffer.isBuffer(rawPiece) ? rawPiece : Buffer.from(rawPiece);
    if (piece.length === 0) {
      continue;
    }
    bytesIn += piece.length;
    buffered = buffered.length === 0 ? piece : Buffer.concat([buffered, piece]);

    // Emit intermediate frames ONLY while > chunkSize bytes remain buffered,
    // guaranteeing the trailing remainder is always tagged with isFinalChunk = 1.
    while (buffered.length > chunkSize) {
      const slice = buffered.subarray(0, chunkSize);
      buffered = buffered.subarray(chunkSize);

      const frame = encryptSingleFrame(key, slice, chunkIndex, false);
      await writeChunkSafe(outputStream, frame);
      bytesOut += frame.length;
      chunkIndex += 1n;
    }
  }

  // Emit final authenticated frame (even for 0-byte input so EOF is cryptographically bound).
  const finalFrame = encryptSingleFrame(key, buffered, chunkIndex, true);
  await writeChunkSafe(outputStream, finalFrame);
  bytesOut += finalFrame.length;
  chunkIndex += 1n;

  await endOutputIfManaged(outputStream, endOutput);

  return {
    chunksProcessed: Number(chunkIndex),
    bytesIn,
    bytesOut,
    chunkSize,
  };
}

/**
 * Streaming AES-256-GCM authenticated decryption with strict tamper, reordering,
 * trailing-garbage, and truncation detection.
 */
export async function decryptBackupStream(
  inputStream,
  outputStream,
  passphrase,
  options = {}
) {
  const endOutput = options.endOutput ?? true;
  const expectMagicBuf = options.expectMagic
    ? Buffer.isBuffer(options.expectMagic)
      ? options.expectMagic
      : Buffer.from(String(options.expectMagic), 'utf8')
    : null;

  resolvePassphraseBuffer(passphrase);

  let headerParsed = false;
  let chunkSize = DEFAULT_BACKUP_CHUNK_SIZE;
  let key = null;
  let seenFinal = false;
  let chunkIndex = 0n;
  let bytesIn = 0;
  let bytesOut = 0;
  let magicVerified = expectMagicBuf === null || expectMagicBuf.length === 0;
  let magicProbeBuffer = Buffer.alloc(0);

  let buffered = Buffer.alloc(0);

  for await (const rawPiece of inputStream) {
    const piece = Buffer.isBuffer(rawPiece) ? rawPiece : Buffer.from(rawPiece);
    if (piece.length === 0) {
      continue;
    }
    bytesIn += piece.length;
    buffered = buffered.length === 0 ? piece : Buffer.concat([buffered, piece]);

    if (!headerParsed) {
      if (buffered.length < HEADER_LENGTH) {
        continue;
      }
      const magic = buffered.subarray(0, BACKUP_FORMAT_MAGIC.length);
      if (!magic.equals(BACKUP_FORMAT_MAGIC)) {
        throw new Error(
          '[CAMPASS_BK_V2] Invalid backup stream header magic (expected CAMPASS_BK_V2).'
        );
      }

      chunkSize = buffered.readUInt32BE(BACKUP_FORMAT_MAGIC.length);
      if (
        chunkSize < MIN_BACKUP_CHUNK_SIZE ||
        chunkSize > MAX_BACKUP_CHUNK_SIZE
      ) {
        throw new Error(
          `[CAMPASS_BK_V2] Corrupt header chunkSize=${String(chunkSize)}.`
        );
      }

      const salt = buffered.subarray(
        BACKUP_FORMAT_MAGIC.length + 4,
        HEADER_LENGTH
      );
      key = deriveStreamKey(passphrase, salt);
      buffered = buffered.subarray(HEADER_LENGTH);
      headerParsed = true;
    }

    while (buffered.length > 0) {
      if (seenFinal) {
        throw new Error(
          '[CAMPASS_BK_V2] Corrupted backup stream: unexpected trailing bytes after final frame.'
        );
      }

      if (buffered.length < FRAME_HEADER_LENGTH) {
        break;
      }

      const flags = buffered.readUInt8(0);
      if (flags !== 0 && flags !== 1) {
        throw new Error(
          `[CAMPASS_BK_V2] Invalid frame flags byte: 0x${flags.toString(16)}.`
        );
      }
      const isFinalChunk = flags === 1;
      const iv = buffered.subarray(1, 1 + IV_LENGTH);
      const cipherLen = buffered.readUInt32BE(1 + IV_LENGTH);

      if (cipherLen > chunkSize) {
        throw new Error(
          `[CAMPASS_BK_V2] Frame cipherLen=${String(cipherLen)} exceeds header chunkSize=${String(chunkSize)}.`
        );
      }

      const totalFrameLen = FRAME_HEADER_LENGTH + cipherLen + TAG_LENGTH;
      if (buffered.length < totalFrameLen) {
        break;
      }

      const ciphertext = buffered.subarray(
        FRAME_HEADER_LENGTH,
        FRAME_HEADER_LENGTH + cipherLen
      );
      const authTag = buffered.subarray(
        FRAME_HEADER_LENGTH + cipherLen,
        totalFrameLen
      );

      const aad = buildFrameAad(chunkIndex, isFinalChunk);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(aad);
      decipher.setAuthTag(authTag);

      let plaintext;
      try {
        const part = decipher.update(ciphertext);
        const tail = decipher.final();
        plaintext = tail.length > 0 ? Buffer.concat([part, tail]) : part;
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        throw new Error(
          `[CAMPASS_BK_V2] GCM authentication failed at chunk #${chunkIndex.toString()} (tampered data, reordered chunk, or wrong key): ${detail}`
        );
      }

      if (!magicVerified && expectMagicBuf) {
        magicProbeBuffer = Buffer.concat([magicProbeBuffer, plaintext]);
        if (magicProbeBuffer.length >= expectMagicBuf.length) {
          if (
            !magicProbeBuffer
              .subarray(0, expectMagicBuf.length)
              .equals(expectMagicBuf)
          ) {
            throw new Error(
              `[CAMPASS_BK_V2] Decrypted stream magic mismatch (expected "${expectMagicBuf.toString('utf8')}").`
            );
          }
          magicVerified = true;
          magicProbeBuffer = Buffer.alloc(0);
        }
      }

      await writeChunkSafe(outputStream, plaintext);
      bytesOut += plaintext.length;
      chunkIndex += 1n;
      seenFinal = isFinalChunk;
      buffered = buffered.subarray(totalFrameLen);
    }
  }

  if (!headerParsed) {
    throw new Error(
      '[CAMPASS_BK_V2] Truncated backup stream: incomplete file header.'
    );
  }
  if (buffered.length > 0) {
    throw new Error(
      `[CAMPASS_BK_V2] Truncated backup stream: ${String(buffered.length)} trailing incomplete frame bytes.`
    );
  }
  if (!seenFinal) {
    throw new Error(
      '[CAMPASS_BK_V2] Truncated backup stream: missing authenticated final frame marker (isFinalChunk=1).'
    );
  }
  if (!magicVerified && expectMagicBuf) {
    throw new Error(
      `[CAMPASS_BK_V2] Decrypted backup payload is shorter than expected magic "${expectMagicBuf.toString('utf8')}".`
    );
  }

  await endOutputIfManaged(outputStream, endOutput);

  return {
    chunksProcessed: Number(chunkIndex),
    bytesIn,
    bytesOut,
    chunkSize,
  };
}

export async function encryptBackupFile({
  inputPath,
  outputPath,
  passphrase,
  chunkSize,
}) {
  const inputStream =
    inputPath === '-' ? process.stdin : fs.createReadStream(inputPath);
  const outputStream =
    outputPath === '-' ? process.stdout : fs.createWriteStream(outputPath);

  try {
    return await encryptBackupStream(inputStream, outputStream, passphrase, {
      chunkSize,
    });
  } catch (err) {
    if (outputPath !== '-' && fs.existsSync(outputPath)) {
      fs.rmSync(outputPath, { force: true });
    }
    throw err;
  }
}

export async function decryptBackupFile({
  inputPath,
  outputPath,
  passphrase,
  expectMagic,
}) {
  const inputStream =
    inputPath === '-' ? process.stdin : fs.createReadStream(inputPath);
  const isDiscard =
    outputPath === '/dev/null' || outputPath.toUpperCase() === 'NUL';
  const outputStream = isDiscard
    ? createDiscardWritable()
    : outputPath === '-'
      ? process.stdout
      : fs.createWriteStream(outputPath);

  try {
    return await decryptBackupStream(inputStream, outputStream, passphrase, {
      expectMagic,
    });
  } catch (err) {
    if (!isDiscard && outputPath !== '-' && fs.existsSync(outputPath)) {
      fs.rmSync(outputPath, { force: true });
    }
    throw err;
  }
}

function parseCliArgs(argv) {
  const mode = argv[0];
  let inputPath = '';
  let outputPath = '';
  let expectMagic = '';

  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--key' || arg === '--passphrase') {
      throw new Error(
        '[CAMPASS_BK_V2] Passing encryption keys via CLI arguments is forbidden (leaks in ps aux). Use BACKUP_ENCRYPTION_KEY env var.'
      );
    }
    if (arg === '--in') {
      inputPath = argv[i + 1] ?? '';
      i += 1;
    } else if (arg === '--out') {
      outputPath = argv[i + 1] ?? '';
      i += 1;
    } else if (arg === '--expect-magic') {
      expectMagic = argv[i + 1] ?? '';
      i += 1;
    } else {
      throw new Error(`[CAMPASS_BK_V2] Unknown CLI argument: ${String(arg)}`);
    }
  }

  return { mode, inputPath, outputPath, expectMagic };
}

async function runCli() {
  const { mode, inputPath, outputPath, expectMagic } = parseCliArgs(
    process.argv.slice(2)
  );
  if ((mode !== 'encrypt' && mode !== 'decrypt') || !inputPath || !outputPath) {
    console.error(
      'Usage:\n' +
        '  BACKUP_ENCRYPTION_KEY=... node authenticated-backup-stream.mjs encrypt --in <file|-> --out <file>\n' +
        '  BACKUP_ENCRYPTION_KEY=... node authenticated-backup-stream.mjs decrypt --in <file|-> --out <file|-|/dev/null> [--expect-magic PGDMP]'
    );
    process.exit(1);
  }

  const key = (
    process.env.BACKUP_ENCRYPTION_KEY ||
    process.env.ENCRYPTION_KEY_V1_HEX ||
    ''
  ).trim();
  if (!key) {
    console.error(
      '[CAMPASS_BK_V2] Missing BACKUP_ENCRYPTION_KEY (or ENCRYPTION_KEY_V1_HEX) in environment.'
    );
    process.exit(1);
  }

  if (mode === 'encrypt') {
    const stats = await encryptBackupFile({
      inputPath,
      outputPath,
      passphrase: key,
    });
    console.error(
      `[CAMPASS_BK_V2] Encrypted ${stats.bytesIn} -> ${stats.bytesOut} bytes (${stats.chunksProcessed} authenticated chunks).`
    );
  } else {
    const stats = await decryptBackupFile({
      inputPath,
      outputPath,
      passphrase: key,
      expectMagic: expectMagic || undefined,
    });
    console.error(
      `[CAMPASS_BK_V2] Verified & decrypted ${stats.bytesIn} -> ${stats.bytesOut} bytes (${stats.chunksProcessed} authenticated chunks).`
    );
  }
}

const isDirectCliExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectCliExecution) {
  runCli().catch((err) => {
    console.error(
      '[CAMPASS_BK_V2 Error]',
      err instanceof Error ? err.message : String(err)
    );
    process.exit(1);
  });
}
