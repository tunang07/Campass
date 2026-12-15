#!/usr/bin/env bash
# ==============================================================================
# CamPass v5.1 — Idempotent Ubuntu 24.04 ARM64 Bootstrap for Oracle Ampere A1
# Specs: VM.Standard.A1.Flex (2 OCPU, 12 GB RAM, 50 GB Boot + 100 GB Block Vol)
# Usage (as root / sudo):
#   sudo bash deploy/oracle/init-arm-vm.sh [/dev/oracleoci/oraclevdb]
# ==============================================================================
set -euo pipefail

PG_BLOCK_DEVICE="${1:-/dev/oracleoci/oraclevdb}"
PG_MOUNT_POINT="/mnt/campass-pgdata"

echo "==> [1/6] Updating Ubuntu packages & installing essentials..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg lsb-release jq ufw fail2ban git

echo "==> [2/6] Configuring 4 GB swap safety buffer..."
if [ ! -f /swapfile ]; then
  fallocate -l 4G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -w vm.swappiness=10
  grep -q 'vm.swappiness' /etc/sysctl.conf || echo 'vm.swappiness=10' >> /etc/sysctl.conf
fi

echo "==> [3/6] Installing Docker Engine & Docker Compose v2 (ARM64)..."
if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo \
    "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \
    $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker
fi

echo "==> [4/6] Mounting 100 GB OCI Block Volume for PostgreSQL 16..."
mkdir -p "${PG_MOUNT_POINT}" /etc/campass/certs /var/backups/campass /opt/campass
chmod 700 /etc/campass /etc/campass/certs /var/backups/campass

if [ -b "${PG_BLOCK_DEVICE}" ]; then
  if ! blkid "${PG_BLOCK_DEVICE}" >/dev/null 2>&1; then
    mkfs.ext4 -F -L campass-pgdata "${PG_BLOCK_DEVICE}"
  fi
  UUID="$(blkid -s UUID -o value "${PG_BLOCK_DEVICE}")"
  if ! grep -q "${UUID}" /etc/fstab; then
    echo "UUID=${UUID} ${PG_MOUNT_POINT} ext4 defaults,_netdev,noatime 0 2" >> /etc/fstab
  fi
  mountpoint -q "${PG_MOUNT_POINT}" || mount "${PG_MOUNT_POINT}"
  echo "    Mounted ${PG_BLOCK_DEVICE} at ${PG_MOUNT_POINT}"
else
  echo "    [WARN] Block volume ${PG_BLOCK_DEVICE} not attached yet; using boot disk ${PG_MOUNT_POINT}."
fi

mkdir -p "${PG_MOUNT_POINT}/pg16"
# postgres:16-alpine uses uid 70 (postgres) inside container
chown -R 70:70 "${PG_MOUNT_POINT}/pg16"
chmod 700 "${PG_MOUNT_POINT}/pg16"

echo "==> [5/6] Hardening OS firewall (allow SSH from VCN/Bastion + HTTP/HTTPS)..."
# Oracle Ubuntu images ship default iptables REJECT rules that block ports 80/443;
# flush legacy netfilter rules cleanly before enabling UFW.
if iptables -L INPUT --line-numbers | grep -q "REJECT.*icmp-host-prohibited"; then
  iptables -D INPUT -j REJECT --reject-with icmp-host-prohibited || true
  if command -v netfilter-persistent >/dev/null 2>&1; then
    netfilter-persistent save || true
  fi
fi

ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp comment 'SSH (restrict at OCI Security List / Bastion)'
ufw allow 80/tcp comment 'HTTP NLB healthcheck & HTTPS redirect'
ufw allow 443/tcp comment 'HTTPS via Cloudflare / NLB'
ufw allow 443/udp comment 'HTTP/3 QUIC'
ufw --force enable
systemctl enable --now fail2ban

echo "==> [6/6] Bootstrap complete!"
echo "Next steps:"
echo "  1. Place Cloudflare Origin Certificate in /etc/campass/certs/origin.pem & origin.key (chmod 600)."
echo "  2. Fetch secrets from OCI Vault: sudo bash /opt/campass/deploy/oracle/fetch-vault-secrets.sh <VAULT_OCID> <COMPARTMENT_OCID>"
echo "  3. Start production stack: cd /opt/campass && docker compose -f deploy/oracle/docker-compose.prod.yml up -d"
echo "  4. Apply migrations: docker compose -f deploy/oracle/docker-compose.prod.yml exec -T web node /app/deploy/oracle/run-migrations.mjs"
