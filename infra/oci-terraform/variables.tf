variable "tenancy_ocid" {
  type        = string
  description = "OCID of your OCI Tenancy (auto-populated in OCI Resource Manager)."
}

variable "compartment_ocid" {
  type        = string
  description = "OCID of the target Compartment where CamPass resources will be created."
}

variable "region" {
  type        = string
  default     = "ap-singapore-1"
  description = "OCI Home Region (ap-singapore-1 gives lowest latency ~35ms to Hanoi, Vietnam)."
}

variable "availability_domain_index" {
  type        = number
  default     = 0
  description = "Zero-based index of the Availability Domain to launch VMs in."
}

variable "ssh_public_key" {
  type        = string
  description = "SSH public key (ssh-ed25519 ...) injected into Ubuntu VMs."
}

variable "admin_alert_email" {
  type        = string
  default     = "support@doantunanghy.dpdns.org"
  description = "Email address subscribed to OCI Monitoring & ONS alarm notifications (1,000/month free)."
}

variable "root_domain" {
  type        = string
  default     = "doantunanghy.dpdns.org"
  description = "Apex domain registered in Cloudflare & OCI Email Delivery."
}

variable "sender_email" {
  type        = string
  default     = "noreply@doantunanghy.dpdns.org"
  description = "Approved transactional sender address in OCI Email Delivery."
}

variable "admin_cidr_allowlist" {
  type        = string
  default     = "10.0.0.0/16"
  description = "CIDR allowed to reach SSH (22) on VMs. Keep 10.0.0.0/16 to enforce OCI Bastion-only SSH."
}

variable "cloudflare_ipv4_cidrs" {
  type = list(string)
  default = [
    "173.245.48.0/20",
    "103.21.244.0/22",
    "103.22.200.0/22",
    "103.31.4.0/22",
    "141.101.64.0/18",
    "108.162.192.0/18",
    "190.93.240.0/20",
    "188.114.96.0/20",
    "197.234.240.0/22",
    "198.41.128.0/17",
    "162.158.0.0/15",
    "104.16.0.0/13",
    "104.24.0.0/14",
    "172.64.0.0/13",
    "131.0.72.0/22",
  ]
  description = "Official 15 Cloudflare IPv4 edge CIDRs permitted to reach TCP 80/443 on OCI Security Lists."
}

variable "arm_ocpus" {
  type        = number
  default     = 2
  description = "Ampere A1 OCPU count per ARM VM (2 OCPU/VM supports either 1 VM or 2 Split-VMs within 4 OCPU Always Free)."

  validation {
    condition     = var.arm_ocpus >= 2 && var.arm_ocpus <= 4
    error_message = "Keep arm_ocpus between 2 and 4 (never below 2 OCPU to avoid OOM; <= 4 OCPU total Always Free)."
  }
}

variable "arm_memory_gb" {
  type        = number
  default     = 12
  description = "Ampere A1 RAM in GB per ARM VM (12 GB/VM supports either 1 VM or 2 Split-VMs within 24 GB Always Free)."

  validation {
    condition     = var.arm_memory_gb >= 12 && var.arm_memory_gb <= 24
    error_message = "Keep arm_memory_gb between 12 and 24 (never below 12 GB to avoid OOM; <= 24 GB total Always Free)."
  }
}

variable "arm_assign_public_ip" {
  type        = bool
  default     = false
  description = "Whether to assign a direct public IP to the primary ARM VM. Keep false (default) so all ingress strictly passes through Cloudflare -> NLB and egress uses NAT/Service Gateway."
}

variable "enable_dedicated_db_arm_vm" {
  type        = bool
  default     = true
  description = "Provision a 2nd ARM A1.Flex (2 OCPU / 12 GB) in the private subnet (FAULT-DOMAIN-2) dedicated to PostgreSQL 16 (Model B Split-VM: 2x 2C/12G = 4 OCPU / 24 GB & 4x 50 GB = 200 GB Always Free)."
}

variable "enable_amd_monitor_vm" {
  type        = bool
  default     = true
  description = "Provision an independent Always Free VM.Standard.E2.1.Micro monitor node for Uptime Kuma & Telegram deep probes."
}

variable "enable_staging_micro_vm" {
  type        = bool
  default     = false
  description = <<EOT
Controls optional 2nd AMD Micro staging VM within the 200 GB Always Free Block+Boot Volume quota:
- false (RECOMMENDED):
    Model A (1 ARM VM): ARM Boot (50 GB) + Postgres Block Vol (100 GB) + AMD Monitor Boot (50 GB) = 200 GB exact.
    Model B (2 ARM VMs): App ARM Boot (50 GB) + DB ARM Boot (50 GB) + Postgres Block Vol (50 GB) + AMD Monitor Boot (50 GB) = 200 GB exact.
- true:
    ARM Prod Boot (100 GB) + AMD Monitor Boot (50 GB) + AMD Staging Boot (50 GB) = 200 GB exact.
EOT
}

variable "use_trial_amd_fallback" {
  type        = bool
  default     = false
  description = "Keep false (default) on Oracle PAYG Always Free ($0/month forever)."
}

variable "media_bucket_name" {
  type        = string
  default     = "campass-media"
  description = "OCI Object Storage bucket name for WebP listing photos (behind Cloudflare CDN)."
}

variable "backup_bucket_name" {
  type        = string
  default     = "campass-backups"
  description = "Private OCI Object Storage bucket name for encrypted daily PostgreSQL backups."
}
