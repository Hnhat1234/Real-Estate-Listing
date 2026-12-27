# Tagging

variable "Project" {
  description = "Project tag applied to every resource"
  type        = string
  default     = "real-estate-listing"
}

variable "Owner" {
  description = "Owner tag applied to every resource"
  type        = string
  default     = "student"
}

# Region

variable "AWS_Region" {
  description = "AWS Region (Learner Lab allows us-east-1 or us-west-2)"
  type        = string
  default     = "ap-southeast-2"
}

# Site / CORS

variable "SiteOrigin" {
  description = "Public site origin used for CORS and email links. Defaults to the CloudFront domain when empty."
  type        = string
  default     = ""
}

# VPC

variable "VPC_name" {
  description = "VPC environment name"
  type        = string
  default     = "real-estate-listing"
}

variable "CIDR_block" {
  description = "VPC CIDR"
  type        = string
  default     = "10.0.0.0/16"
}

variable "Public_Subnet_1_CIDR_Block" {
  description = "Public Subnet 1 CIDR"
  type        = string
  default     = "10.0.0.0/24"
}

variable "Public_Subnet_2_CIDR_Block" {
  description = "Public Subnet 2 CIDR"
  type        = string
  default     = "10.0.1.0/24"
}

variable "Private_Subnet_1_CIDR_Block" {
  description = "Private Subnet 1 CIDR"
  type        = string
  default     = "10.0.10.0/24"
}

variable "Private_Subnet_2_CIDR_Block" {
  description = "Private Subnet 2 CIDR"
  type        = string
  default     = "10.0.11.0/24"
}

# Lambda

variable "Lambda_role_arn" {
  description = "IAM role ARN for Lambdas. Defaults to the Learner Lab LabRole in the current account."
  type        = string
  default     = ""
}

variable "Lambda_private_function_name" {
  description = "Private Lambda Function (API backend + database)"
  type        = string
  default     = "real-estate-listing-database"
}

variable "Lambda_Public_function_name" {
  description = "Public Lambda Function (images, Rekognition, email)"
  type        = string
  default     = "real-estate-listing"
}

variable "Migrate_function_name" {
  description = "Database migration Lambda Function"
  type        = string
  default     = "real-estate-listing-migrate"
}

# RDS

variable "RDS_database_name" {
  description = "RDS Database name"
  type        = string
  default     = "test"
}

variable "RDS_username" {
  description = "RDS master username"
  type        = string
  default     = "postgres"
}

variable "RDS_password" {
  description = "RDS master password supplied through the environment (TF_VAR_RDS_password)"
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.RDS_password) >= 8 && length(var.RDS_password) <= 41
    error_message = "RDS_password must be between 8 and 41 characters."
  }
}

variable "RDS_instance_class" {
  description = "RDS instance class"
  type        = string
  default     = "db.t3.micro"
}

variable "RDS_engine_version" {
  description = "RDS PostgreSQL major version"
  type        = string
  default     = "16"
}

variable "RDS_allocated_storage" {
  description = "RDS allocated storage in GB"
  type        = number
  default     = 20
}

variable "RDS_multi_az" {
  description = "Enable Multi-AZ RDS"
  type        = bool
  default     = false
}

variable "RDS_backup_retention_period" {
  description = "RDS automated backup retention in days"
  type        = number
  default     = 7
}

# S3

variable "S3_website_bucket_name" {
  description = "S3 website bucket"
  type        = string
  default     = "real-estate-listing"
}

variable "S3_image_bucket_name" {
  description = "S3 media/image bucket"
  type        = string
  default     = "real-estate-listing-image"
}

# CloudFront

variable "Cloudfront_name" {
  description = "CloudFront name"
  type        = string
  default     = "real-estate-listing"
}

# API Gateway

variable "API_name" {
  description = "API Gateway HTTP API name"
  type        = string
  default     = "real-estate-listing"
}

variable "API_stage" {
  description = "API Gateway stage name"
  type        = string
  default     = "v1"
}

# Email / Admin secrets

variable "GmailUser" {
  description = "Gmail address used as the SMTP sender"
  type        = string
  default     = ""
}

variable "GmailAppPassword" {
  description = "Gmail app password for SMTP authentication"
  type        = string
  sensitive   = true
  default     = ""
}

variable "AdminPassword" {
  description = "Password for the initial admin account created by the migrate Lambda"
  type        = string
  sensitive   = true
  default     = ""
}