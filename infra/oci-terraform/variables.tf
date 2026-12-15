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
  description = "CIDR allowed to reach SSH (22) on Bastion/VMs. Keep 10.0.0.0/16 to enforce OCI Bastion-only SSH."
}

variable "arm_ocpus" {
  type        = number
  default     = 2
  description = "Ampere A1 OCPU count (2 OCPU = 1,488 OCPU-hrs/month, safely inside 1,500 OCPU-hrs Always Free)."

  validation {
    condition     = var.arm_ocpus >= 1 && var.arm_ocpus <= 2
    error_message = "Keep arm_ocpus <= 2 for 24/7 Always Free operation within 1,500 OCPU-hours/month."
  }
}

variable "arm_memory_gb" {
  type        = number
  default     = 12
  description = "Ampere A1 RAM in GB (12 GB = 8,928 GB-hrs/month, safely inside 9,000 GB-hrs Always Free)."

  validation {
    condition     = var.arm_memory_gb >= 6 && var.arm_memory_gb <= 12
    error_message = "Keep arm_memory_gb <= 12 for 24/7 Always Free operation within 9,000 GB-hours/month."
  }
}

variable "enable_amd_monitor_vm" {
  type        = bool
  default     = false
  description = "Provision separate VM.Standard.E2.1.Micro monitor node. Keep false in Singapore where E2.1.Micro is out of host capacity; Uptime Kuma runs on the 12 GB ARM node behind the same NLB (0 VND/month)."
}

variable "enable_staging_micro_vm" {
  type        = bool
  default     = false
  description = <<EOT
Controls how the 200 GB Always Free Block+Boot Volume quota is allocated:
- false (RECOMMENDED for production):
    ARM Prod Boot (50 GB) + Dedicated Postgres Block Volume (100 GB w/ Backup Policy) + AMD Micro #1 Monitor (50 GB) = 200 GB exact.
- true (3-VM topology with staging):
    ARM Prod Boot (100 GB, Postgres stored on boot disk) + AMD Micro #1 Monitor (50 GB) + AMD Micro #2 Staging (50 GB) = 200 GB exact.
EOT
}

variable "use_trial_amd_fallback" {
  type        = bool
  default     = false
  description = <<EOT
When true, provisions VM.Standard.E4.Flex (covered by $300 Free Trial credits) when
Singapore Always Free ARM/E2.1.Micro pools return Out of host capacity.
Keep false (default) on Pay-As-You-Go / Always Free so both VMs run 0 VND/month forever
(VM.Standard.A1.Flex 2C/12G + VM.Standard.E2.1.Micro + 200 GB exact total Block/Boot volume).
EOT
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
