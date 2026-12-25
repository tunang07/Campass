import crypto from 'node:crypto';
import { getEnv } from '@/lib/env';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTE_LENGTH = 12;
const AUTH_TAG_BYTE_LENGTH = 16;

export type KeyVersion = 'v1' | 'v2';

interface KeyRing {
  v1: Buffer;
  v2?: Buffer;
}

function resolveKeyRing(overrideKeys?: { v1Hex: string; v2Hex?: string }): KeyRing {
  const v1Hex = overrideKeys?.v1Hex ?? getEnv().ENCRYPTION_KEY_V1_HEX;
  const v2Hex = overrideKeys?.v2Hex ?? getEnv().ENCRYPTION_KEY_V2_HEX;

  if (!/^[0-9a-fA-F]{64}$/.test(v1Hex)) {
    throw new Error('Invalid ENCRYPTION_KEY_V1_HEX: expected 64 hex characters (32 bytes)');
  }

  const ring: KeyRing = {
    v1: Buffer.from(v1Hex, 'hex'),
  };

  if (v2Hex && v2Hex.length > 0) {
    if (!/^[0-9a-fA-F]{64}$/.test(v2Hex)) {
      throw new Error('Invalid ENCRYPTION_KEY_V2_HEX: expected 64 hex characters (32 bytes)');
    }
    ring.v2 = Buffer.from(v2Hex, 'hex');
  }

  return ring;
}

function resolveHmacKeyBuffer(secretHexOverride?: string): Buffer {
  if (secretHexOverride !== undefined) {
    if (!/^[0-9a-fA-F]{64}$/.test(secretHexOverride)) {
      throw new Error('Invalid HMAC_SECRET_HEX: expected 64 hex characters (32 bytes)');
    }
    return Buffer.from(secretHexOverride, 'hex');
  }

  const env = getEnv();
  if (env.HMAC_SECRET_HEX && env.HMAC_SECRET_HEX.length > 0) {
    if (!/^[0-9a-fA-F]{64}$/.test(env.HMAC_SECRET_HEX)) {
      throw new Error('Invalid HMAC_SECRET_HEX: expected 64 hex characters (32 bytes)');
    }
    return Buffer.from(env.HMAC_SECRET_HEX, 'hex');
  }

  // Domain-separated HKDF-SHA256 fallback when only ENCRYPTION_KEY_V1_HEX is provisioned
  const derived = crypto.hkdfSync(
    'sha256',
    Buffer.from(env.ENCRYPTION_KEY_V1_HEX, 'hex'),
    Buffer.from('campass-v41-hkdf-salt', 'utf8'),
    Buffer.from('campass-hmac-sha256-v1', 'utf8'),
    32
  );
  return Buffer.from(derived);
}

export function buildUserPhoneAad(userId: string): string {
  return `campass:users:${userId}:phone`;
}

export function buildUserBankAccountAad(userId: string): string {
  return `campass:users:${userId}:bank_account`;
}

export function buildAppointmentHandoverPinAad(appointmentId: string): string {
  return `campass:appointments:${appointmentId}:handover_pin`;
}

/**
 * MED-03: Kiểm soát tường minh việc cho phép giải mã fallback bản mã PII v1 không gắn AAD.
 * Mặc định `false` trên Production trừ khi cấu hình tường minh `ALLOW_LEGACY_UNBOUND_PII_V1=true`.
 */
export function isLegacyUnboundPiiV1Allowed(): boolean {
  return getEnv().ALLOW_LEGACY_UNBOUND_PII_V1 === true;
}

/**
 * Giải mã SĐT người dùng gắn cứng ngữ cảnh AAD `campass:users:<userId>:phone`.
 */
export function decryptUserPhone(
  userId: string,
  payload: string,
  options?: Omit<DecryptSensitiveOptions, 'aad'>
): string {
  return decryptSensitiveText(payload, {
    ...options,
    aad: buildUserPhoneAad(userId),
    allowLegacyUnboundV1:
      options?.allowLegacyUnboundV1 ?? isLegacyUnboundPiiV1Allowed(),
  });
}

/**
 * Giải mã STK ngân hàng gắn cứng ngữ cảnh AAD `campass:users:<userId>:bank_account`.
 */
export function decryptUserBankAccount(
  userId: string,
  payload: string,
  options?: Omit<DecryptSensitiveOptions, 'aad'>
): string {
  return decryptSensitiveText(payload, {
    ...options,
    aad: buildUserBankAccountAad(userId),
    allowLegacyUnboundV1:
      options?.allowLegacyUnboundV1 ?? isLegacyUnboundPiiV1Allowed(),
  });
}

