import { afterEach, describe, expect, it } from 'vitest';
import {
  buildAppointmentHandoverPinAad,
  buildUserBankAccountAad,
  buildUserPhoneAad,
  decryptAppointmentPin,
  decryptSensitiveText,
  decryptUserBankAccount,
  decryptUserPhone,
  encryptSensitiveText,
  hmacSha256Hex,
  maskVietnamPhone,
  normalizeVietnamPhone,
  rotateEncryptedPayload,
  timingSafeEqualStrings,
  verifyEncryptedPin,
  verifyHmacSha256,
} from '@/lib/crypto';
import { toRateLimitIpBucket } from '@/lib/client-ip';
import { resetEnvCacheForTesting } from '@/lib/env';

const KEY_V1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const KEY_V2 = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';
const HMAC_KEY = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

describe('src/lib/crypto.ts — AES-256-GCM v1/v2, HMAC-SHA256 & timingSafeEqual', () => {
  afterEach(() => {
    resetEnvCacheForTesting();
  });

  it('encrypts phone number with v1:<iv_24hex>:<tag_32hex>:<cipher_hex> format and decrypts accurately', () => {
    const rawPhone = '0987654321';
    const encrypted = encryptSensitiveText(rawPhone, {
      preferredVersion: 'v1',
      keys: { v1Hex: KEY_V1 },
    });

    expect(encrypted.startsWith('v1:')).toBe(true);
    const segments = encrypted.split(':');
    expect(segments).toHaveLength(4);
    expect(segments[1]).toHaveLength(24); // 12-byte random IV
    expect(segments[2]).toHaveLength(32); // 16-byte GCM AuthTag

    const decrypted = decryptSensitiveText(encrypted, {
      keys: { v1Hex: KEY_V1 },
    });
    expect(decrypted).toBe(rawPhone);
  });

  it('produces unique random IVs for identical plaintexts', () => {
    const a = encryptSensitiveText('0912345678', { keys: { v1Hex: KEY_V1 } });
    const b = encryptSensitiveText('0912345678', { keys: { v1Hex: KEY_V1 } });
    expect(a).not.toBe(b);
  });

  it('supports key rotation from v1 to v2 without breaking existing v1 payloads', () => {
    const v1Cipher = encryptSensitiveText('0901234567', {
      preferredVersion: 'v1',
      keys: { v1Hex: KEY_V1 },
    });

    expect(
      decryptSensitiveText(v1Cipher, {
        keys: { v1Hex: KEY_V1, v2Hex: KEY_V2 },
      })
    ).toBe('0901234567');

    const rotated = rotateEncryptedPayload(v1Cipher, {
      v1Hex: KEY_V1,
      v2Hex: KEY_V2,
    });
    expect(rotated.startsWith('v2:')).toBe(true);
    expect(
      decryptSensitiveText(rotated, {
        keys: { v1Hex: KEY_V1, v2Hex: KEY_V2 },
      })
    ).toBe('0901234567');
  });

  it('rejects tampered AuthTag or Ciphertext (GCM authentication integrity)', () => {
    const cipher = encryptSensitiveText('123456', {
      keys: { v1Hex: KEY_V1 },
    });
    const parts = cipher.split(':');
    const flippedTag =
      parts[2]!.slice(0, -1) + (parts[2]!.endsWith('0') ? '1' : '0');
    const tampered = `${parts[0]}:${parts[1]}:${flippedTag}:${parts[3]}`;

    expect(() =>
      decryptSensitiveText(tampered, { keys: { v1Hex: KEY_V1 } })
    ).toThrow();
  });

  it('computes and verifies timing-safe HMAC-SHA256 with domain separation context', () => {
    const otp = '482910';
    const digest = hmacSha256Hex(otp, 'edu_otp', HMAC_KEY);
    expect(digest).toHaveLength(64);
    expect(verifyHmacSha256(otp, digest, 'edu_otp', HMAC_KEY)).toBe(true);
    expect(verifyHmacSha256('000000', digest, 'edu_otp', HMAC_KEY)).toBe(false);
    expect(verifyHmacSha256(otp, digest, 'wrong_context', HMAC_KEY)).toBe(false);
  });

  it('derives deterministic HKDF-SHA256 HMAC secret when HMAC_SECRET_HEX is unset', () => {
    const prevHmac = process.env.HMAC_SECRET_HEX;
    try {
      delete process.env.HMAC_SECRET_HEX;
      resetEnvCacheForTesting();

      const digestA = hmacSha256Hex('654321', 'edu_otp');
      const digestB = hmacSha256Hex('654321', 'edu_otp');
      expect(digestA).toHaveLength(64);
      expect(digestA).toBe(digestB);
      expect(verifyHmacSha256('654321', digestA, 'edu_otp')).toBe(true);
      expect(verifyHmacSha256('111111', digestA, 'edu_otp')).toBe(false);
    } finally {
      if (prevHmac !== undefined) {
        process.env.HMAC_SECRET_HEX = prevHmac;
      }
      resetEnvCacheForTesting();
    }
  });

  it('compares strings and encrypted 6-digit handover PINs with timingSafeEqual', () => {
    expect(timingSafeEqualStrings('482910', '482910')).toBe(true);
    expect(timingSafeEqualStrings('482910', '482911')).toBe(false);
    expect(timingSafeEqualStrings('482910', '48291')).toBe(false);

    const encryptedPin = encryptSensitiveText('739204', {
      preferredVersion: 'v1',
      keys: { v1Hex: KEY_V1 },
    });
    expect(verifyEncryptedPin('739204', encryptedPin, { keys: { v1Hex: KEY_V1 } })).toBe(true);
    expect(verifyEncryptedPin('000000', encryptedPin, { keys: { v1Hex: KEY_V1 } })).toBe(false);
    expect(verifyEncryptedPin('abc123', encryptedPin, { keys: { v1Hex: KEY_V1 } })).toBe(false);
    expect(verifyEncryptedPin('739204', 'invalid:cipher', { keys: { v1Hex: KEY_V1 } })).toBe(false);
  });

  it('normalizes and masks Vietnamese mobile phone numbers', () => {
    expect(normalizeVietnamPhone('+84 987 654 321')).toBe('0987654321');
    expect(normalizeVietnamPhone('035-123-4567')).toBe('0351234567');
    expect(maskVietnamPhone('0987654321')).toBe('098***4321');
    expect(() => normalizeVietnamPhone('0123456789')).toThrow();
  });

  it('decrypts domain-bound AAD payloads via decryptUserPhone / decryptUserBankAccount / decryptAppointmentPin and blocks cross-user swap', () => {
    const userA = '11111111-1111-4111-8111-111111111111';
    const userB = '22222222-2222-4222-8222-222222222222';
    const apptId = '33333333-3333-4333-8333-333333333333';

    const phoneCipher = encryptSensitiveText('0987654321', {
      keys: { v1Hex: KEY_V1 },
      aad: buildUserPhoneAad(userA),
    });
    expect(decryptUserPhone(userA, phoneCipher, { keys: { v1Hex: KEY_V1 } })).toBe(
      '0987654321'
    );
    expect(() =>
      decryptUserPhone(userB, phoneCipher, {
        keys: { v1Hex: KEY_V1 },
        allowLegacyUnboundV1: false,
      })
    ).toThrow();

    const bankCipher = encryptSensitiveText('19036888999012', {
      keys: { v1Hex: KEY_V1 },
      aad: buildUserBankAccountAad(userA),
    });
    expect(
      decryptUserBankAccount(userA, bankCipher, { keys: { v1Hex: KEY_V1 } })
    ).toBe('19036888999012');

    const pinCipher = encryptSensitiveText('846205', {
      keys: { v1Hex: KEY_V1 },
      aad: buildAppointmentHandoverPinAad(apptId),
    });
    expect(
      decryptAppointmentPin(apptId, pinCipher, { keys: { v1Hex: KEY_V1 } })
    ).toBe('846205');
  });

  it('buckets IPv6 addresses to /64 network prefix and unwraps IPv4-mapped IPv6 to prevent 2^64 suffix rotation bypass', () => {
    expect(
      toRateLimitIpBucket('2405:4802:001d:004a:1111:2222:3333:4444')
    ).toBe('2405:4802:1d:4a::/64');
    expect(toRateLimitIpBucket('2405:4802:1d:4a:aaaa:bbbb:cccc:dddd')).toBe(
      '2405:4802:1d:4a::/64'
    );
    expect(toRateLimitIpBucket('2405:4802:1d:0::9999')).toBe(
      '2405:4802:1d:0::/64'
    );
    expect(toRateLimitIpBucket('::ffff:203.0.113.10')).toBe('203.0.113.10');
    expect(toRateLimitIpBucket('203.0.113.10')).toBe('203.0.113.10');
    expect(toRateLimitIpBucket('::1')).toBe('::1');
    expect(toRateLimitIpBucket('unknown')).toBe('unknown');
  });
});
