#!/usr/bin/env bash
# ==============================================================================
# CamPass v5.5 — Always Free ARM A1.Flex Multi-FD Auto-Retry ($0/month PAYG)
# Rotates across FAULT-DOMAIN-1, FAULT-DOMAIN-2, FAULT-DOMAIN-3 in ap-singapore-1.
#
# Supports both:
#   - Model A (1 ARM VM 2 OCPU / 12 GB): OCI_VM_ROLE=all-in-one
#   - Model B (2 ARM VMs 2x 2 OCPU / 12 GB in separate FDs):
#       VM #1: OCI_VM_ROLE=app, OCI_INSTANCE_DISPLAY_NAME=campass-arm-app
#       VM #2: OCI_VM_ROLE=db,  OCI_INSTANCE_DISPLAY_NAME=campass-arm-db,
#              OCI_EXCLUDE_FAULT_DOMAIN=<FD of VM #1>
#
# Configuration:
#   cp deploy/oracle/.env.sniper.example deploy/oracle/.env.sniper
#   chmod 600 deploy/oracle/.env.sniper
#   bash deploy/oracle/retry-arm-fd-sniper.sh
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${SNIPER_ENV_FILE:-${SCRIPT_DIR}/.env.sniper}"

if [ -f "${ENV_FILE}" ]; then
  # shellcheck disable=SC1090
  set -a
  . "${ENV_FILE}"
  set +a
fi

# Strictly require operator-provided OCIDs & SSH key (zero secrets in Git)
COMP="${OCI_COMPARTMENT_OCID:?missing required env var OCI_COMPARTMENT_OCID (copy deploy/oracle/.env.sniper.example to .env.sniper)}"
AD="${OCI_AVAILABILITY_DOMAIN:?missing required env var OCI_AVAILABILITY_DOMAIN}"
SUBNET="${OCI_SUBNET_OCID:?missing required env var OCI_SUBNET_OCID}"
IMG_ARM="${OCI_ARM_IMAGE_OCID:?missing required env var OCI_ARM_IMAGE_OCID}"
SSH_KEY="${OCI_SSH_PUBLIC_KEY:?missing required env var OCI_SSH_PUBLIC_KEY}"

VOL_ID="${OCI_PG_VOLUME_OCID:-}"
NLB_ID="${OCI_NLB_OCID:-}"
VM_ROLE="${OCI_VM_ROLE:-all-in-one}"
DISPLAY_NAME="${OCI_INSTANCE_DISPLAY_NAME:-campass-arm-prod}"
OCPU="${OCI_ARM_OCPUS:-2}"
MEM="${OCI_ARM_MEMORY_GB:-12}"
BOOT_GB="${OCI_BOOT_VOLUME_GB:-50}"
ASSIGN_PUBLIC_IP="${OCI_ASSIGN_PUBLIC_IP:-false}"
INTERVAL_SEC="${1:-${OCI_SNIPER_INTERVAL_SEC:-90}}"
EXCLUDE_FD="${OCI_EXCLUDE_FAULT_DOMAIN:-}"

# Guard against OOM shapes (no 1C/6G fallback) and keep strictly within Always Free cap
if [ "${OCPU}" -lt 2 ] || [ "${MEM}" -lt 12 ]; then
  echo "ERROR: Refusing undersized shape ${OCPU}C/${MEM}G (minimum 2 OCPU / 12 GB RAM required to avoid OOM)." >&2
  exit 1
fi
if [ "${OCPU}" -gt 4 ] || [ "${MEM}" -gt 24 ]; then
  echo "ERROR: Shape ${OCPU}C/${MEM}G exceeds OCI Always Free ARM cap (max 4 OCPU / 24 GB)." >&2
  exit 1
fi

case "${VM_ROLE}" in
  all-in-one|app|db) ;;
  *)
    echo "ERROR: Invalid OCI_VM_ROLE='${VM_ROLE}' (expected: all-in-one | app | db)." >&2
    exit 1
    ;;
esac

# Skip immediately if target instance is already running
EXISTING="$(oci compute instance list \
  --compartment-id "${COMP}" \
  --display-name "${DISPLAY_NAME}" \
  --lifecycle-state RUNNING \
  --query 'data[0].id' \
  --raw-output 2>/dev/null || true)"
if [ -n "${EXISTING}" ] && [ "${EXISTING}" != "null" ]; then
  echo "✅ ${DISPLAY_NAME} is already RUNNING: ${EXISTING}"
  exit 0
fi

USER_DATA_B64="$(base64 -w 0 << 'CLOUDINIT'
#!/usr/bin/env bash
set -euxo pipefail
exec > >(tee /var/log/campass-cloud-init.log) 2>&1
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg lsb-release jq ufw fail2ban git

if [ ! -f /swapfile ]; then
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -w vm.swappiness=10
fi

if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker
  usermod -aG docker ubuntu || true
fi

mkdir -p /mnt/campass-pgdata /etc/campass/certs /var/backups/campass /opt/campass
chmod 700 /etc/campass /etc/campass/certs /var/backups/campass

