# ==============================================================================
# CamPass v5.5 — Zero-Trust VCN, Public/Private Subnets & Cloudflare-Only SL
# - ZERO 0.0.0.0/0 ingress on ports 80/443 or 22!
# - TCP 80/443 strictly restricted to the 15 official Cloudflare IPv4 CIDRs + VCN 10.0.0.0/16
# - Private Subnet (10.0.2.0/24) uses NAT Gateway + OCI Service Gateway (always-free egress)
# ==============================================================================

data "oci_core_services" "all_oci_services" {
  filter {
    name   = "name"
    values = ["All .* Services In Oracle Services Network"]
    regex  = true
  }
}

locals {
  vcn_cidr                      = "10.0.0.0/16"
  cloudflare_and_vcn_edge_cidrs = toset(concat(var.cloudflare_ipv4_cidrs, [local.vcn_cidr]))
}

resource "oci_core_vcn" "campass_vcn" {
  compartment_id = var.compartment_ocid
  cidr_blocks    = [local.vcn_cidr]
  display_name   = "campass-prod-vcn"
  dns_label      = "campassvcn"
}

resource "oci_core_internet_gateway" "campass_igw" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.campass_vcn.id
  display_name   = "campass-igw"
  enabled        = true
}

resource "oci_core_nat_gateway" "campass_nat_gw" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.campass_vcn.id
  display_name   = "campass-nat-gw"
}

resource "oci_core_service_gateway" "campass_svc_gw" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.campass_vcn.id
  display_name   = "campass-service-gw"

  services {
    service_id = data.oci_core_services.all_oci_services.services[0].id
  }
}

resource "oci_core_route_table" "public_rt" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.campass_vcn.id
  display_name   = "campass-public-rt"

  route_rules {
    destination       = "0.0.0.0/0"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_internet_gateway.campass_igw.id
  }
}

resource "oci_core_route_table" "private_rt" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.campass_vcn.id
  display_name   = "campass-private-rt"

  route_rules {
    destination       = data.oci_core_services.all_oci_services.services[0].cidr_block
    destination_type  = "SERVICE_CIDR_BLOCK"
    network_entity_id = oci_core_service_gateway.campass_svc_gw.id
    description       = "Direct private OCI backbone route to Object Storage, Vault & Email"
  }

  route_rules {
    destination       = "0.0.0.0/0"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_nat_gateway.campass_nat_gw.id
    description       = "Outbound internet egress for GHCR pulls, Supabase, Turnstile & Telegram"
  }
}

# Security List for Public Edge (NLB + Independent AMD Micro Monitor)
# - Strictly allows TCP 80/443 ONLY from the 15 official Cloudflare IPv4 CIDRs + VCN 10.0.0.0/16
# - Restricts SSH (22) strictly to var.admin_cidr_allowlist (default: 10.0.0.0/16 Bastion only)
# - NEVER opens PostgreSQL (5432) or 0.0.0.0/0 HTTP/HTTPS
resource "oci_core_security_list" "public_sl" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.campass_vcn.id
  display_name   = "campass-public-sl"

  egress_security_rules {
    destination = "0.0.0.0/0"
    protocol    = "all"
    stateless   = false
  }

  dynamic "ingress_security_rules" {
    for_each = local.cloudflare_and_vcn_edge_cidrs
    content {
      protocol    = "6" # TCP
      source      = ingress_security_rules.value
      source_type = "CIDR_BLOCK"
      stateless   = false
      description = "HTTP (TCP 80) strictly from Cloudflare IPv4 edge or VCN NLB healthcheck"
      tcp_options {
        min = 80
        max = 80
      }
    }
  }

  dynamic "ingress_security_rules" {
    for_each = local.cloudflare_and_vcn_edge_cidrs
    content {
      protocol    = "6" # TCP
      source      = ingress_security_rules.value
      source_type = "CIDR_BLOCK"
      stateless   = false
      description = "HTTPS (TCP 443) strictly from Cloudflare IPv4 edge (mTLS) or VCN"
      tcp_options {
        min = 443
        max = 443
      }
    }
  }

  # SSH restricted strictly to VCN CIDR / OCI Bastion (never 0.0.0.0/0)
  ingress_security_rules {
    protocol    = "6" # TCP
    source      = var.admin_cidr_allowlist
    source_type = "CIDR_BLOCK"
    stateless   = false
    description = "SSH access strictly from OCI Bastion / VCN CIDR"
    tcp_options {
      min = 22
      max = 22
    }
  }

  # Internal VCN traffic (NLB -> ARM node, Monitor -> internal checks, Bastion)
  ingress_security_rules {
    protocol    = "all"
    source      = local.vcn_cidr
    source_type = "CIDR_BLOCK"
    stateless   = false
    description = "Allow internal VCN communication (NLB, Bastion, internal health)"
  }
}

