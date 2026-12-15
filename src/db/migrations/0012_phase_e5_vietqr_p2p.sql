-- =============================================================================
-- CamPass v5.4 — Migration 0012: Phase E5 VietQR P2P Direct (EMVCo Napas 247)
-- Bổ sung 3 cột tùy chọn trên public.users để Người bán nhận chuyển khoản trực tiếp
-- tại điểm hẹn (chế độ cá nhân COMMUNITY_P2P_ZERO_FEE, không Escrow giữ tiền hộ).
-- =============================================================================

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS bank_bin VARCHAR(6),
  ADD COLUMN IF NOT EXISTS bank_account_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS bank_account_holder_name VARCHAR(80);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_users_bank_bin_format'
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT chk_users_bank_bin_format
      CHECK (bank_bin IS NULL OR bank_bin ~ '^[0-9]{6}$');
  END IF;
END $$;
