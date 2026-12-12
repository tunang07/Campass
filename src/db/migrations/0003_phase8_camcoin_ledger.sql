-- =============================================================================
-- CamPass v4.0 (CAMPASS-HN-V4) — Phase 8 CamCoin Immutable Ledger & Staking
-- Bảng 15: camcoin_ledger_entries + Trigger Bất biến + Cột số dư & đặt cọc
-- =============================================================================

DO $$ BEGIN
  CREATE TYPE public.camcoin_action_type AS ENUM (
    'WELCOME_GRANT',
    'EDU_VERIFIED_BONUS',
    'GIVEAWAY_COMPLETED_BONUS',
    'APPOINTMENT_COMPLETED_BONUS',
    'STAKE_LOCK',
    'STAKE_REFUND',
    'BOOST_LISTING_DEBIT'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 1. Thêm cột số dư CamCoin trên users (CHECK >= 0 chống âm điểm mức CSDL)
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS camcoin_balance INT NOT NULL DEFAULT 100 CHECK (camcoin_balance >= 0),
  ADD COLUMN IF NOT EXISTS camcoin_staked INT NOT NULL DEFAULT 0 CHECK (camcoin_staked >= 0);

-- 2. Thêm cột đặt cọc CamCoin & mã PIN bàn giao mã hóa AES-256-GCM trên meetup_appointments
ALTER TABLE public.meetup_appointments
  ADD COLUMN IF NOT EXISTS staked_camcoin_each INT NOT NULL DEFAULT 0 CHECK (staked_camcoin_each >= 0),
  ADD COLUMN IF NOT EXISTS handover_pin_encrypted TEXT NULL;

-- 3. Bảng 15: camcoin_ledger_entries (Sổ cái chỉ ghi thêm — Append-Only)
CREATE TABLE IF NOT EXISTS public.camcoin_ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id),
  counterparty_user_id UUID NULL REFERENCES public.users(id),
  appointment_id UUID NULL REFERENCES public.meetup_appointments(id),
  listing_id UUID NULL REFERENCES public.listings(id),
  action_type public.camcoin_action_type NOT NULL,
  delta_available INT NOT NULL,
  delta_staked INT NOT NULL DEFAULT 0,
  balance_after INT NOT NULL CHECK (balance_after >= 0),
  idempotency_key TEXT NOT NULL UNIQUE,
  note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_camcoin_ledger_user_created
  ON public.camcoin_ledger_entries (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_camcoin_ledger_sybil_pair
  ON public.camcoin_ledger_entries (user_id, counterparty_user_id, created_at DESC)
  WHERE counterparty_user_id IS NOT NULL;

-- 4. Bật RLS Deny-All ghi từ Client
GRANT SELECT, INSERT, UPDATE, DELETE ON public.camcoin_ledger_entries TO anon, authenticated;
ALTER TABLE public.camcoin_ledger_entries ENABLE ROW LEVEL SECURITY;

-- 5. Trigger Bất biến cấm tuyệt đối UPDATE / DELETE trên Sổ cái CamCoin (Chương 5.3)
CREATE OR REPLACE FUNCTION public.prevent_camcoin_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'camcoin_ledger_entries is immutable (append-only)';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_camcoin_ledger_mutation ON public.camcoin_ledger_entries;
CREATE TRIGGER trg_prevent_camcoin_ledger_mutation
  BEFORE UPDATE OR DELETE ON public.camcoin_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.prevent_camcoin_ledger_mutation();
