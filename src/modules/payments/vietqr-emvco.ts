import 'server-only';

import { generateQrCodeSvg } from '@/lib/og/qr-svg';
import { stripVietnameseDiacritics } from '@/lib/utils';

export interface VietnamBankEntry {
  readonly bin: string;
  readonly shortName: string;
  readonly name: string;
}

/**
 * SSOT 15 ngân hàng Việt Nam phổ biến nhất với sinh viên Hà Nội (chuẩn BIN 6 số NAPAS 247).
 */
export const VIETNAM_BANKS_SSOT: readonly VietnamBankEntry[] = [
  {
    bin: '970436',
    shortName: 'Vietcombank',
    name: 'Ngân hàng TMCP Ngoại thương Việt Nam',
  },
  {
    bin: '970422',
    shortName: 'MB',
    name: 'Ngân hàng TMCP Quân đội',
  },
  {
    bin: '970407',
    shortName: 'Techcombank',
    name: 'Ngân hàng TMCP Kỹ thương Việt Nam',
  },
  {
    bin: '970418',
    shortName: 'BIDV',
    name: 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam',
  },
  {
    bin: '970415',
    shortName: 'VietinBank',
    name: 'Ngân hàng TMCP Công thương Việt Nam',
  },
  {
    bin: '970416',
    shortName: 'ACB',
    name: 'Ngân hàng TMCP Á Châu',
  },
  {
    bin: '970423',
    shortName: 'TPBank',
    name: 'Ngân hàng TMCP Tiên Phong',
  },
  {
    bin: '970432',
    shortName: 'VPBank',
    name: 'Ngân hàng TMCP Việt Nam Thịnh Vượng',
  },
  {
    bin: '970405',
    shortName: 'Agribank',
    name: 'Ngân hàng Nông nghiệp và Phát triển Nông thôn Việt Nam',
  },
  {
    bin: '970403',
    shortName: 'Sacombank',
    name: 'Ngân hàng TMCP Sài Gòn Thương Tín',
  },
  {
    bin: '970441',
    shortName: 'VIB',
    name: 'Ngân hàng TMCP Quốc tế Việt Nam',
  },
  {
    bin: '970437',
    shortName: 'HDBank',
    name: 'Ngân hàng TMCP Phát triển TP.HCM',
  },
  {
    bin: '970448',
    shortName: 'OCB',
    name: 'Ngân hàng TMCP Phương Đông',
  },
  {
    bin: '970426',
    shortName: 'MSB',
    name: 'Ngân hàng TMCP Hàng Hải Việt Nam',
  },
  {
    bin: '970443',
    shortName: 'SHB',
    name: 'Ngân hàng TMCP Sài Gòn - Hà Nội',
  },
] as const;

const BANKS_BY_BIN: ReadonlyMap<string, VietnamBankEntry> = new Map(
  VIETNAM_BANKS_SSOT.map((bank) => [bank.bin, bank])
);

const NAPAS_GUID = 'A000000727';
const NAPAS_SERVICE_CODE_ACCOUNT = 'QRIBFTTA';
const VND_CURRENCY_CODE = '704';
const COUNTRY_CODE_VN = 'VN';

export const VIETQR_ACCOUNT_NUMBER_REGEX = /^[A-Za-z0-9]{4,19}$/;
export const VIETQR_MAX_AMOUNT_VND = 50_000_000;
export const VIETQR_MAX_DESCRIPTION_LENGTH = 25;

export function findVietnamBankByBin(bin: string): VietnamBankEntry | null {
  return BANKS_BY_BIN.get(bin.trim()) ?? null;
}

export function isSupportedVietnamBankBin(bin: string): boolean {
  return BANKS_BY_BIN.has(bin.trim());
}

/**
 * Chuẩn hóa nội dung chuyển khoản VietQR EMVCo:
 * bỏ dấu tiếng Việt -> ASCII, chỉ giữ [A-Za-z0-9 ], gộp khoảng trắng, cắt tối đa 25 ký tự.
 */
