-- =============================================================================
-- CamPass v6.0 — Migration 0016: 100% Self-Hosted PostgreSQL 16 Authentication
-- 1. public.users: session_version + email_verified_at
-- 2. public.auth_accounts: scrypt password hash, optional Google sub, session_version
-- 3. Full Zero-Trust RLS + Least-Privilege campass_runtime Policy (0% PostgREST leak)
-- =============================================================================

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_session_version_positive'
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT chk_users_session_version_positive
      CHECK (session_version >= 1);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.auth_accounts (
  id UUID PRIMARY KEY,
  login_email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  google_sub TEXT UNIQUE,
  session_version INTEGER NOT NULL DEFAULT 1 CHECK (session_version >= 1),
  last_login_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_accounts_email_active
  ON public.auth_accounts (login_email)
  WHERE deleted_at IS NULL;

ALTER TABLE public.auth_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auth_accounts FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campass_runtime') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.auth_accounts TO campass_runtime';
    EXECUTE 'DROP POLICY IF EXISTS "campass_runtime_rw_policy" ON public.auth_accounts';
    EXECUTE 'CREATE POLICY "campass_runtime_rw_policy" ON public.auth_accounts FOR ALL TO campass_runtime USING (true) WITH CHECK (true)';
  END IF;
END $$;
