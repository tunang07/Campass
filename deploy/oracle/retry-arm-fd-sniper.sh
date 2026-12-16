#!/usr/bin/env bash
# ==============================================================================
# CamPass v5.1 — Always Free ARM A1.Flex Multi-FD Auto-Retry (0 VND/month)
# Rotates across FAULT-DOMAIN-1, FAULT-DOMAIN-2, FAULT-DOMAIN-3 in ap-singapore-1
# per Oracle Support SR 4-0004548185 guidance.
#
# When a slot opens, automatically:
#   1. Launches 100% Always Free VM.Standard.A1.Flex (2C/12G, fallback 1C/6G)
#   2. Attaches existing 100 GB Postgres Block Volume (`campass-pgdata-vol`)
#   3. Registers Private IP on NLB `campass-prod-nlb` (129.221.231.232, ports 80/443)
#   4. Bootstraps Docker, 4 GB Swap, Postgres mount & UFW via cloud-init
#
# Run inside OCI Cloud Shell (zero API keys needed):
#   curl -fsSL https://raw.githubusercontent.com/tunang07/Campass/main/deploy/oracle/retry-arm-fd-sniper.sh | bash
# ==============================================================================
set -u

COMP="ocid1.tenancy.oc1..aaaaaaaajgwffoyrmh4fu6gmwg53wary7gda3bkx4l3qfob4fc5irze4hnkq"
AD="eGWo:AP-SINGAPORE-1-AD-1"
SUBNET="ocid1.subnet.oc1.ap-singapore-1.aaaaaaaae6mrohas5bwblc3fa6qhf3sx6x54nqjhwxkikdumcvzok356h6xq"
IMG_ARM="ocid1.image.oc1.ap-singapore-1.aaaaaaaai73xqrxlgd7wbw6mym7af4ctzqzarx7wpnsfnfax2erudfmgu7na"
SSH_KEY="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIL95BLwG59vUlEuNEYxDSi1DDiv/K+iW0iZRDpDmzNAs campass-oracle-prod"
VOL_ID="ocid1.volume.oc1.ap-singapore-1.abzwsljrzaywelrzlwdpfqnncvyv233sv5ac3nkdeta7ihbvxzeox22z5exq"
NLB_ID="ocid1.networkloadbalancer.oc1.ap-singapore-1.amaaaaaalkt6gcialqwjxv7qgpgqsmk4onag2gb46askp4ib7qcbtnyhwinq"
INTERVAL_SEC="${1:-90}"

# Skip immediately if campass-arm-prod is already running
EXISTING="$(oci compute instance list --compartment-id "$COMP" --display-name "campass-arm-prod" --lifecycle-state RUNNING --query 'data[0].id' --raw-output 2>/dev/null || true)"
if [ -n "$EXISTING" ] && [ "$EXISTING" != "null" ]; then
  echo "✅ campass-arm-prod is already RUNNING: $EXISTING"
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
iptables -D INPUT -j REJECT --reject-with icmp-host-prohibited 2>/dev/null || true
ufw default deny incoming && ufw default allow outgoing
ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp
ufw --force enable && systemctl enable --now fail2ban
git clone --depth 1 https://github.com/tunang07/Campass.git /opt/campass || true
CLOUDINIT
)"

ROUND=0
while true; do
  ROUND=$((ROUND + 1))
  for CFG in "2:12" "1:6"; do
    OCPU="${CFG%%:*}"
    MEM="${CFG##*:}"
    for FD in FAULT-DOMAIN-1 FAULT-DOMAIN-2 FAULT-DOMAIN-3; do
      echo "[$(date -Iseconds)] Round #${ROUND}: Trying VM.Standard.A1.Flex ${OCPU}C/${MEM}G in ${FD}..."
      OUT="$(oci compute instance launch \
        --compartment-id "$COMP" \
        --availability-domain "$AD" \
        --fault-domain "$FD" \
        --display-name "campass-arm-prod" \
        --shape "VM.Standard.A1.Flex" \
        --shape-config "{\"ocpus\":${OCPU},\"memoryInGBs\":${MEM}}" \
        --subnet-id "$SUBNET" \
        --assign-public-ip true \
        --image-id "$IMG_ARM" \
        --boot-volume-size-in-gbs 50 \
        --metadata "{\"ssh_authorized_keys\":\"${SSH_KEY}\",\"user_data\":\"${USER_DATA_B64}\"}" \
        --agent-config '{"isMonitoringDisabled":false,"isManagementDisabled":false,"pluginsConfig":[{"name":"Bastion","desiredState":"ENABLED"},{"name":"Compute Instance Monitoring","desiredState":"ENABLED"}]}' 2>&1)"
      if [ $? -eq 0 ]; then
        INST_ID="$(echo "$OUT" | jq -r '.data.id')"
        echo "🎉 SUCCESS! Launched Always Free ARM ${OCPU}C/${MEM}G in ${FD}: ${INST_ID}"
        echo "Waiting 30s for VNIC & private IP..."
        sleep 30
        VNIC="$(oci compute instance list-vnics --instance-id "$INST_ID")"
        PUB_IP="$(echo "$VNIC" | jq -r '.data[0]."public-ip"')"
        PRIV_IP="$(echo "$VNIC" | jq -r '.data[0]."private-ip"')"
        echo "Public IP: ${PUB_IP} | Private IP: ${PRIV_IP}"
        oci compute volume-attachment attach-paravirtualized-volume \
          --instance-id "$INST_ID" \
          --volume-id "$VOL_ID" \
          --device /dev/oracleoci/oraclevdb >/dev/null && echo "✅ Attached 100 GB Postgres Block Volume"
        oci nlb backend create --network-load-balancer-id "$NLB_ID" --backend-set-name campass-https-bs --ip-address "$PRIV_IP" --port 443 --weight 1 >/dev/null && echo "✅ Registered NLB :443"
        oci nlb backend create --network-load-balancer-id "$NLB_ID" --backend-set-name campass-http-bs --ip-address "$PRIV_IP" --port 80 --weight 1 >/dev/null && echo "✅ Registered NLB :80"
        echo "✅ Done! Wait 2-3 minutes for cloud-init, then pull secrets from OCI Vault & start Docker Compose."
        exit 0
      fi
      sleep 3
    done
  done
  echo "All FDs full in Round #${ROUND}. Sleeping ${INTERVAL_SEC}s..."
  sleep "$INTERVAL_SEC"
done
