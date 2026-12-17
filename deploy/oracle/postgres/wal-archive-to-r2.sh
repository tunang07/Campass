#!/usr/bin/env sh
# ==============================================================================
# CamPass v6.0 — 5-Minute Continuous WAL PITR Archiver ($0 Cloudflare R2 / OCI S3)
# Invoked by PostgreSQL 16 `archive_command = '/usr/local/bin/wal-archive-to-r2.sh %p %f'`
# (`archive_timeout = 300` -> RPO < 5 minutes!).
# Compresses 16MB WAL segment + encrypts via `CAMPASS_BK_V2` AES-256-GCM 64KB frames
# + streams directly to Cloudflare R2 (1,000,000 Class A PUTs/month Free Tier).
# ==============================================================================
set -eu

WAL_FULL_PATH="${1:?Missing WAL %p path}"
WAL_FILENAME="${2:?Missing WAL %f filename}"

if [ -z "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  echo "[WAL-PITR] BACKUP_ENCRYPTION_KEY is required" >&2
  exit 1
fi

TMP_WAL_CBK2="/tmp/${WAL_FILENAME}.gz.cbk2"
trap 'rm -f "${TMP_WAL_CBK2}"' EXIT

gzip -c "${WAL_FULL_PATH}" | node /app/scripts/lib/authenticated-backup-stream.mjs encrypt "${TMP_WAL_CBK2}" "PGWAL"

DATE_PREFIX="$(date -u +%Y-%m-%d)"
OBJECT_KEY="wal-pitr/${DATE_PREFIX}/${WAL_FILENAME}.gz.cbk2"

# Route WAL segments to Cloudflare R2 Free Tier (1M PUTs/month) when configured, else OCI Backup Bucket
if [ -n "${R2_S3_ENDPOINT:-}" ] && [ -n "${R2_S3_BUCKET:-}" ]; then
  OCI_S3_ENDPOINT="${R2_S3_ENDPOINT}" \
  OCI_S3_REGION="auto" \
  OCI_S3_BACKUP_BUCKET="${R2_S3_BUCKET}" \
  OCI_S3_ACCESS_KEY_ID="${R2_S3_ACCESS_KEY_ID}" \
  OCI_S3_SECRET_ACCESS_KEY="${R2_S3_SECRET_ACCESS_KEY}" \
  node /app/deploy/oracle/oci-s3-upload.mjs "${TMP_WAL_CBK2}" "${OBJECT_KEY}"
else
  node /app/deploy/oracle/oci-s3-upload.mjs "${TMP_WAL_CBK2}" "${OBJECT_KEY}"
fi
