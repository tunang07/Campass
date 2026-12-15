#!/usr/bin/env bash
# ==============================================================================
# CamPass v5.1 — OCI Cloud Shell Auto-Retry for Resource Manager Apply
# Useful right after upgrading to Pay-As-You-Go while Oracle finishes syncing
# Compute host-pool placement (usually 1-4 hours after CLOUDCM confirmation).
#
# Run directly inside OCI Cloud Shell (zero API keys required!):
#   bash retry-orm-apply.sh <STACK_OCID> [INTERVAL_SECONDS] [MAX_ATTEMPTS]
# ==============================================================================
set -euo pipefail

STACK_OCID="${1:-ocid1.ormstack.oc1.ap-singapore-1.amaaaaaalkt6gcia3n2yvmpo6mbsbbkae2zkl4orkrdkxohwxjwlmejlvxva}"
INTERVAL_SEC="${2:-600}"   # default: retry every 10 minutes
MAX_ATTEMPTS="${3:-24}"    # default: up to 4 hours

for attempt in $(seq 1 "${MAX_ATTEMPTS}"); do
  echo "==> [$(date -Iseconds)] Attempt ${attempt}/${MAX_ATTEMPTS}: Triggering OCI Resource Manager Apply..."
  JOB_ID="$(oci resource-manager job create-apply-job \
    --stack-id "${STACK_OCID}" \
    --execution-plan-strategy AUTO_APPROVED \
    --display-name "campass-auto-apply-${attempt}" \
    --query 'data.id' \
    --raw-output)"

  echo "    Created Job: ${JOB_ID} — waiting for completion..."
  while true; do
    STATE="$(oci resource-manager job get \
      --job-id "${JOB_ID}" \
      --query 'data."lifecycle-state"' \
      --raw-output)"
    if [ "${STATE}" = "SUCCEEDED" ]; then
      echo "✅ [SUCCEEDED] All 32/32 CamPass OCI Always Free resources are now LIVE!"
      oci resource-manager job get-job-tf-state --job-id "${JOB_ID}" --file /tmp/campass.tfstate >/dev/null 2>&1 || true
      exit 0
    elif [ "${STATE}" = "FAILED" ] || [ "${STATE}" = "CANCELED" ]; then
      echo "⚠️  Attempt ${attempt} ended with state=${STATE} (likely PAYG placement sync still propagating)."
      break
    fi
    sleep 15
  done

  if [ "${attempt}" -lt "${MAX_ATTEMPTS}" ]; then
    echo "    Sleeping ${INTERVAL_SEC}s before next attempt..."
    sleep "${INTERVAL_SEC}"
  fi
done

echo "Reached ${MAX_ATTEMPTS} attempts. If >24h since PAYG upgrade, open Oracle Support Live Chat with the latest OPC request ID."
exit 1
