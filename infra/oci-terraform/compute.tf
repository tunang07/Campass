# ==============================================================================
# CamPass v5.1 — Compute (ARM64 + AMD Micro), Block Volume & Network Load Balancer
# Strictly fits inside OCI Always Free quotas:
#   - ARM A1.Flex: 2 OCPU / 12 GB RAM (1,488 OCPU-hrs & 8,928 GB-hrs/mo)
#   - AMD E2.1.Micro: 1 Monitor VM (+ optional 2nd Staging VM)
#   - Block + Boot Volumes: EXACTLY 200 GB total (zero overage charges)
#   - Network Load Balancer (L4 full line-rate, NO 10 Mbps Flexible LB bottleneck)
# ==============================================================================

data "oci_identity_availability_domains" "ads" {
  compartment_id = var.tenancy_ocid
}

data "oci_core_images" "ubuntu_arm64" {
  compartment_id           = var.compartment_ocid
  operating_system         = "Canonical Ubuntu"
  operating_system_version = "24.04"
  shape                    = "VM.Standard.A1.Flex"
  sort_by                  = "TIMECREATED"
  sort_order               = "DESC"
}

data "oci_core_images" "ubuntu_amd64" {
  compartment_id           = var.compartment_ocid
  operating_system         = "Canonical Ubuntu"
  operating_system_version = "24.04"
  shape                    = var.use_trial_amd_fallback ? "VM.Standard.E4.Flex" : "VM.Standard.E2.1.Micro"
  sort_by                  = "TIMECREATED"
  sort_order               = "DESC"
}

locals {
  target_ad        = data.oci_identity_availability_domains.ads.availability_domains[var.availability_domain_index].name
  arm_boot_size_gb = var.enable_staging_micro_vm ? 100 : 50
  prod_shape       = var.use_trial_amd_fallback ? "VM.Standard.E4.Flex" : "VM.Standard.A1.Flex"
  prod_image_id    = var.use_trial_amd_fallback ? data.oci_core_images.ubuntu_amd64.images[0].id : data.oci_core_images.ubuntu_arm64.images[0].id
  monitor_shape    = var.use_trial_amd_fallback ? "VM.Standard.E4.Flex" : "VM.Standard.E2.1.Micro"
}

# ------------------------------------------------------------------------------
# 1. Primary Production Node — ARM A1.Flex (Always Free) or E4.Flex (Trial fallback)
# Runs: Next.js 16.5 Standalone + PostgreSQL 16 + Caddy 2 + Outbox/Backup Cron
# ------------------------------------------------------------------------------
resource "oci_core_instance" "campass_arm_prod" {
  availability_domain = local.target_ad
  compartment_id      = var.compartment_ocid
  display_name        = "campass-arm-prod"
  shape               = local.prod_shape

  shape_config {
    ocpus         = var.use_trial_amd_fallback ? 1 : var.arm_ocpus
    memory_in_gbs = var.arm_memory_gb
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.public_subnet.id
    assign_public_ip = true
    hostname_label   = "campass-prod"
  }

  source_details {
    source_type             = "image"
    source_id               = local.prod_image_id
    boot_volume_size_in_gbs = local.arm_boot_size_gb
  }

  agent_config {
    is_monitoring_disabled = false
    is_management_disabled = false
    plugins_config {
      name          = "Bastion"
      desired_state = "ENABLED"
    }
    plugins_config {
      name          = "Compute Instance Monitoring"
      desired_state = "ENABLED"
    }
  }

  metadata = {
    ssh_authorized_keys = var.ssh_public_key
    user_data = base64encode(<<-EOT
      #!/usr/bin/env bash
      set -euxo pipefail
      exec > >(tee /var/log/campass-cloud-init.log) 2>&1
      export DEBIAN_FRONTEND=noninteractive
      apt-get update -qq
      apt-get install -y -qq ca-certificates curl gnupg lsb-release jq ufw fail2ban git

      # 1. 4 GB Swap safety buffer
      if [ ! -f /swapfile ]; then
        fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
        grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
        sysctl -w vm.swappiness=10
      fi

      # 2. Docker Engine + Compose v2 (ARM64)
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

      # 3. Mount dedicated 100 GB OCI Block Volume for PostgreSQL 16
      mkdir -p /mnt/campass-pgdata /etc/campass/certs /var/backups/campass /opt/campass
      chmod 700 /etc/campass /etc/campass/certs /var/backups/campass
      for i in $(seq 1 18); do
        [ -b /dev/oracleoci/oraclevdb ] && break
        sleep 5
      done
      if [ -b /dev/oracleoci/oraclevdb ]; then
        blkid /dev/oracleoci/oraclevdb >/dev/null 2>&1 || mkfs.ext4 -F -L campass-pgdata /dev/oracleoci/oraclevdb
        UUID="$(blkid -s UUID -o value /dev/oracleoci/oraclevdb)"
        grep -q "$UUID" /etc/fstab || echo "UUID=$UUID /mnt/campass-pgdata ext4 defaults,_netdev,noatime 0 2" >> /etc/fstab
        mountpoint -q /mnt/campass-pgdata || mount /mnt/campass-pgdata
      fi
      mkdir -p /mnt/campass-pgdata/pg16 && chown -R 70:70 /mnt/campass-pgdata/pg16 && chmod 700 /mnt/campass-pgdata/pg16

      # 4. Harden OS Firewall (clear Oracle default REJECT rule blocking 80/443)
      iptables -D INPUT -j REJECT --reject-with icmp-host-prohibited 2>/dev/null || true
      ufw default deny incoming && ufw default allow outgoing
      ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp
      ufw --force enable && systemctl enable --now fail2ban

      # 5. Best-effort clone if repo is public
      git clone --depth 1 https://github.com/tunang07/Campass.git /opt/campass || true
    EOT
    )
  }
}