for i in $(seq 1 24); do [ -b /dev/oracleoci/oraclevdb ] && break; sleep 5; done
if [ -b /dev/oracleoci/oraclevdb ]; then
  blkid /dev/oracleoci/oraclevdb >/dev/null 2>&1 || mkfs.ext4 -F -L campass-pgdata /dev/oracleoci/oraclevdb
  UUID="$(blkid -s UUID -o value /dev/oracleoci/oraclevdb)"
  grep -q "$UUID" /etc/fstab || echo "UUID=$UUID /mnt/campass-pgdata ext4 defaults,_netdev,noatime 0 2" >> /etc/fstab
  mountpoint -q /mnt/campass-pgdata || mount /mnt/campass-pgdata
fi
mkdir -p /mnt/campass-pgdata/pg16 && chown -R 70:70 /mnt/campass-pgdata/pg16 && chmod 700 /mnt/campass-pgdata/pg16

# Zero-Trust UFW: allow SSH & internal DB strictly from VCN (10.0.0.0/16),
# and HTTP/HTTPS strictly from official Cloudflare IPv4 CIDRs + VCN (never 0.0.0.0/0).
iptables -D INPUT -j REJECT --reject-with icmp-host-prohibited 2>/dev/null || true
ufw --force reset
ufw default deny incoming
ufw default allow outgoing
ufw allow proto tcp from 10.0.0.0/16 to any port 22 comment 'SSH via OCI Bastion/VCN'
ufw allow proto tcp from 10.0.0.0/16 to any port 80,443,5432 comment 'VCN NLB & internal DB'
for CF_CIDR in \
  173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 \
  141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 \
  197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 \
  104.24.0.0/14 172.64.0.0/13 131.0.72.0/22; do
  ufw allow proto tcp from "${CF_CIDR}" to any port 80,443 comment 'Cloudflare Edge IPv4'
done
ufw --force enable
systemctl enable --now fail2ban

git clone --depth 1 https://github.com/tunang07/Campass.git /opt/campass || true
CLOUDINIT
)"

ROUND=0
while true; do
  ROUND=$((ROUND + 1))
  for FD in FAULT-DOMAIN-1 FAULT-DOMAIN-2 FAULT-DOMAIN-3; do
    if [ -n "${EXCLUDE_FD}" ] && [ "${FD}" = "${EXCLUDE_FD}" ]; then
      continue
    fi
    echo "[$(date -Iseconds)] Round #${ROUND}: Trying VM.Standard.A1.Flex ${OCPU}C/${MEM}G (${VM_ROLE}) in ${FD}..."
    set +e
    OUT="$(oci compute instance launch \
      --compartment-id "${COMP}" \
      --availability-domain "${AD}" \
      --fault-domain "${FD}" \
      --display-name "${DISPLAY_NAME}" \
      --shape "VM.Standard.A1.Flex" \
      --shape-config "{\"ocpus\":${OCPU},\"memoryInGBs\":${MEM}}" \
      --subnet-id "${SUBNET}" \
      --assign-public-ip "${ASSIGN_PUBLIC_IP}" \
      --image-id "${IMG_ARM}" \
      --boot-volume-size-in-gbs "${BOOT_GB}" \
      --metadata "{\"ssh_authorized_keys\":\"${SSH_KEY}\",\"user_data\":\"${USER_DATA_B64}\"}" \
      --agent-config '{"isMonitoringDisabled":false,"isManagementDisabled":false,"pluginsConfig":[{"name":"Bastion","desiredState":"ENABLED"},{"name":"Compute Instance Monitoring","desiredState":"ENABLED"}]}' 2>&1)"
    RC=$?
    set -e
    if [ "${RC}" -eq 0 ]; then
      INST_ID="$(printf '%s' "${OUT}" | jq -r '.data.id')"
      echo "🎉 SUCCESS! Launched Always Free ARM ${OCPU}C/${MEM}G (${VM_ROLE}) in ${FD}: ${INST_ID}"
      echo "Waiting 30s for VNIC & private IP..."
      sleep 30
      VNIC="$(oci compute instance list-vnics --instance-id "${INST_ID}")"
      PRIV_IP="$(printf '%s' "${VNIC}" | jq -r '.data[0]."private-ip"')"
      echo "Private IP: ${PRIV_IP} | Fault Domain: ${FD}"

      if [ -n "${VOL_ID}" ] && { [ "${VM_ROLE}" = "all-in-one" ] || [ "${VM_ROLE}" = "db" ]; }; then
        oci compute volume-attachment attach-paravirtualized-volume \
          --instance-id "${INST_ID}" \
          --volume-id "${VOL_ID}" \
          --device /dev/oracleoci/oraclevdb >/dev/null && echo "✅ Attached Postgres Block Volume"
      fi

      if [ -n "${NLB_ID}" ] && { [ "${VM_ROLE}" = "all-in-one" ] || [ "${VM_ROLE}" = "app" ]; }; then
        oci nlb backend create --network-load-balancer-id "${NLB_ID}" --backend-set-name campass-https-bs --ip-address "${PRIV_IP}" --port 443 --weight 1 >/dev/null && echo "✅ Registered NLB :443"
        oci nlb backend create --network-load-balancer-id "${NLB_ID}" --backend-set-name campass-http-bs --ip-address "${PRIV_IP}" --port 80 --weight 1 >/dev/null && echo "✅ Registered NLB :80"
      fi

      echo "✅ Done! Connect via OCI Bastion, install Cloudflare mTLS certs, pull Vault secrets, and start Docker Compose."
      exit 0
    fi
    sleep 3
  done
  echo "All target FDs full in Round #${ROUND}. Sleeping ${INTERVAL_SEC}s..."
  sleep "${INTERVAL_SEC}"
done
