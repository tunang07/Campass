#!/usr/bin/env bash
# ==============================================================================
# CamPass v5.5 — Idempotent Ubuntu 24.04 ARM64 Bootstrap for Oracle Ampere A1
# Specs: VM.Standard.A1.Flex (2 OCPU, 12 GB RAM, 50 GB Boot + Block Volume)
# Supports both 1-VM (`all-in-one`) and 2-VM (`app` / `db`) Always Free topologies.
#
# Usage (as root / sudo):
#   sudo bash deploy/oracle/init-arm-vm.sh [/dev/oracleoci/oraclevdb] [all-in-one|app|db]
# ==============================================================================
set -euo pipefail

PG_BLOCK_DEVICE="${1:-/dev/oracleoci/oraclevdb}"
VM_ROLE="${2:-all-in-one}"
PG_MOUNT_POINT="/mnt/campass-pgdata"
VCN_CIDR="${VCN_CIDR:-10.0.0.0/16}"

CLOUDFLARE_IPV4_CIDRS=(
  173.245.48.0/20
  103.21.244.0/22
  103.22.200.0/22
  103.31.4.0/22
  141.101.64.0/18
  108.162.192.0/18
  190.93.240.0/20
  188.114.96.0/20
  197.234.240.0/22
  198.41.128.0/17
  162.158.0.0/15
  104.16.0.0/13
  104.24.0.0/14
  172.64.0.0/13
  131.0.72.0/22
)

echo "==> [1/6] Updating Ubuntu packages & installing essentials (role=${VM_ROLE})..."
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

echo "==> [4/6] Preparing directories & mounting OCI Block Volume for PostgreSQL 16..."
mkdir -p "${PG_MOUNT_POINT}" /etc/campass/certs /var/backups/campass /opt/campass
chmod 700 /etc/campass /etc/campass/certs /var/backups/campass

if [ "${VM_ROLE}" != "app" ]; then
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
fi

echo "==> [5/6] Hardening OS firewall (Cloudflare 15 IPv4 CIDRs + VCN ${VCN_CIDR} ONLY)..."
# Oracle Ubuntu images ship default iptables REJECT rules that block ports 80/443;
# flush legacy netfilter rules cleanly before enabling UFW.
if iptables -L INPUT --line-numbers | grep -q "REJECT.*icmp-host-prohibited"; then
  iptables -D INPUT -j REJECT --reject-with icmp-host-prohibited || true
  if command -v netfilter-persistent >/dev/null 2>&1; then
    netfilter-persistent save || true
  fi
fi

ufw --force reset
ufw default deny incoming
ufw default allow outgoing

# SSH strictly from Oracle VCN / OCI Bastion (NEVER 0.0.0.0/0)
ufw allow proto tcp from "${VCN_CIDR}" to any port 22 comment 'SSH via OCI Bastion / VCN only'

if [ "${VM_ROLE}" = "db" ]; then
  # Dedicated Private DB node: allow PostgreSQL 5432 strictly from VCN private/app subnet
  ufw allow proto tcp from "${VCN_CIDR}" to any port 5432 comment 'PostgreSQL from VCN App VM only'
else
  # App / All-in-one node: allow HTTP/HTTPS strictly from VCN (NLB healthcheck) + 15 Cloudflare IPv4 CIDRs
  ufw allow proto tcp from "${VCN_CIDR}" to any port 80,443 comment 'OCI NLB healthcheck & VCN internal'
  for CF_CIDR in "${CLOUDFLARE_IPV4_CIDRS[@]}"; do
    ufw allow proto tcp from "${CF_CIDR}" to any port 80,443 comment 'Cloudflare Edge IPv4 HTTP/HTTPS'
  done
fi

ufw --force enable
systemctl enable --now fail2ban

echo "==> [6/6] Bootstrap complete (role=${VM_ROLE})!"
echo "Next steps:"
echo "  1. Install Cloudflare Origin Cert + cloudflare-origin-pull-ca.pem (see deploy/oracle/certs/README.md)."
echo "  2. Pull secrets from OCI Vault: sudo bash /opt/campass/deploy/oracle/fetch-vault-secrets.sh <SECRET_OCID>"
echo "  3. Start production stack: cd /opt/campass && docker compose -f deploy/oracle/docker-compose.prod.yml up -d"
echo "  4. Apply migrations as campass_migrator: docker compose -f deploy/oracle/docker-compose.prod.yml run --rm migrator"