# Dedicated 100 GB Block Volume for PostgreSQL 16 data (when staging micro VM is disabled)
# Keeps total storage = 50 GB (ARM boot) + 100 GB (PG data) + 50 GB (Monitor boot) = 200 GB exact!
resource "oci_core_volume" "campass_pg_volume" {
  count               = var.enable_staging_micro_vm ? 0 : 1
  availability_domain = local.target_ad
  compartment_id      = var.compartment_ocid
  display_name        = "campass-pgdata-vol"
  size_in_gbs         = 100
  vpus_per_gb         = 10 # Balanced performance (Always Free eligible)
}

resource "oci_core_volume_attachment" "campass_pg_attach" {
  count           = var.enable_staging_micro_vm ? 0 : 1
  attachment_type = "paravirtualized"
  instance_id     = oci_core_instance.campass_arm_prod.id
  volume_id       = oci_core_volume.campass_pg_volume[0].id
  device          = "/dev/oracleoci/oraclevdb"
}

# Always Free Block Volume Backup Policy (uses <= 4 rolling weekly backups out of 5 free!)
resource "oci_core_volume_backup_policy" "campass_pg_backup_policy" {
  count          = var.enable_staging_micro_vm ? 0 : 1
  compartment_id = var.compartment_ocid
  display_name   = "campass-pg-weekly-always-free"

  schedules {
    backup_type       = "INCREMENTAL"
    period            = "ONE_WEEK"
    day_of_week       = "SUNDAY"
    hour_of_day       = 3
    offset_type       = "STRUCTURED"
    retention_seconds = 2419200 # 28 days (max 4 backups -> stays inside 5-backup Always Free cap)
    time_zone         = "REGIONAL_DATA_CENTER_TIME"
  }
}

resource "oci_core_volume_backup_policy_assignment" "campass_pg_policy_assign" {
  count     = var.enable_staging_micro_vm ? 0 : 1
  asset_id  = oci_core_volume.campass_pg_volume[0].id
  policy_id = oci_core_volume_backup_policy.campass_pg_backup_policy[0].id
}

# ------------------------------------------------------------------------------
# 2. Independent Monitoring Node — AMD Micro (Always Free) or E4.Flex 1C/2G (Trial)
# Runs: Uptime Kuma (status.doantunanghy.dpdns.org) + Telegram Deep Probe
# ------------------------------------------------------------------------------
resource "oci_core_instance" "campass_amd_monitor" {
  count               = var.enable_amd_monitor_vm ? 1 : 0
  availability_domain = local.target_ad
  compartment_id      = var.compartment_ocid
  display_name        = "campass-amd-monitor"
  shape               = local.monitor_shape

  dynamic "shape_config" {
    for_each = var.use_trial_amd_fallback ? [1] : []
    content {
      ocpus         = 1
      memory_in_gbs = 2
    }
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.public_subnet.id
    assign_public_ip = true
    hostname_label   = "campass-status"
  }

  source_details {
    source_type             = "image"
    source_id               = data.oci_core_images.ubuntu_amd64.images[0].id
    boot_volume_size_in_gbs = 50
  }

  agent_config {
    is_monitoring_disabled = false
    is_management_disabled = false
    plugins_config {
      name          = "Bastion"
      desired_state = "ENABLED"
    }
  }

  metadata = {
    ssh_authorized_keys = var.ssh_public_key
    user_data = base64encode(<<-EOT
      #!/usr/bin/env bash
      set -euxo pipefail
      exec > >(tee /var/log/campass-cloud-init.log) 2>&1
      export DEBIAN_FRONTEND=noninteractive
      apt-get update -qq
      apt-get install -y -qq ca-certificates curl gnupg jq ufw fail2ban git

      if [ ! -f /swapfile ]; then
        fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
        grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
        sysctl -w vm.swappiness=20
      fi

      if ! command -v docker >/dev/null 2>&1; then
        install -m 0755 -d /etc/apt/keyrings
        curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
        chmod a+r /etc/apt/keyrings/docker.asc
        echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
        apt-get update -qq
        apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-compose-plugin
        systemctl enable --now docker
        usermod -aG docker ubuntu || true
      fi

      mkdir -p /etc/campass/certs /opt/campass && chmod 700 /etc/campass /etc/campass/certs
      iptables -D INPUT -j REJECT --reject-with icmp-host-prohibited 2>/dev/null || true
      ufw default deny incoming && ufw default allow outgoing
      ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp
      ufw --force enable && systemctl enable --now fail2ban

      git clone --depth 1 https://github.com/tunang07/Campass.git /opt/campass || true
    EOT
    )
  }
}

