#!/usr/bin/env bash
# ==============================================================================
# CamPass v5.5 — Idempotent Ubuntu 24.04 Bootstrap for Oracle AMD Micro #1
# Specs: VM.Standard.E2.1.Micro (1/8 OCPU, 1 GB RAM, 50 GB Boot Volume — $0 Always Free)
# Role: Independent Uptime Kuma (status.doantunanghy.dpdns.org) + Telegram Probe
# ==============================================================================
set -euo pipefail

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

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg jq ufw fail2ban

# 2 GB swap prevents OOM on 1 GB RAM AMD Micro instances during Docker pulls
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -w vm.swappiness=20
  grep -q 'vm.swappiness' /etc/sysctl.conf || echo 'vm.swappiness=20' >> /etc/sysctl.conf
fi

if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo \
    "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \
    $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-compose-plugin
  systemctl enable --now docker
fi

mkdir -p /etc/campass/certs /opt/campass
chmod 700 /etc/campass /etc/campass/certs

if iptables -L INPUT --line-numbers | grep -q "REJECT.*icmp-host-prohibited"; then
  iptables -D INPUT -j REJECT --reject-with icmp-host-prohibited || true
fi

ufw --force reset
ufw default deny incoming
ufw default allow outgoing
ufw allow proto tcp from "${VCN_CIDR}" to any port 22 comment 'SSH via OCI Bastion / VCN'
ufw allow proto tcp from "${VCN_CIDR}" to any port 80,443 comment 'VCN internal HTTP/HTTPS'
for CF_CIDR in "${CLOUDFLARE_IPV4_CIDRS[@]}"; do
  ufw allow proto tcp from "${CF_CIDR}" to any port 80,443 comment 'Cloudflare Edge IPv4'
done
ufw --force enable
systemctl enable --now fail2ban

echo "AMD Micro Monitor VM ready! Install Cloudflare mTLS certs in /etc/campass/certs/, create /etc/campass/.env.monitor, and run:"
echo "  cd /opt/campass && docker compose -f deploy/oracle/docker-compose.monitor.yml up -d --build"
