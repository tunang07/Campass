#!/bin/sh
# ==============================================================================
# CamPass v5.1 — Internal Outbox Dispatcher & Daily Encrypted OCI Backup Worker
# Executed inside `campass-cron-worker` container on Oracle ARM64 node.
# ==============================================================================
set -eu

MODE="${1:-outbox}"
INTERNAL_WEB_URL="${INTERNAL_WEB_URL:-http://web:3000}"
BACKUP_DIR="/var/backups/campass"

notify_telegram() {
  MSG="$1"
  if [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_ADMIN_CHAT_ID:-}" ]; then
    curl -fsS -m 8 -X POST "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage" \
      -d "chat_id=${TELEGRAM_ADMIN_CHAT_ID}" \
      --data-urlencode "text=${MSG}" >/dev/null 2>&1 || true
  fi
}

case "$MODE" in
  outbox)
    if [ -z "${CRON_SECRET:-}" ]; then
      echo "[campass-cron] CRON_SECRET is missing; skipping outbox dispatch."
      exit 1
    fi
    RESPONSE="$(curl -fsS -m 25 \
      -H "Authorization: Bearer ${CRON_SECRET}" \
      "${INTERNAL_WEB_URL}/api/internal/cron/outbox")"
    echo "[$(date -Iseconds)] [outbox] ${RESPONSE}"
    ;;

  backup)
    mkdir -p "${BACKUP_DIR}"
    STAMP="$(date +%Y-%m-%d_%H%M%S)"
    RAW_DUMP="${BACKUP_DIR}/campass-${STAMP}.dump"
    ENC_FILE="${BACKUP_DIR}/campass-${STAMP}.dump.enc"

    KEY="${BACKUP_ENCRYPTION_KEY:-${ENCRYPTION_KEY_V1_HEX:-}}"
    if [ -z "${KEY}" ]; then
      echo "[campass-cron] Missing BACKUP_ENCRYPTION_KEY / ENCRYPTION_KEY_V1_HEX; aborting backup."
      notify_telegram "⚠️ [CamPass Oracle Backup] Failed: missing encryption key."
      exit 1
    fi

    echo "[$(date -Iseconds)] [backup] Starting pg_dump -> AES-256-CBC -> OCI Object Storage..."
    if ! pg_dump --format=custom --compress=9 --no-owner --no-acl -f "${RAW_DUMP}"; then
      rm -f "${RAW_DUMP}"
      notify_telegram "🚨 [CamPass Oracle Backup] pg_dump failed at ${STAMP}."
      exit 1
    fi

    if ! CAMPASS_ENC_PASS="${KEY}" openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
      -in "${RAW_DUMP}" \
      -out "${ENC_FILE}" \
      -pass env:CAMPASS_ENC_PASS; then
      rm -f "${RAW_DUMP}" "${ENC_FILE}"
      notify_telegram "🚨 [CamPass Oracle Backup] OpenSSL encryption failed at ${STAMP}."
      exit 1
    fi

    rm -f "${RAW_DUMP}"

    # Verify encrypted archive decrypts cleanly before upload (integrity check)
    if ! CAMPASS_ENC_PASS="${KEY}" openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
      -in "${ENC_FILE}" -pass env:CAMPASS_ENC_PASS | head -c 5 | grep -q "PGDMP"; then
      rm -f "${ENC_FILE}"
      notify_telegram "🚨 [CamPass Oracle Backup] Decryption verification failed at ${STAMP}."
      exit 1
    fi

    # Push to OCI Object Storage private backup bucket
    if node /usr/local/bin/oci-s3-upload.mjs "${ENC_FILE}" "pgdump/campass-${STAMP}.dump.enc"; then
      echo "[$(date -Iseconds)] [backup] Verified & uploaded pgdump/campass-${STAMP}.dump.enc"
    else
      notify_telegram "🚨 [CamPass Oracle Backup] OCI Object Storage upload failed at ${STAMP}."
      exit 1
    fi

    # Keep last 7 local encrypted snapshots on disk; older ones live in OCI Archive/Lifecycle
    find "${BACKUP_DIR}" -name 'campass-*.dump.enc' -type f -mtime +7 -delete
    ;;

  *)
    echo "Unknown mode: ${MODE} (expected: outbox | backup)"
    exit 1
    ;;
esac
