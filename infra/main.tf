terraform {
  required_version = ">= 1.6.0"

  required_providers {
    kind = {
      source  = "tehcyx/kind"
      version = "= 0.13.0"
    }
  }
}

provider "kind" {}

locals {
  kubeconfig_path    = abspath("${path.module}/.terraform/kubeconfig")
  namespace_manifest = abspath("${path.module}/../k8s/namespace.yaml")
  configmap_manifest = abspath("${path.module}/../k8s/configmap.yaml")
}

resource "kind_cluster" "ephemeral" {
  name            = var.cluster_name
  node_image      = var.kind_node_image
  kubeconfig_path = local.kubeconfig_path
  wait_for_ready  = true
}

resource "terraform_data" "bootstrap" {
  triggers_replace = [
    kind_cluster.ephemeral.id,
    filesha256(local.namespace_manifest),
    filesha256(local.configmap_manifest),
  ]

  provisioner "local-exec" {
    working_dir = path.module
    environment = {
      KUBECONFIG = local.kubeconfig_path
    }
    command = "kubectl --context=${kind_cluster.ephemeral.context_name} apply -f ../k8s/namespace.yaml -f ../k8s/configmap.yaml"
  }
}