/**
 * Giải mã Mã PIN bàn giao 6 số gắn cứng ngữ cảnh AAD `campass:appointments:<appointmentId>:handover_pin`.
 */
export function decryptAppointmentPin(
  appointmentId: string,
  payload: string,
  options?: Omit<DecryptSensitiveOptions, 'aad'>
): string {
  return decryptSensitiveText(payload, {
    ...options,
    aad: buildAppointmentHandoverPinAad(appointmentId),
    allowLegacyUnboundV1:
      options?.allowLegacyUnboundV1 ?? isLegacyUnboundPiiV1Allowed(),
  });
}

export interface EncryptSensitiveOptions {
  preferredVersion?: KeyVersion;
  keys?: { v1Hex: string; v2Hex?: string };
  aad?: string;
}

export interface DecryptSensitiveOptions {
  keys?: { v1Hex: string; v2Hex?: string };
  aad?: string;
  allowLegacyUnboundV1?: boolean;
}

export interface RotateEncryptedPayloadOptions {
  keys?: { v1Hex: string; v2Hex?: string };
  aad?: string;
  allowLegacyUnboundV1?: boolean;
}

/**
 * Mã hóa dữ liệu nhạy cảm (SĐT, STK ngân hàng, Mã PIN bàn giao 6 số) bằng AES-256-GCM có hỗ trợ AAD.
 * Định dạng chuẩn: <v1|v2>:<iv_hex_24>:<tag_hex_32>:<cipher_hex>
 * Tự động ưu tiên khóa v2 khi ENCRYPTION_KEY_V2_HEX được cấu hình.
 */
export function encryptSensitiveText(
  plaintext: string,
  options?: EncryptSensitiveOptions
): string {
  if (!plaintext || plaintext.trim().length === 0) {
    throw new Error('Cannot encrypt empty plaintext');
  }

  const ring = resolveKeyRing(options?.keys);
  const activeVersion: KeyVersion =
    options?.preferredVersion ?? (ring.v2 ? 'v2' : 'v1');
  const key = activeVersion === 'v2' ? ring.v2 : ring.v1;

  if (!key) {
    throw new Error(`Encryption key for version ${activeVersion} is not configured`);
  }

  const iv = crypto.randomBytes(IV_BYTE_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_BYTE_LENGTH,
  });

  if (options?.aad && options.aad.length > 0) {
    cipher.setAAD(Buffer.from(options.aad, 'utf8'));
  }

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${activeVersion}:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Giải mã chuỗi định dạng <v1|v2>:<iv_hex>:<tag_hex>:<cipher_hex>.
 * Hỗ trợ xác thực ngữ cảnh AAD chống tráo cột bản mã và đọc tương thích ngược bản mã legacy v1 không AAD.
 */
export function decryptSensitiveText(
  payload: string,
  options?: DecryptSensitiveOptions
): string {
  const parts = payload.split(':');
  if (parts.length !== 4) {
    throw new Error('Malformed encrypted payload: expected <version>:<iv>:<tag>:<cipher>');
  }

  const [version, ivHex, tagHex, cipherHex] = parts;
  if ((version !== 'v1' && version !== 'v2') || !ivHex || !tagHex || !cipherHex) {
    throw new Error('Unsupported or incomplete encryption payload version');
  }

  if (
    !/^[0-9a-fA-F]+$/.test(ivHex) ||
    !/^[0-9a-fA-F]+$/.test(tagHex) ||
    !/^[0-9a-fA-F]+$/.test(cipherHex)
  ) {
    throw new Error('Malformed hex encoding in encrypted payload');
  }

  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(tagHex, 'hex');
  const ciphertext = Buffer.from(cipherHex, 'hex');

  if (iv.length !== IV_BYTE_LENGTH) {
    throw new Error(`Invalid IV length: expected ${IV_BYTE_LENGTH} bytes`);
  }
  if (authTag.length !== AUTH_TAG_BYTE_LENGTH) {
    throw new Error(`Invalid AuthTag length: expected ${AUTH_TAG_BYTE_LENGTH} bytes`);
  }

  const ring = resolveKeyRing(options?.keys);
  const key = version === 'v2' ? ring.v2 : ring.v1;
  if (!key) {
    throw new Error(`Decryption key for version ${version} is unavailable`);
  }

  const attemptDecrypt = (aadToUse: string | undefined): string => {
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
      authTagLength: AUTH_TAG_BYTE_LENGTH,
    });
    if (aadToUse && aadToUse.length > 0) {
      decipher.setAAD(Buffer.from(aadToUse, 'utf8'));
    }
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  };

  if (options?.aad && options.aad.length > 0) {
    try {
      return attemptDecrypt(options.aad);
    } catch (primaryErr) {
      if (version === 'v1' && options.allowLegacyUnboundV1 === true) {
        return attemptDecrypt(undefined);
      }
      throw primaryErr;
    }
  }

  return attemptDecrypt(undefined);
}

