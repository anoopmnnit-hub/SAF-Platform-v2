variable "aws_region" {
  description = "AWS region for all resources"
  type        = string
  default     = "eu-central-1"
}

variable "project_name" {
  description = "Project name for resource naming"
  type        = string
  default     = "saf-platform"
}

variable "environment" {
  description = "Deployment environment (e.g. pilot, production)"
  type        = string
  default     = "pilot"
}

variable "gemini_api_key" {
  description = "Google Gemini API Key"
  type        = string
  sensitive   = true
}

variable "secret_key" {
  description = "JWT Secret Key"
  type        = string
  sensitive   = true
}