# ------------------------------------------------------------------------------
# 3. Optional Staging / Sandbox Node — AMD Micro #2 (50 GB)
# Enabled only when var.enable_staging_micro_vm = true (keeps total <= 200 GB)
# ------------------------------------------------------------------------------
resource "oci_core_instance" "campass_amd_staging" {
  count               = var.enable_staging_micro_vm ? 1 : 0
  availability_domain = local.target_ad
  compartment_id      = var.compartment_ocid
  display_name        = "campass-amd-staging"
  shape               = "VM.Standard.E2.1.Micro"

  create_vnic_details {
    subnet_id        = oci_core_subnet.public_subnet.id
    assign_public_ip = true
    hostname_label   = "campass-staging"
  }

  source_details {
    source_type             = "image"
    source_id               = data.oci_core_images.ubuntu_amd64.images[0].id
    boot_volume_size_in_gbs = 50
  }

  agent_config {
    plugins_config {
      name          = "Bastion"
      desired_state = "ENABLED"
    }
  }

  metadata = {
    ssh_authorized_keys = var.ssh_public_key
  }
}

# ------------------------------------------------------------------------------
# 4. Oracle Network Load Balancer (L4 Full Line-Rate — Always Free, NO 10 Mbps cap!)
# Decouples Cloudflare DNS A record from VM lifecycle & preserves client source IP.
# ------------------------------------------------------------------------------
resource "oci_network_load_balancer_network_load_balancer" "campass_nlb" {
  compartment_id                 = var.compartment_ocid
  display_name                   = "campass-prod-nlb"
  subnet_id                      = oci_core_subnet.public_subnet.id
  is_private                     = false
  is_preserve_source_destination = false

  reserved_ips {
    id = oci_core_public_ip.nlb_reserved_ip.id
  }
}

resource "oci_network_load_balancer_backend_set" "https_backend_set" {
  network_load_balancer_id = oci_network_load_balancer_network_load_balancer.campass_nlb.id
  name                     = "campass-https-bs"
  policy                   = "FIVE_TUPLE"
  is_preserve_source       = true

  health_checker {
    protocol           = "HTTP"
    port               = 80
    url_path           = "/healthz"
    return_code        = 200
    interval_in_millis = 10000
    timeout_in_millis  = 3000
    retries            = 3
  }
}

resource "oci_network_load_balancer_backend" "arm_https_backend" {
  network_load_balancer_id = oci_network_load_balancer_network_load_balancer.campass_nlb.id
  backend_set_name         = oci_network_load_balancer_backend_set.https_backend_set.name
  port                     = 443
  ip_address               = oci_core_instance.campass_arm_prod.private_ip
  weight                   = 1
}

resource "oci_network_load_balancer_listener" "https_listener" {
  network_load_balancer_id = oci_network_load_balancer_network_load_balancer.campass_nlb.id
  name                     = "campass-https-443"
  default_backend_set_name = oci_network_load_balancer_backend_set.https_backend_set.name
  port                     = 443
  protocol                 = "TCP"
}

resource "oci_network_load_balancer_backend_set" "http_backend_set" {
  network_load_balancer_id = oci_network_load_balancer_network_load_balancer.campass_nlb.id
  name                     = "campass-http-bs"
  policy                   = "FIVE_TUPLE"
  is_preserve_source       = true

  health_checker {
    protocol           = "HTTP"
    port               = 80
    url_path           = "/healthz"
    return_code        = 200
    interval_in_millis = 15000
    timeout_in_millis  = 3000
    retries            = 3
  }
}

resource "oci_network_load_balancer_backend" "arm_http_backend" {
  network_load_balancer_id = oci_network_load_balancer_network_load_balancer.campass_nlb.id
  backend_set_name         = oci_network_load_balancer_backend_set.http_backend_set.name
  port                     = 80
  ip_address               = oci_core_instance.campass_arm_prod.private_ip
  weight                   = 1
}

resource "oci_network_load_balancer_listener" "http_listener" {
  network_load_balancer_id = oci_network_load_balancer_network_load_balancer.campass_nlb.id
  name                     = "campass-http-80"
  default_backend_set_name = oci_network_load_balancer_backend_set.http_backend_set.name
  port                     = 80
  protocol                 = "TCP"
}
