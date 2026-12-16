#!/usr/bin/env bash
# =============================================================================
# CamPass v5.5 — Oracle PostgreSQL 16 Least-Privilege Role Bootstrap (Idempotent)
# Tách bạch hoàn toàn khỏi tài khoản bootstrap superuser của container Postgres:
#   1. campass_migrator : Chủ sở hữu bảng/hàm chạy migration (LOGIN NOSUPERUSER NOBYPASSRLS)
#   2. campass_runtime  : Tài khoản ứng dụng Next.js / Drizzle (LOGIN NOSUPERUSER NOBYPASSRLS,
#                         statement_timeout = '15s', khóa cứng UPDATE/DELETE trên 4 bảng sổ cái)
#
# Cách chạy trên máy chủ Oracle:
#   CAMPASS_MIGRATOR_PASSWORD='...' \
#   CAMPASS_RUNTIME_PASSWORD='...' \
#   ./deploy/oracle/postgres/ensure-least-privilege-roles.sh
# =============================================================================
set -euo pipefail

POSTGRES_CONTAINER="${POSTGRES_CONTAINER:-campass-postgres}"
POSTGRES_SUPERUSER="${POSTGRES_SUPERUSER:-${POSTGRES_USER:-postgres}}"
POSTGRES_DB="${POSTGRES_DB:-campass}"
MIGRATOR_PW="${CAMPASS_MIGRATOR_PASSWORD:-}"
RUNTIME_PW="${CAMPASS_RUNTIME_PASSWORD:-}"

if [[ -z "${MIGRATOR_PW}" || -z "${RUNTIME_PW}" ]]; then
  echo "[CamPass Postgres Roles] ERROR: CAMPASS_MIGRATOR_PASSWORD and CAMPASS_RUNTIME_PASSWORD are required." >&2
  exit 1
fi

run_psql() {
  if command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}}' | grep -Fxq "${POSTGRES_CONTAINER}"; then
    docker exec -i "${POSTGRES_CONTAINER}" \
      psql -v ON_ERROR_STOP=1 \
        -U "${POSTGRES_SUPERUSER}" \
        -d "${POSTGRES_DB}" \
        -v migrator_pw="${MIGRATOR_PW}" \
        -v runtime_pw="${RUNTIME_PW}" \
        -v db_name="${POSTGRES_DB}"
  else
    psql -v ON_ERROR_STOP=1 \
      -U "${POSTGRES_SUPERUSER}" \
      -d "${POSTGRES_DB}" \
      -v migrator_pw="${MIGRATOR_PW}" \
      -v runtime_pw="${RUNTIME_PW}" \
      -v db_name="${POSTGRES_DB}"
  fi
}

run_psql <<'SQL'
SELECT set_config('campass.migrator_pw', :'migrator_pw', false);
SELECT set_config('campass.runtime_pw', :'runtime_pw', false);
SELECT set_config('campass.db_name', :'db_name', false);

DO $$
DECLARE
  v_migrator_pw TEXT := current_setting('campass.migrator_pw');
  v_runtime_pw  TEXT := current_setting('campass.runtime_pw');
  v_db_name     TEXT := current_setting('campass.db_name');
  v_obj         RECORD;
BEGIN
  -- 1. Tạo / cập nhật campass_migrator (NOSUPERUSER, chủ sở hữu schema public)
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campass_migrator') THEN
    EXECUTE format(
      'CREATE ROLE campass_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L',
      v_migrator_pw
    );
  ELSE
    EXECUTE format(
      'ALTER ROLE campass_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L',
      v_migrator_pw
    );
  END IF;

  EXECUTE 'ALTER ROLE campass_migrator SET statement_timeout = ''0''';
  EXECUTE 'ALTER ROLE campass_migrator SET lock_timeout = ''15s''';

  -- 2. Tạo / cập nhật campass_runtime (LOGIN NOSUPERUSER NOBYPASSRLS, statement_timeout = 15s)
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campass_runtime') THEN
    EXECUTE format(
      'CREATE ROLE campass_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L',
      v_runtime_pw
    );
  ELSE
    EXECUTE format(
      'ALTER ROLE campass_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L',
      v_runtime_pw
    );
  END IF;

  EXECUTE 'ALTER ROLE campass_runtime SET statement_timeout = ''15s''';

  -- 3. Cấp quyền kết nối DB & schema public
  EXECUTE format('GRANT CONNECT, TEMP ON DATABASE %I TO campass_migrator, campass_runtime', v_db_name);
  EXECUTE 'GRANT USAGE, CREATE ON SCHEMA public TO campass_migrator';
  EXECUTE 'GRANT USAGE ON SCHEMA public TO campass_runtime';

  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'auth') THEN
    EXECUTE 'GRANT USAGE, CREATE ON SCHEMA auth TO campass_migrator';
  END IF;

  -- Chuyển quyền sở hữu các bảng, sequence, view sẵn có trong public về campass_migrator
  FOR v_obj IN
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO campass_migrator', v_obj.tablename);
  END LOOP;

  FOR v_obj IN
    SELECT sequencename FROM pg_sequences WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER SEQUENCE public.%I OWNER TO campass_migrator', v_obj.sequencename);
  END LOOP;

  FOR v_obj IN
    SELECT viewname FROM pg_views WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER VIEW public.%I OWNER TO campass_migrator', v_obj.viewname);
  END LOOP;

  -- 4. Cấp quyền thực thi tối thiểu cho campass_runtime & Default Privileges cho bảng tạo bởi campass_migrator
  EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO campass_runtime';
  EXECUTE 'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO campass_runtime';
  EXECUTE 'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO campass_runtime';

  EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE campass_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO campass_runtime';
  EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE campass_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO campass_runtime';
  EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE campass_migrator IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO campass_runtime';

  -- 5. Khóa cứng quyền UPDATE / DELETE / TRUNCATE trên 4 bảng bất biến & bảng lịch sử migration
  FOR v_obj IN
    SELECT unnest(ARRAY[
      'camcoin_ledger_entries',
      'admin_audit_logs',
      'user_trust_events',
      'phone_reveal_audit_logs'
    ]) AS tbl_name
  LOOP
    IF to_regclass('public.' || v_obj.tbl_name) IS NOT NULL THEN
      EXECUTE format(
        'REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.%I FROM campass_runtime',
        v_obj.tbl_name
      );
    END IF;
  END LOOP;

  IF to_regclass('public._campass_migrations') IS NOT NULL THEN
    EXECUTE 'REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public._campass_migrations FROM campass_runtime';
  END IF;
END
$$;
SQL

echo "[CamPass Postgres Roles] Least-privilege roles campass_migrator and campass_runtime configured."
