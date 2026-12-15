# ==============================================================================
# CamPass v5.1 — Oracle Cloud Infrastructure (OCI) Always Free Terraform Stack
# Compatible with OCI Resource Manager (upload this folder as a .zip stack)
# and local Terraform CLI (>= 1.5).
# ==============================================================================

terraform {
  required_version = ">= 1.5.0"

  required_providers {
    oci = {
      source  = "oracle/oci"
      version = ">= 5.30.0"
    }
  }
}

provider "oci" {
  region = var.region
  # When executed inside OCI Resource Manager, authentication is automatic.
  # For local CLI runs, configure ~/.oci/config or TF_VAR_tenancy_ocid / OCI_CLI_* env vars.
}