# Security List for Private Compute & Dedicated DB Subnet (10.0.2.0/24)
# - Accepts NLB-forwarded TCP 80/443 strictly from Cloudflare IPv4 CIDRs + VCN (is_preserve_source=true)
# - Accepts PostgreSQL 5432 and SSH 22 strictly from internal VCN CIDR (10.0.0.0/16)
resource "oci_core_security_list" "private_sl" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.campass_vcn.id
  display_name   = "campass-private-sl"

  egress_security_rules {
    destination = "0.0.0.0/0"
    protocol    = "all"
    stateless   = false
  }

  dynamic "ingress_security_rules" {
    for_each = local.cloudflare_and_vcn_edge_cidrs
    content {
      protocol    = "6" # TCP
      source      = ingress_security_rules.value
      source_type = "CIDR_BLOCK"
      stateless   = false
      description = "NLB-forwarded HTTP (TCP 80) strictly from Cloudflare IPv4 or VCN"
      tcp_options {
        min = 80
        max = 80
      }
    }
  }

  dynamic "ingress_security_rules" {
    for_each = local.cloudflare_and_vcn_edge_cidrs
    content {
      protocol    = "6" # TCP
      source      = ingress_security_rules.value
      source_type = "CIDR_BLOCK"
      stateless   = false
      description = "NLB-forwarded HTTPS (TCP 443) strictly from Cloudflare IPv4 (mTLS) or VCN"
      tcp_options {
        min = 443
        max = 443
      }
    }
  }

  ingress_security_rules {
    protocol    = "6" # TCP
    source      = var.admin_cidr_allowlist
    source_type = "CIDR_BLOCK"
    stateless   = false
    description = "SSH strictly from OCI Bastion / VCN CIDR"
    tcp_options {
      min = 22
      max = 22
    }
  }

  ingress_security_rules {
    protocol    = "6" # TCP
    source      = local.vcn_cidr
    source_type = "CIDR_BLOCK"
    stateless   = false
    description = "PostgreSQL 16 strictly between internal VCN App VM and Private DB VM"
    tcp_options {
      min = 5432
      max = 5432
    }
  }

  ingress_security_rules {
    protocol    = "all"
    source      = local.vcn_cidr
    source_type = "CIDR_BLOCK"
    stateless   = false
    description = "Allow internal VCN communication"
  }
}

resource "oci_core_subnet" "public_subnet" {
  compartment_id             = var.compartment_ocid
  vcn_id                     = oci_core_vcn.campass_vcn.id
  cidr_block                 = "10.0.1.0/24"
  display_name               = "campass-public-subnet"
  dns_label                  = "pubsubnet"
  route_table_id             = oci_core_route_table.public_rt.id
  security_list_ids          = [oci_core_security_list.public_sl.id]
  prohibit_public_ip_on_vnic = false
}

resource "oci_core_subnet" "private_subnet" {
  compartment_id             = var.compartment_ocid
  vcn_id                     = oci_core_vcn.campass_vcn.id
  cidr_block                 = "10.0.2.0/24"
  display_name               = "campass-private-subnet"
  dns_label                  = "privsubnet"
  route_table_id             = oci_core_route_table.private_rt.id
  security_list_ids          = [oci_core_security_list.private_sl.id]
  prohibit_public_ip_on_vnic = true
}

# Reserved Public IPv4 attached to Network Load Balancer (stays static across VM rebuilds)
resource "oci_core_public_ip" "nlb_reserved_ip" {
  compartment_id = var.compartment_ocid
  lifetime       = "RESERVED"
  display_name   = "campass-prod-nlb-ipv4"
}
