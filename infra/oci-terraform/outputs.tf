output "cloudflare_dns_a_campass_ipv4" {
  description = "Point Cloudflare A record `campass.doantunanghy.dpdns.org` (Proxied) to this static NLB IPv4."
  value       = oci_core_public_ip.nlb_reserved_ip.ip_address
}

output "cloudflare_dns_a_status_ipv4" {
  description = "Point Cloudflare A record `status.doantunanghy.dpdns.org` (Proxied) to this IPv4 (AMD Monitor if enabled, else NLB Reserved IPv4)."
  value       = var.enable_amd_monitor_vm ? oci_core_instance.campass_amd_monitor[0].public_ip : oci_core_public_ip.nlb_reserved_ip.ip_address
}

output "arm_prod_public_ip" {
  description = "Direct Public IPv4 of the ARM Production VM (null/empty by default since assign_public_ip=false)."
  value       = oci_core_instance.campass_arm_prod.public_ip
}

output "arm_prod_instance_ocid" {
  description = "ARM Production VM OCID (used for OCI Bastion sessions & monitoring)."
  value       = oci_core_instance.campass_arm_prod.id
}

output "arm_prod_private_ip" {
  description = "ARM Production VM Private IP inside VCN (target for OCI Bastion)."
  value       = oci_core_instance.campass_arm_prod.private_ip
}

output "arm_db_private_ip" {
  description = "Dedicated Private DB ARM VM Private IP (set as POSTGRES_HOST when enable_dedicated_db_arm_vm=true)."
  value       = var.enable_dedicated_db_arm_vm ? oci_core_instance.campass_arm_db[0].private_ip : null
}

output "object_storage_namespace" {
  description = "OCI Object Storage Namespace."
  value       = data.oci_objectstorage_namespace.ns.namespace
}

output "oci_s3_endpoint" {
  description = "Set this value as OCI_S3_ENDPOINT in .env.production."
  value       = "https://${data.oci_objectstorage_namespace.ns.namespace}.compat.objectstorage.${var.region}.oraclecloud.com"
}

output "oci_media_origin_host" {
  description = "Point Cloudflare CNAME `media.doantunanghy.dpdns.org` (Proxied) to this host + add Transform Rule."
  value       = "objectstorage.${var.region}.oraclecloud.com"
}

output "oci_media_rewrite_path_prefix" {
  description = "Cloudflare URL Rewrite prefix for `media.doantunanghy.dpdns.org` -> OCI Object Storage."
  value       = "/n/${data.oci_objectstorage_namespace.ns.namespace}/b/${oci_objectstorage_bucket.campass_media.name}/o"
}

output "oci_smtp_host" {
  description = "Set this value as OCI_SMTP_HOST in .env.production (port 587 STARTTLS)."
  value       = "smtp.email.${var.region}.oci.oraclecloud.com"
}

output "oci_email_dkim_dns_subdomain" {
  description = "Add this CNAME record name in Cloudflare DNS to activate OCI Email Delivery DKIM."
  value       = oci_email_dkim.campass_dkim.dns_subdomain_name
}

output "oci_email_dkim_cname_target" {
  description = "Set the Cloudflare DKIM CNAME target to this value (DNS Only / Grey Cloud)."
  value       = oci_email_dkim.campass_dkim.cname_record_value
}

output "oci_vault_ocid" {
  description = "OCI Vault OCID for storing `campass-prod-env` secret."
  value       = oci_kms_vault.campass_vault.id
}

output "oci_vault_master_key_ocid" {
  description = "OCI Vault HSM Master Key OCID."
  value       = oci_kms_key.campass_master_key.id
}

output "oci_bastion_ocid" {
  description = "OCI Bastion OCID for zero-trust ephemeral SSH & Postgres tunnels."
  value       = oci_bastion_bastion.campass_bastion.id
}
