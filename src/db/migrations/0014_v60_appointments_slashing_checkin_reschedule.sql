-- =============================================================================
-- CamPass v6.0 — Migration 0014: Appointment Slashing, Reschedule & Spot Check-In
-- 1. Extend camcoin_action_type with LATE_CANCEL_SLASH_FORFEIT & LATE_CANCEL_SLASH_COMPENSATION
-- 2. Add 1-time mutual reschedule, T-15m Safe-Spot Check-in & 24h No-Show Appeal columns
-- =============================================================================

ALTER TYPE public.camcoin_action_type ADD VALUE IF NOT EXISTS 'LATE_CANCEL_SLASH_FORFEIT';
ALTER TYPE public.camcoin_action_type ADD VALUE IF NOT EXISTS 'LATE_CANCEL_SLASH_COMPENSATION';

ALTER TABLE public.meetup_appointments
  ADD COLUMN IF NOT EXISTS reschedule_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS proposed_reschedule_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reschedule_proposed_by UUID REFERENCES public.users(id),
  ADD COLUMN IF NOT EXISTS buyer_checked_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS seller_checked_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS check_in_proof_buyer_meta JSONB,
  ADD COLUMN IF NOT EXISTS check_in_proof_seller_meta JSONB,
  ADD COLUMN IF NOT EXISTS no_show_dispute_status VARCHAR(24) NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS no_show_dispute_note TEXT,
  ADD COLUMN IF NOT EXISTS no_show_disputed_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_meetup_reschedule_count_bounds'
  ) THEN
    ALTER TABLE public.meetup_appointments
      ADD CONSTRAINT chk_meetup_reschedule_count_bounds
      CHECK (reschedule_count >= 0 AND reschedule_count <= 1);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_meetup_no_show_dispute_status'
  ) THEN
    ALTER TABLE public.meetup_appointments
      ADD CONSTRAINT chk_meetup_no_show_dispute_status
      CHECK (no_show_dispute_status IN ('NONE', 'APPEALED', 'UPHELD', 'OVERTURNED'));
  END IF;
END
$$;
