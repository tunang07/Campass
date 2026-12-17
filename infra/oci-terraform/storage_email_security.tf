# ==============================================================================
# CamPass v5.1 — Object Storage, Email Delivery, Vault (HSM), Bastion & Alarms
# Exploits 100% of OCI Always Free platform services:
#   - Object Storage (20 GB combined + 50,000 API reqs/mo, fronted by Cloudflare CDN)
#   - Email Delivery (3,000 emails/month w/ DKIM + Approved Sender)
#   - OCI Vault (150 secrets + 20 HSM key versions)
#   - OCI Bastion (zero-trust ephemeral SSH / Postgres port-forwarding)
#   - OCI Monitoring (500M data points + 1,000 ONS alert emails/month)
# ==============================================================================

data "oci_objectstorage_namespace" "ns" {
  compartment_id = var.compartment_ocid
}

# ------------------------------------------------------------------------------
# 1. OCI Object Storage — Media Bucket (CDN Read) & Private Encrypted Backups
# ------------------------------------------------------------------------------
resource "oci_objectstorage_bucket" "campass_media" {
  compartment_id = var.compartment_ocid
  namespace      = data.oci_objectstorage_namespace.ns.namespace
  name           = var.media_bucket_name
  access_type    = "ObjectReadWithoutList"
  storage_tier   = "Standard"
}

resource "oci_objectstorage_bucket" "campass_backups" {
  compartment_id = var.compartment_ocid
  namespace      = data.oci_objectstorage_namespace.ns.namespace
  name           = var.backup_bucket_name
  access_type    = "NoPublicAccess"
  storage_tier   = "Standard"
}

# Grant OCI Object Storage regional service principal permission to run Lifecycle rules
resource "oci_identity_policy" "objectstorage_lifecycle_policy" {
  compartment_id = var.tenancy_ocid
  name           = "campass-objectstorage-lifecycle-policy"
  description    = "Allow OCI Object Storage regional service principal to manage backup bucket lifecycle rules"
  statements = [
    "Allow service objectstorage-${var.region} to manage object-family in tenancy"
  ]
}

# Auto-tier encrypted PostgreSQL dumps > 30 days to Archive and purge > 180 days
# so combined media + backup storage stays comfortably within 20 GB Always Free.
resource "oci_objectstorage_object_lifecycle_policy" "backup_lifecycle" {
  namespace  = data.oci_objectstorage_namespace.ns.namespace
  bucket     = oci_objectstorage_bucket.campass_backups.name
  depends_on = [oci_identity_policy.objectstorage_lifecycle_policy]

  rules {
    name        = "archive-pgdump-after-30-days"
    action      = "ARCHIVE"
    is_enabled  = true
    time_amount = 30
    time_unit   = "DAYS"
    target      = "objects"
    object_name_filter {
      inclusion_prefixes = ["pgdump/", "snapshots/"]
    }
  }

  rules {
    name        = "delete-expired-backups-after-180-days"
    action      = "DELETE"
    is_enabled  = true
    time_amount = 180
    time_unit   = "DAYS"
    target      = "objects"
    object_name_filter {
      inclusion_prefixes = ["pgdump/", "snapshots/"]
    }
  }
}

# ------------------------------------------------------------------------------
# 2. OCI Email Delivery (3,000 Transactional Emails/Month Always Free)
# ------------------------------------------------------------------------------
resource "oci_email_email_domain" "campass_domain" {
  compartment_id = var.compartment_ocid
  name           = var.root_domain
  description    = "CamPass Hanoi commercial transactional email domain (SPF/DKIM/DMARC)"
}

resource "oci_email_dkim" "campass_dkim" {
  email_domain_id = oci_email_email_domain.campass_domain.id
  name            = "campass2026"
  description     = "CamPass DKIM selector for .edu.vn & Gmail inbox deliverability"
}

resource "oci_email_sender" "campass_sender" {
  compartment_id = var.compartment_ocid
  email_address  = var.sender_email
  depends_on     = [oci_email_email_domain.campass_domain]
}

# ------------------------------------------------------------------------------
# 3. OCI Vault & HSM Master Key (150 Secrets, 20 HSM Key Versions Always Free)
# ------------------------------------------------------------------------------
resource "oci_kms_vault" "campass_vault" {
  compartment_id = var.compartment_ocid
  display_name   = "campass-prod-vault"
  vault_type     = "DEFAULT"
}

resource "oci_kms_key" "campass_master_key" {
  compartment_id      = var.compartment_ocid
  display_name        = "campass-env-master-key"
  management_endpoint = oci_kms_vault.campass_vault.management_endpoint
  protection_mode     = "HSM"

  key_shape {
    algorithm = "AES"
    length    = 32 # AES-256
  }
}