/**
 * Xoay khóa dữ liệu đang ở v1 sang v2 (kèm gắn cứng AAD nếu được cung cấp) khi ENCRYPTION_KEY_V2_HEX đã cấu hình.
 */
export function rotateEncryptedPayload(
  payload: string,
  optionsOrKeys?:
    | RotateEncryptedPayloadOptions
    | { v1Hex: string; v2Hex?: string }
): string {
  const isLegacyDirectKeys =
    optionsOrKeys !== undefined && 'v1Hex' in optionsOrKeys;
  const keys = isLegacyDirectKeys ? optionsOrKeys : optionsOrKeys?.keys;
  const aad = isLegacyDirectKeys ? undefined : optionsOrKeys?.aad;
  const allowLegacyUnboundV1 = isLegacyDirectKeys
    ? false
    : (optionsOrKeys?.allowLegacyUnboundV1 ?? Boolean(aad));

  const ring = resolveKeyRing(keys);
  if (!ring.v2) {
    throw new Error('ENCRYPTION_KEY_V2_HEX is required to rotate payload to v2');
  }
  if (payload.startsWith('v2:')) {
    if (aad && aad.length > 0) {
      decryptSensitiveText(payload, { keys, aad });
    }
    return payload;
  }
  const plaintext = decryptSensitiveText(payload, {
    keys,
    aad,
    allowLegacyUnboundV1,
  });
  return encryptSensitiveText(plaintext, {
    preferredVersion: 'v2',
    keys,
    aad,
  });
}

/**
 * So sánh 2 chuỗi theo thời gian hằng (constant-time) bằng SHA-256 + crypto.timingSafeEqual
 * để không làm rò rỉ độ dài chuỗi hoặc vị trí ký tự sai.
 */
export function timingSafeEqualStrings(candidate: string, expected: string): boolean {
  const candidateDigest = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  const sameLength = Buffer.byteLength(candidate, 'utf8') === Buffer.byteLength(expected, 'utf8');
  return crypto.timingSafeEqual(candidateDigest, expectedDigest) && sameLength;
}

/**
 * Giải mã `handover_pin_encrypted` (AES-256-GCM + AAD) và đối chiếu bằng `crypto.timingSafeEqual`.
 */
export function verifyEncryptedPin(
  candidatePin: string,
  encryptedPin: string,
  options?: DecryptSensitiveOptions
): boolean {
  if (!/^\d{6}$/.test(candidatePin.trim())) {
    return false;
  }
  try {
    const decryptedPin = decryptSensitiveText(encryptedPin, options);
    return timingSafeEqualStrings(candidatePin.trim(), decryptedPin);
  } catch {
    return false;
  }
}

/**
 * Ký băm HMAC-SHA256 một chiều (dùng cho OTP .edu.vn, mã PIN đối chiếu, chống dò ngược).
 */
export function hmacSha256Hex(
  value: string,
  context = 'default',
  secretHexOverride?: string
): string {
  const secret = resolveHmacKeyBuffer(secretHexOverride);
  return crypto
    .createHmac('sha256', secret)
    .update(`${context}:${value}`, 'utf8')
    .digest('hex');
}

/**
 * So sánh HMAC-SHA256 an toàn chống tấn công định thời gian (Timing Attack).
 */
export function verifyHmacSha256(
  value: string,
  expectedHex: string,
  context = 'default',
  secretHexOverride?: string
): boolean {
  if (!/^[0-9a-fA-F]{64}$/.test(expectedHex)) {
    return false;
  }
  const computedHex = hmacSha256Hex(value, context, secretHexOverride);
  const a = Buffer.from(computedHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

/**
 * Chuẩn hóa số điện thoại di động Việt Nam (03x, 05x, 07x, 08x, 09x).
 */
export function normalizeVietnamPhone(rawPhone: string): string {
  const compact = rawPhone.replace(/[\s.\-()]/g, '');
  const normalized = compact.startsWith('+84')
    ? `0${compact.slice(3)}`
    : compact.startsWith('84') && compact.length === 11
      ? `0${compact.slice(2)}`
      : compact;

  if (!/^0[35789]\d{8}$/.test(normalized)) {
    throw new Error('Số điện thoại di động Việt Nam không hợp lệ (gồm 10 chữ số chuẩn)');
  }
  return normalized;
}

export function maskVietnamPhone(phone: string): string {
  if (phone.length < 7) {
    return '***';
  }
  return `${phone.slice(0, 3)}***${phone.slice(-4)}`;
}
