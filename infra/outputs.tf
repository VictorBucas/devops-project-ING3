output "cluster_name" {
  description = "Name of the created kind cluster."
  value       = kind_cluster.ephemeral.name
}

output "cluster_context" {
  description = "kubectl context for the created cluster."
  value       = kind_cluster.ephemeral.context_name
}

output "kubeconfig_path" {
  description = "Path to the generated kubeconfig. Treat it as sensitive."
  value       = local.kubeconfig_path
}

output "namespace" {
  description = "Namespace bootstrapped for the application."
  value       = "data-processing"
}