# ------------------------------------------------------------------------------
# 4. OCI Bastion (Zero-Trust Ephemeral SSH & Postgres Port-Forwarding — Free)
# ------------------------------------------------------------------------------
resource "oci_bastion_bastion" "campass_bastion" {
  bastion_type                 = "STANDARD"
  compartment_id               = var.compartment_ocid
  name                         = "campass-ops-bastion"
  target_subnet_id             = var.arm_assign_public_ip ? oci_core_subnet.public_subnet.id : oci_core_subnet.private_subnet.id
  client_cidr_block_allow_list = ["0.0.0.0/0"]
  max_session_ttl_in_seconds   = 10800 # 3 hours max ephemeral session
}

# ------------------------------------------------------------------------------
# 5. OCI Monitoring Alarms & ONS Email Alerts (500M metrics + 1,000 emails/mo)
# ------------------------------------------------------------------------------
resource "oci_ons_notification_topic" "campass_alerts" {
  compartment_id = var.compartment_ocid
  name           = "campass-prod-alerts"
  description    = "Production CPU, RAM & health alerts for CamPass Oracle ARM node"
}

resource "oci_ons_subscription" "admin_email_sub" {
  compartment_id = var.compartment_ocid
  topic_id       = oci_ons_notification_topic.campass_alerts.id
  protocol       = "EMAIL"
  endpoint       = var.admin_alert_email
}

resource "oci_monitoring_alarm" "arm_high_cpu" {
  compartment_id        = var.compartment_ocid
  destinations          = [oci_ons_notification_topic.campass_alerts.id]
  display_name          = "CamPass ARM Prod High CPU (>85% for 5m)"
  is_enabled            = true
  metric_compartment_id = var.compartment_ocid
  namespace             = "oci_computeagent"
  severity              = "CRITICAL"
  pending_duration      = "PT5M"
  query                 = "CpuUtilization[1m]{resourceId = \"${oci_core_instance.campass_arm_prod.id}\"}.mean() > 85"
  body                  = "CamPass ARM production node exceeded 85% CPU for 5 minutes. Inspect Caddy/Next.js/PostgreSQL containers."
}

resource "oci_monitoring_alarm" "arm_high_memory" {
  compartment_id        = var.compartment_ocid
  destinations          = [oci_ons_notification_topic.campass_alerts.id]
  display_name          = "CamPass ARM Prod High Memory (>85% for 5m)"
  is_enabled            = true
  metric_compartment_id = var.compartment_ocid
  namespace             = "oci_computeagent"
  severity              = "WARNING"
  pending_duration      = "PT5M"
  query                 = "MemoryUtilization[1m]{resourceId = \"${oci_core_instance.campass_arm_prod.id}\"}.mean() > 85"
  body                  = "CamPass ARM production node exceeded 85% RAM utilization for 5 minutes."
}

# ------------------------------------------------------------------------------
# 6. Zero-Cost PAYG Guardrail — OCI Tenancy Budget Alert ($0.50 Hard Early-Warning)
# ------------------------------------------------------------------------------
resource "oci_budget_budget" "campass_zero_cost_guard" {
  compartment_id = var.tenancy_ocid
  amount         = 1
  reset_period   = "MONTHLY"
  display_name   = "campass-payg-zero-cost-guardrail"
  description    = "Hard $1 monthly guardrail budget with 50% ($0.50) forecast & actual alert to guarantee $0 PAYG Always Free discipline."
  target_type    = "COMPARTMENT"
  targets        = [var.compartment_ocid]
}

resource "oci_budget_alert_rule" "campass_zero_cost_forecast_alert" {
  budget_id      = oci_budget_budget.campass_zero_cost_guard.id
  type           = "FORECAST"
  threshold      = 50
  threshold_type = "PERCENTAGE"
  display_name   = "campass-forecast-50-cents-alert"
  recipients     = var.admin_alert_email
  message        = "ALERT: CamPass OCI PAYG compartment is forecasted to exceed $0.50 this month. Audit volumes (>200GB), unattached reserved IPs, or Object Storage API requests immediately."
}

resource "oci_budget_alert_rule" "campass_zero_cost_actual_alert" {
  budget_id      = oci_budget_budget.campass_zero_cost_guard.id
  type           = "ACTUAL"
  threshold      = 50
  threshold_type = "PERCENTAGE"
  display_name   = "campass-actual-50-cents-alert"
  recipients     = var.admin_alert_email
  message        = "CRITICAL: CamPass OCI PAYG compartment reached $0.50 actual spend. Inspect OCI Cost Analysis immediately."
}
