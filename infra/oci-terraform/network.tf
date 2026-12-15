# ==============================================================================
# CamPass v5.1 — VCN, Subnets & Zero-Trust Security Lists (OCI Always Free)
# Uses 1 of 2 Always Free VCNs; 10 TB/month outbound bandwidth included.
# ==============================================================================

resource "oci_core_vcn" "campass_vcn" {
  compartment_id = var.compartment_ocid
  cidr_blocks    = ["10.0.0.0/16"]
  display_name   = "campass-prod-vcn"
  dns_label      = "campassvcn"
}

resource "oci_core_internet_gateway" "campass_igw" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.campass_vcn.id
  display_name   = "campass-igw"
  enabled        = true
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

# Security List for Public Edge (NLB + ARM Web + AMD Monitor)
# - Allows TCP 80/443 and UDP 443 (HTTP/3 QUIC) for Cloudflare/HTTPS edge traffic
# - Restricts SSH (22) strictly to var.admin_cidr_allowlist (default: VCN/OCI Bastion only!)
# - NEVER opens PostgreSQL (5432) externally
resource "oci_core_security_list" "public_sl" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.campass_vcn.id
  display_name   = "campass-public-sl"

  egress_security_rules {
    destination = "0.0.0.0/0"
    protocol    = "all"
    stateless   = false
  }

  # HTTP (NLB healthcheck + automatic 308 redirect to HTTPS)
  ingress_security_rules {
    protocol    = "6" # TCP
    source      = "0.0.0.0/0"
    source_type = "CIDR_BLOCK"
    stateless   = false
    description = "HTTP ingress for Cloudflare & NLB health probe"
    tcp_options {
      min = 80
      max = 80
    }
  }

  # HTTPS (TCP 443)
  ingress_security_rules {
    protocol    = "6" # TCP
    source      = "0.0.0.0/0"
    source_type = "CIDR_BLOCK"
    stateless   = false
    description = "HTTPS ingress (Cloudflare Full Strict -> Caddy)"
    tcp_options {
      min = 443
      max = 443
    }
  }

  # HTTP/3 QUIC (UDP 443)
  ingress_security_rules {
    protocol    = "17" # UDP
    source      = "0.0.0.0/0"
    source_type = "CIDR_BLOCK"
    stateless   = false
    description = "HTTP/3 QUIC ingress"
    udp_options {
      min = 443
      max = 443
    }
  }

  # SSH restricted to VCN CIDR / OCI Bastion (never 0.0.0.0/0 by default)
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
    source      = "10.0.0.0/16"
    source_type = "CIDR_BLOCK"
    stateless   = false
    description = "Allow internal VCN communication (NLB, Bastion, internal health)"
  }

  # Path MTU Discovery ICMP
  ingress_security_rules {
    protocol    = "1" # ICMP
    source      = "0.0.0.0/0"
    source_type = "CIDR_BLOCK"
    stateless   = false
    icmp_options {
      type = 3
      code = 4
    }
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

# Reserved Public IPv4 attached to Network Load Balancer (stays static across VM rebuilds!)
resource "oci_core_public_ip" "nlb_reserved_ip" {
  compartment_id = var.compartment_ocid
  lifetime       = "RESERVED"
  display_name   = "campass-prod-nlb-ipv4"
}
