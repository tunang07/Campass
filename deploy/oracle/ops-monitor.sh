#!/bin/sh
# ==============================================================================
# CamPass v5.1 — External Deep Health Probe (runs on Oracle AMD Micro #1)
# Verifies production web + PostgreSQL 16 alive every 2 minutes and alerts via Telegram.
# Required in /etc/campass/.env.monitor:
#   TARGET_HEALTH_URL=https://campass.doantunanghy.dpdns.org/api/health?deep=1
#   HEALTHCHECK_SECRET=...
#   TELEGRAM_BOT_TOKEN=...
#   TELEGRAM_ADMIN_CHAT_ID=...
# ==============================================================================
set -eu

TARGET_URL="${TARGET_HEALTH_URL:-https://campass.doantunanghy.dpdns.org/api/health?deep=1}"
STATE_FILE="/tmp/campass_monitor_last_state"
PREV_STATE="ok"
[ -f "${STATE_FILE}" ] && PREV_STATE="$(cat "${STATE_FILE}")"

send_alert() {
  MSG="$1"
  if [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_ADMIN_CHAT_ID:-}" ]; then
    curl -fsS -m 8 -X POST "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage" \
      -d "chat_id=${TELEGRAM_ADMIN_CHAT_ID}" \
      --data-urlencode "text=${MSG}" >/dev/null 2>&1 || true
  fi
}

BODY=""
HTTP_CODE="$(curl -sS -m 10 -w "%{http_code}" -o /tmp/health_body.json \
  -H "x-health-secret: ${HEALTHCHECK_SECRET:-}" \
  "${TARGET_URL}" || echo "000")"
[ -f /tmp/health_body.json ] && BODY="$(cat /tmp/health_body.json)"

STATUS="$(printf '%s' "${BODY}" | jq -r '.status // "unknown"' 2>/dev/null || echo "unknown")"
DB_ALIVE="$(printf '%s' "${BODY}" | jq -r '.database.alive // false' 2>/dev/null || echo "false")"
DB_MS="$(printf '%s' "${BODY}" | jq -r '.database.latencyMs // "n/a"' 2>/dev/null || echo "n/a")"

if [ "${HTTP_CODE}" = "200" ] && [ "${STATUS}" = "ok" ] && [ "${DB_ALIVE}" = "true" ]; then
  echo "[$(date -Iseconds)] OK (http=${HTTP_CODE}, db=${DB_MS}ms)"
  if [ "${PREV_STATE}" != "ok" ]; then
    send_alert "✅ [CamPass Oracle] Production RECOVERED (HTTP 200, DB ${DB_MS}ms) — ${TARGET_URL}"
  fi
  echo "ok" > "${STATE_FILE}"
else
  echo "[$(date -Iseconds)] ALERT (http=${HTTP_CODE}, status=${STATUS}, db_alive=${DB_ALIVE})"
  if [ "${PREV_STATE}" = "ok" ]; then
    send_alert "🚨 [CamPass Oracle] Production DEGRADED! HTTP=${HTTP_CODE}, status=${STATUS}, db_alive=${DB_ALIVE} — Check ARM VM immediately."
  fi
  echo "degraded" > "${STATE_FILE}"
fi
