#!/usr/bin/env bash
# ==============================================================================
# CamPass v5.1 — Fetch Production Environment File from Oracle Cloud Vault
# Exploits OCI Always Free Vault (150 secrets, 20 HSM key versions) via
# Instance Principal auth (no API keys stored on the VM!).
#
# Usage:
#   sudo bash deploy/oracle/fetch-vault-secrets.sh <SECRET_OCID> [/etc/campass/.env.production]
# ==============================================================================
set -euo pipefail

SECRET_OCID="${1:-${OCI_ENV_SECRET_OCID:-}}"
TARGET_FILE="${2:-/etc/campass/.env.production}"

if [ -z "${SECRET_OCID}" ]; then
  echo "Usage: $0 <OCI_VAULT_SECRET_OCID> [output-env-path]" >&2
  exit 1
fi

if ! command -v oci >/dev/null 2>&1; then
  echo "Installing OCI CLI (required to pull secrets from OCI Vault)..."
  apt-get update -qq && apt-get install -y -qq python3-pip jq
  pip3 install --break-system-packages -q oci-cli
fi

TMP_FILE="$(mktemp)"
trap 'rm -f "${TMP_FILE}"' EXIT

echo "==> Fetching latest secret bundle from OCI Vault (${SECRET_OCID})..."
oci secrets secret-bundle get \
  --auth instance_principal \
  --secret-id "${SECRET_OCID}" \
  --stage CURRENT \
  --query 'data."secret-bundle-content".content' \
  --raw-output | base64 --decode > "${TMP_FILE}"

# Basic sanity check: ensure key production markers exist before replacing live env
if ! grep -q '^DATABASE_URL=' "${TMP_FILE}" || ! grep -q '^ENCRYPTION_KEY_V1_HEX=' "${TMP_FILE}"; then
  echo "[ERROR] Decoded OCI Vault secret does not look like a valid CamPass .env.production file!" >&2
  exit 1
fi

mkdir -p "$(dirname "${TARGET_FILE}")"
install -m 0600 -o root -g root "${TMP_FILE}" "${TARGET_FILE}"
echo "==> Wrote verified secrets to ${TARGET_FILE} (mode 0600)."
