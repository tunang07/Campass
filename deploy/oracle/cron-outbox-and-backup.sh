#!/bin/sh
# ==============================================================================
# CamPass v5.5 — Internal Outbox, 26-Table Maintenance Cron & Unified Backup Worker
# Executed inside pre-baked `campass-cron-worker` container (`Dockerfile.cron`).
#
# Crontab Schedule (TZ=Asia/Ho_Chi_Minh):
#   * * * * *     outbox              -> /api/internal/cron/outbox
#   */5 * * * *   expire-appointments -> /api/internal/cron/maintenance?task=expire_appointments
#   0 2 * * *     nightly-cleanup     -> /api/internal/cron/maintenance?task=nightly_cleanup
#   30 2 * * *    backup              -> pg_dump -> CAMPASS_BK_V2 (AES-256-GCM) -> verify -> OCI S3
# ==============================================================================
set -eu

MODE="${1:-outbox}"
INTERNAL_WEB_URL="${INTERNAL_WEB_URL:-http://web:3000}"
BACKUP_DIR="/var/backups/campass"
BACKUP_STREAM_SCRIPT="${CAMPASS_BACKUP_STREAM_SCRIPT:-/usr/local/lib/campass/authenticated-backup-stream.mjs}"

notify_telegram() {
  MSG="$1"
  if [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_ADMIN_CHAT_ID:-}" ]; then
    curl -fsS -m 8 -X POST "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage" \
      -d "chat_id=${TELEGRAM_ADMIN_CHAT_ID}" \
      --data-urlencode "text=${MSG}" >/dev/null 2>&1 || true
  fi
}

require_cron_secret() {
  if [ -z "${CRON_SECRET:-}" ]; then
    echo "[campass-cron] CRON_SECRET is missing; aborting mode=${MODE}." >&2
    notify_telegram "🚨 [CamPass Oracle Cron] Missing CRON_SECRET for mode=${MODE}."
    exit 1
  fi
}

case "$MODE" in
  outbox)
    require_cron_secret
    RESPONSE="$(curl -fsS -m 25 \
      -H "Authorization: Bearer ${CRON_SECRET}" \
      "${INTERNAL_WEB_URL}/api/internal/cron/outbox")"
    echo "[$(date -Iseconds)] [outbox] ${RESPONSE}"
    ;;

  expire-appointments)
    require_cron_secret
    if ! RESPONSE="$(curl -fsS -m 30 -X POST \
      -H "Authorization: Bearer ${CRON_SECRET}" \
      "${INTERNAL_WEB_URL}/api/internal/cron/maintenance?task=expire_appointments")"; then
      echo "[$(date -Iseconds)] [expire-appointments] FAILED" >&2
      notify_telegram "🚨 [CamPass Oracle Cron] expire_appointments failed."
      exit 1
    fi
    echo "[$(date -Iseconds)] [expire-appointments] ${RESPONSE}"
    ;;

  nightly-cleanup)
    require_cron_secret
    if ! RESPONSE="$(curl -fsS -m 60 -X POST \
      -H "Authorization: Bearer ${CRON_SECRET}" \
      "${INTERNAL_WEB_URL}/api/internal/cron/maintenance?task=nightly_cleanup")"; then
      echo "[$(date -Iseconds)] [nightly-cleanup] FAILED" >&2
      notify_telegram "🚨 [CamPass Oracle Cron] nightly_cleanup (26 tables) failed."
      exit 1
    fi
    echo "[$(date -Iseconds)] [nightly-cleanup] ${RESPONSE}"
    ;;

  backup)
    mkdir -p "${BACKUP_DIR}"
    STAMP="$(date +%Y-%m-%d_%H%M%S)"
    RAW_DUMP="${BACKUP_DIR}/campass-${STAMP}.dump"
    ENC_FILE="${BACKUP_DIR}/campass-${STAMP}.dump.cbk2"

    KEY="${BACKUP_ENCRYPTION_KEY:-${ENCRYPTION_KEY_V1_HEX:-}}"
    if [ -z "${KEY}" ]; then
      echo "[campass-cron] Missing BACKUP_ENCRYPTION_KEY / ENCRYPTION_KEY_V1_HEX; aborting backup." >&2
      notify_telegram "🚨 [CamPass Oracle Backup] Failed: missing BACKUP_ENCRYPTION_KEY."
      exit 1
    fi

    echo "[$(date -Iseconds)] [backup] Starting pg_dump -> CAMPASS_BK_V2 (AES-256-GCM 64KB stream) -> OCI S3..."
    if ! PGOPTIONS="-c statement_timeout=0 -c lock_timeout=15000" \
      pg_dump -Fc -Z6 --no-owner --no-acl -f "${RAW_DUMP}"; then
      rm -f "${RAW_DUMP}"
      notify_telegram "🚨 [CamPass Oracle Backup] pg_dump failed at ${STAMP}."
      exit 1
    fi

    if ! BACKUP_ENCRYPTION_KEY="${KEY}" node "${BACKUP_STREAM_SCRIPT}" encrypt \
      --in "${RAW_DUMP}" \
      --out "${ENC_FILE}"; then
      rm -f "${RAW_DUMP}" "${ENC_FILE}"
      notify_telegram "🚨 [CamPass Oracle Backup] CAMPASS_BK_V2 AES-256-GCM encryption failed at ${STAMP}."
      exit 1
    fi

    rm -f "${RAW_DUMP}"

    # Full-stream decryption integrity check (verifies 100% of GCM tags, isFinalChunk flag, and PGDMP magic)
    if ! BACKUP_ENCRYPTION_KEY="${KEY}" node "${BACKUP_STREAM_SCRIPT}" decrypt \
      --in "${ENC_FILE}" \
      --out /dev/null \
      --expect-magic PGDMP; then
      rm -f "${ENC_FILE}"
      notify_telegram "🚨 [CamPass Oracle Backup] Full-stream GCM integrity verification failed at ${STAMP}."
      exit 1
    fi

    # Fail-closed streaming upload to OCI Object Storage private backup bucket
    if node /usr/local/bin/oci-s3-upload.mjs "${ENC_FILE}" "pgdump/campass-${STAMP}.dump.cbk2"; then
      echo "[$(date -Iseconds)] [backup] Verified & uploaded pgdump/campass-${STAMP}.dump.cbk2"
    else
      notify_telegram "🚨 [CamPass Oracle Backup] OCI Object Storage upload failed at ${STAMP}."
      exit 1
    fi

    # Keep last 7 local encrypted snapshots on disk; older ones live in OCI Archive/Lifecycle
    find "${BACKUP_DIR}" -name 'campass-*.dump.cbk2' -type f -mtime +7 -delete
    ;;

  *)
    echo "Unknown mode: ${MODE} (expected: outbox | expire-appointments | nightly-cleanup | backup)" >&2
    exit 1
    ;;
esac
