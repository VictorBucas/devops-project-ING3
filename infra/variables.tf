variable "cluster_name" {
  description = "Name of the disposable kind cluster."
  type        = string
  default     = "data-processing-ci"

  validation {
    condition     = can(regex("^[a-z0-9]([-a-z0-9]*[a-z0-9])?$", var.cluster_name))
    error_message = "cluster_name must be a lowercase DNS-compatible name."
  }
}

variable "kind_node_image" {
  description = "Pinned Kubernetes node image used by kind."
  type        = string
  default     = "kindest/node:v1.32.0"
}