export function sanitizeVietQrDescription(raw: string): string {
  return stripVietnameseDiacritics(raw)
    .replace(/[^A-Za-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, VIETQR_MAX_DESCRIPTION_LENGTH)
    .trim();
}

/**
 * Chuẩn hóa tên chủ tài khoản nhận tiền (IN HOA KHÔNG DẤU, tối đa 80 ký tự).
 */
export function normalizeBankAccountHolderName(raw: string): string {
  return stripVietnameseDiacritics(raw)
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .trim();
}

/**
 * Che số tài khoản nhận tiền khi trả DTO (VD: "0123456789" -> "****6789").
 */
export function maskBankAccountNumber(accountNumber: string): string {
  const clean = accountNumber.trim();
  if (clean.length <= 4) {
    return '****';
  }
  if (clean.length === 5) {
    return `****${clean.slice(-2)}`;
  }
  return `****${clean.slice(-4)}`;
}

/**
 * Đóng gói 1 phần tử TLV chuẩn EMVCo: <tag 2 ký tự><length 2 chữ số theo byte UTF-8><value>.
 */
export function encodeEmvTlv(tag: string, value: string): string {
  if (!/^[0-9A-Za-z]{2}$/.test(tag)) {
    throw new Error(`Invalid EMVCo tag "${tag}": expected 2 alphanumeric chars`);
  }
  const byteLen = Buffer.byteLength(value, 'utf8');
  if (byteLen > 99) {
    throw new Error(`EMVCo TLV value for tag "${tag}" exceeds 99 bytes`);
  }
  return `${tag}${String(byteLen).padStart(2, '0')}${value}`;
}

/**
 * Tính CRC-16/CCITT-FALSE chuẩn EMVCo QR:
 * polynomial = 0x1021, init = 0xFFFF, no reflection, xorout = 0x0000.
 * Vector kiểm chuẩn: "123456789" -> "29B1".
 */
export function computeCrc16CcittFalse(input: string): string {
  const bytes = Buffer.from(input, 'utf8');
  let crc = 0xffff;

  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }

  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export interface VietQrEmvcoInput {
  bankBin: string;
  accountNumber: string;
  amountVnd: number;
  description?: string;
}

/**
 * Sinh chuỗi payload VietQR chuẩn EMVCo Napas 247 (Chuyển nhanh tới tài khoản QRIBFTTA).
 * Pure TypeScript 100% cục bộ, 0 gọi API bên thứ ba.
 */
export function buildVietQrEmvcoPayload(input: VietQrEmvcoInput): string {
  const bankBin = input.bankBin.trim();
  if (!isSupportedVietnamBankBin(bankBin)) {
    throw new Error(
      `Unsupported Vietnam bank BIN "${bankBin}": must exist in VIETNAM_BANKS_SSOT`
    );
  }

  const accountNumber = input.accountNumber.trim();
  if (!VIETQR_ACCOUNT_NUMBER_REGEX.test(accountNumber)) {
    throw new Error(
      'Invalid bank account number: must match ^[A-Za-z0-9]{4,19}$'
    );
  }

  const { amountVnd } = input;
  if (
    !Number.isInteger(amountVnd) ||
    amountVnd < 0 ||
    amountVnd > VIETQR_MAX_AMOUNT_VND
  ) {
    throw new Error(
      `Invalid amountVnd: expected integer between 0 and ${VIETQR_MAX_AMOUNT_VND}`
    );
  }

  const sanitizedDescription = sanitizeVietQrDescription(
    input.description ?? ''
  );

  // Tag 38: Merchant Account Information (VietQR / NAPAS 247)
  const beneficiaryInfo =
    encodeEmvTlv('00', bankBin) + encodeEmvTlv('01', accountNumber);
  const merchantAccountInfo =
    encodeEmvTlv('00', NAPAS_GUID) +
    encodeEmvTlv('01', beneficiaryInfo) +
    encodeEmvTlv('02', NAPAS_SERVICE_CODE_ACCOUNT);

  const parts: string[] = [
    encodeEmvTlv('00', '01'),
    encodeEmvTlv('01', amountVnd > 0 ? '12' : '11'),
    encodeEmvTlv('38', merchantAccountInfo),
    encodeEmvTlv('53', VND_CURRENCY_CODE),
  ];

  if (amountVnd > 0) {
    parts.push(encodeEmvTlv('54', String(amountVnd)));
  }

  parts.push(encodeEmvTlv('58', COUNTRY_CODE_VN));

  if (sanitizedDescription.length > 0) {
    parts.push(encodeEmvTlv('62', encodeEmvTlv('08', sanitizedDescription)));
  }

  const payloadWithoutCrc = `${parts.join('')}6304`;
  const crcHex = computeCrc16CcittFalse(payloadWithoutCrc);

  return `${payloadWithoutCrc}${crcHex}`;
}

/**
 * Vẽ mã VietQR P2P SVG 100% cục bộ qua `qr-svg.ts` (không gọi img.vietqr.io ra ngoài).
 */
export function renderVietQrP2pSvg(
  input: VietQrEmvcoInput,
  margin = 2
): string {
  const payload = buildVietQrEmvcoPayload(input);
  return generateQrCodeSvg(payload, margin);
}
