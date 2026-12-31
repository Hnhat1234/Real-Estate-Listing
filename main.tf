# AWS Provider

terraform {
  required_version = ">= 1.5"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.0"
    }
  }
}

provider "aws" {
  region = var.AWS_Region

  default_tags {
    tags = {
      Project = var.Project
      Owner   = var.Owner
    }
  }
}

data "aws_caller_identity" "current" {}

data "aws_availability_zones" "available" {
  state = "available"
}

locals {
  account_id = data.aws_caller_identity.current.account_id
  azs        = slice(data.aws_availability_zones.available.names, 0, 2)

  site_origin = var.SiteOrigin != "" ? var.SiteOrigin : "https://${aws_cloudfront_distribution.web.domain_name}"

  public_email_env = {
    for key, value in {
      GMAIL_USER         = var.GmailUser
      GMAIL_APP_PASSWORD = var.GmailAppPassword
    } : key => value if value != ""
  }

  admin_env = {
    for key, value in {
      ADMIN_PASSWORD = var.AdminPassword
    } : key => value if value != ""
  }

  public_routes = toset([
    "POST /listings/{id}/images",
    "POST /listings/{id}/images/upload",
    "POST /listings/{id}/images/{imageId}/complete",
    "DELETE /listings/{id}/images/{imageId}",
    "GET /admin/images/{imageId}",
    "PATCH /admin/images/{imageId}/moderation",
    "POST /admin/images/{imageId}/reprocess",
    "POST /emails/send",
  ])
}

# -----------------------------------------------------------------------------
# Network
# -----------------------------------------------------------------------------

resource "aws_vpc" "main" {
  cidr_block           = var.CIDR_block
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = {
    Name = var.VPC_name
  }
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name = "${var.VPC_name}-igw"
  }
}

resource "aws_subnet" "public_1" {
  vpc_id                  = aws_vpc.main.id
  cidr_block              = var.Public_Subnet_1_CIDR_Block
  availability_zone       = local.azs[0]
  map_public_ip_on_launch = true

  tags = {
    Name = "${var.VPC_name}-public-1"
  }
}

resource "aws_subnet" "public_2" {
  vpc_id                  = aws_vpc.main.id
  cidr_block              = var.Public_Subnet_2_CIDR_Block
  availability_zone       = local.azs[1]
  map_public_ip_on_launch = true

  tags = {
    Name = "${var.VPC_name}-public-2"
  }
}

resource "aws_subnet" "private_1" {
  vpc_id            = aws_vpc.main.id
  cidr_block        = var.Private_Subnet_1_CIDR_Block
  availability_zone = local.azs[0]

  tags = {
    Name = "${var.VPC_name}-private-1"
  }
}

resource "aws_subnet" "private_2" {
  vpc_id            = aws_vpc.main.id
  cidr_block        = var.Private_Subnet_2_CIDR_Block
  availability_zone = local.azs[1]

  tags = {
    Name = "${var.VPC_name}-private-2"
  }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name = "${var.VPC_name}-public-rt"
  }
}

resource "aws_route" "public_internet" {
  route_table_id         = aws_route_table.public.id
  destination_cidr_block = "0.0.0.0/0"
  gateway_id             = aws_internet_gateway.main.id
}

resource "aws_route_table" "private" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name = "${var.VPC_name}-private-rt"
  }
}

resource "aws_route_table_association" "public_1" {
  subnet_id      = aws_subnet.public_1.id
  route_table_id = aws_route_table.public.id
}

resource "aws_route_table_association" "public_2" {
  subnet_id      = aws_subnet.public_2.id
  route_table_id = aws_route_table.public.id
}

resource "aws_route_table_association" "private_1" {
  subnet_id      = aws_subnet.private_1.id
  route_table_id = aws_route_table.private.id
}

resource "aws_route_table_association" "private_2" {
  subnet_id      = aws_subnet.private_2.id
  route_table_id = aws_route_table.private.id
}

# The private subnets intentionally have no NAT/Internet route. Lambdas only
# need RDS, and public_lambda runs outside the VPC for S3/Rekognition/SMTP.

# -----------------------------------------------------------------------------
# Security groups
# -----------------------------------------------------------------------------

resource "aws_security_group" "lambda" {
  name        = "${var.VPC_name}-lambda"
  description = "Private Lambda functions in the VPC"
  vpc_id      = aws_vpc.main.id

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "${var.VPC_name}-lambda"
  }
}

resource "aws_security_group" "rds" {
  name        = "${var.VPC_name}-rds"
  description = "RDS PostgreSQL access from the private Lambdas"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port       = 5432
    to_port         = 5432
    protocol        = "tcp"
    security_groups = [aws_security_group.lambda.id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "${var.VPC_name}-rds"
  }
}

# -----------------------------------------------------------------------------
# Data: RDS PostgreSQL + Secrets Manager
# -----------------------------------------------------------------------------

resource "random_password" "jwt_secret" {
  length  = 64
  special = false
}

resource "aws_db_subnet_group" "main" {
  name       = "${var.VPC_name}-private"
  subnet_ids = [aws_subnet.private_1.id, aws_subnet.private_2.id]

  tags = {
    Name = "${var.VPC_name}-db-subnet-group"
  }
}

resource "aws_db_parameter_group" "postgres" {
  name   = "${var.VPC_name}-postgres16"
  family = "postgres16"

  parameter {
    name         = "shared_preload_libraries"
    value        = "pg_stat_statements"
    apply_method = "pending-reboot"
  }

  parameter {
    name         = "rds.force_ssl"
    value        = "1"
    apply_method = "immediate"
  }

  tags = {
    Name = "${var.VPC_name}-postgres16"
  }
}

resource "aws_db_instance" "postgres" {
  identifier     = "${var.VPC_name}-postgres"
  engine         = "postgres"
  engine_version = var.RDS_engine_version
  instance_class = var.RDS_instance_class

  allocated_storage = var.RDS_allocated_storage
  storage_type      = "gp3"
  storage_encrypted = true

  db_name  = var.RDS_database_name
  username = var.RDS_username
  password = var.RDS_password
  port     = 5432

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.rds.id]
  parameter_group_name   = aws_db_parameter_group.postgres.name

  publicly_accessible = false
  multi_az            = var.RDS_multi_az

  backup_retention_period = var.RDS_backup_retention_period
  backup_window           = "03:00-04:00"
  maintenance_window      = "sun:04:00-sun:05:00"

  auto_minor_version_upgrade = false
  copy_tags_to_snapshot      = true
  apply_immediately          = true
  skip_final_snapshot        = true
  deletion_protection        = false

  tags = {
    Name = "${var.VPC_name}-postgres"
  }
}

resource "aws_secretsmanager_secret" "db_credentials" {
  name                    = "${var.VPC_name}/db-credentials"
  recovery_window_in_days = 0

  tags = {
    Name = "${var.VPC_name}-db-credentials"
  }
}

resource "aws_secretsmanager_secret_version" "db_credentials" {
  secret_id = aws_secretsmanager_secret.db_credentials.id
  secret_string = jsonencode({
    engine   = "postgres"
    host     = aws_db_instance.postgres.address
    port     = 5432
    dbname   = var.RDS_database_name
    username = var.RDS_username
    password = var.RDS_password
  })
}

resource "aws_secretsmanager_secret" "jwt_signing_key" {
  name                    = "${var.VPC_name}/jwt-signing-key"
  recovery_window_in_days = 0

  tags = {
    Name = "${var.VPC_name}-jwt-signing-key"
  }
}

resource "aws_secretsmanager_secret_version" "jwt_signing_key" {
  secret_id = aws_secretsmanager_secret.jwt_signing_key.id
  secret_string = jsonencode({
    AUTH_JWT_SECRET = random_password.jwt_secret.result
    kid             = "2026-12"
  })
}

# -----------------------------------------------------------------------------
# Storage: S3 web + media buckets
# -----------------------------------------------------------------------------

resource "aws_s3_bucket" "web" {
  bucket        = var.S3_website_bucket_name
  force_destroy = true

  tags = {
    Name = var.S3_website_bucket_name
  }
}

resource "aws_s3_bucket_versioning" "web" {
  bucket = aws_s3_bucket.web.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_public_access_block" "web" {
  bucket                  = aws_s3_bucket.web.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "web" {
  bucket = aws_s3_bucket.web.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket" "media" {
  bucket        = var.S3_image_bucket_name
  force_destroy = true

  tags = {
    Name = var.S3_image_bucket_name
  }
}

resource "aws_s3_bucket_versioning" "media" {
  bucket = aws_s3_bucket.media.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_public_access_block" "media" {
  bucket                  = aws_s3_bucket.media.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "media" {
  bucket = aws_s3_bucket.media.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "media" {
  bucket = aws_s3_bucket.media.id

  rule {
    id     = "archive-to-ia"
    status = "Enabled"

    filter {}

    transition {
      days          = 90
      storage_class = "STANDARD_IA"
    }

    noncurrent_version_expiration {
      noncurrent_days = 30
    }
  }
}

resource "aws_s3_bucket_cors_configuration" "media" {
  bucket = aws_s3_bucket.media.id

  cors_rule {
    allowed_headers = ["Content-Type", "Authorization"]
    allowed_methods = ["PUT", "GET", "HEAD"]
    allowed_origins = [local.site_origin]
    expose_headers  = ["ETag"]
    max_age_seconds = 3000
  }
}

# -----------------------------------------------------------------------------
# Lambda packages + CloudWatch log groups
# -----------------------------------------------------------------------------

# Requires dependencies to be installed first:
#   (cd backend && npm ci --omit=dev)
#   (cd public_lambda && npm ci --omit=dev)
data "archive_file" "backend" {
  type        = "zip"
  source_dir  = "${path.module}/backend"
  output_path = "${path.module}/.build/backend.zip"
  excludes    = ["test", ".commandcode", ".env", ".gitignore", ".gitkeep"]
}

data "archive_file" "public_lambda" {
  type        = "zip"
  source_dir  = "${path.module}/public_lambda"
  output_path = "${path.module}/.build/public_lambda.zip"
  excludes    = [".gitkeep"]
}

resource "aws_cloudwatch_log_group" "backend" {
  name              = "/aws/lambda/${var.Lambda_private_function_name}"
  retention_in_days = 30
}

resource "aws_cloudwatch_log_group" "public_worker" {
  name              = "/aws/lambda/${var.Lambda_Public_function_name}"
  retention_in_days = 30
}

resource "aws_cloudwatch_log_group" "migrate" {
  name              = "/aws/lambda/${var.Migrate_function_name}"
  retention_in_days = 30
}

# -----------------------------------------------------------------------------
# IAM execution roles (one dedicated, least-privilege role per Lambda)
# -----------------------------------------------------------------------------

data "aws_iam_policy_document" "lambda_assume_role" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

# Private API backend: logs, X-Ray, and VPC ENI management. It reaches RDS over
# the VPC with credentials from the environment and defers S3/Rekognition work
# to the public worker, so it needs no S3, Rekognition, or Lambda invoke
# permissions.
resource "aws_iam_role" "backend" {
  name               = "${var.VPC_name}-backend-lambda"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume_role.json

  tags = {
    Name = "${var.VPC_name}-backend-lambda"
  }
}

data "aws_iam_policy_document" "backend" {
  statement {
    sid       = "CloudWatchLogs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.backend.arn}:*"]
  }

  statement {
    sid       = "XRayTracing"
    actions   = ["xray:PutTraceSegments", "xray:PutTelemetryRecords"]
    resources = ["*"]
  }

  statement {
    sid = "VpcNetworkInterfaces"
    actions = [
      "ec2:CreateNetworkInterface",
      "ec2:DescribeNetworkInterfaces",
      "ec2:DeleteNetworkInterface",
      "ec2:AssignPrivateIpAddresses",
      "ec2:UnassignPrivateIpAddresses",
    ]
    resources = ["*"]
  }
}

resource "aws_iam_role_policy" "backend" {
  name   = "${var.VPC_name}-backend-lambda"
  role   = aws_iam_role.backend.id
  policy = data.aws_iam_policy_document.backend.json
}

# Public worker: reads/writes/deletes media objects under listings/*, calls
# Rekognition, invokes the backend and itself, logs, and traces with X-Ray.
resource "aws_iam_role" "public_worker" {
  name               = "${var.VPC_name}-public-worker-lambda"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume_role.json

  tags = {
    Name = "${var.VPC_name}-public-worker-lambda"
  }
}

data "aws_iam_policy_document" "public_worker" {
  statement {
    sid       = "CloudWatchLogs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.public_worker.arn}:*"]
  }

  statement {
    sid       = "XRayTracing"
    actions   = ["xray:PutTraceSegments", "xray:PutTelemetryRecords"]
    resources = ["*"]
  }

  statement {
    sid = "MediaBucketObjects"
    actions = [
      "s3:GetObject",
      "s3:GetObjectVersion",
      "s3:PutObject",
      "s3:DeleteObject",
    ]
    resources = ["${aws_s3_bucket.media.arn}/listings/*"]
  }

  statement {
    sid = "RekognitionImageAnalysis"
    actions = [
      "rekognition:DetectLabels",
      "rekognition:DetectModerationLabels",
    ]
    resources = ["*"]
  }

  statement {
    sid     = "InvokeBackendAndSelf"
    actions = ["lambda:InvokeFunction"]
    resources = [
      aws_lambda_function.backend.arn,
      aws_lambda_function.public_worker.arn,
    ]
  }
}

resource "aws_iam_role_policy" "public_worker" {
  name   = "${var.VPC_name}-public-worker-lambda"
  role   = aws_iam_role.public_worker.id
  policy = data.aws_iam_policy_document.public_worker.json
}

# Database migration Lambda: logs, X-Ray, and VPC ENI management (RDS access is
# network/credentials).
resource "aws_iam_role" "migrate" {
  name               = "${var.VPC_name}-migrate-lambda"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume_role.json

  tags = {
    Name = "${var.VPC_name}-migrate-lambda"
  }
}

data "aws_iam_policy_document" "migrate" {
  statement {
    sid       = "CloudWatchLogs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.migrate.arn}:*"]
  }

  statement {
    sid       = "XRayTracing"
    actions   = ["xray:PutTraceSegments", "xray:PutTelemetryRecords"]
    resources = ["*"]
  }

  statement {
    sid = "VpcNetworkInterfaces"
    actions = [
      "ec2:CreateNetworkInterface",
      "ec2:DescribeNetworkInterfaces",
      "ec2:DeleteNetworkInterface",
      "ec2:AssignPrivateIpAddresses",
      "ec2:UnassignPrivateIpAddresses",
    ]
    resources = ["*"]
  }
}

resource "aws_iam_role_policy" "migrate" {
  name   = "${var.VPC_name}-migrate-lambda"
  role   = aws_iam_role.migrate.id
  policy = data.aws_iam_policy_document.migrate.json
}

# Private API backend (inside the VPC, database access only).
resource "aws_lambda_function" "backend" {
  function_name    = var.Lambda_private_function_name
  role             = aws_iam_role.backend.arn
  depends_on       = [aws_iam_role_policy.backend]
  runtime          = "nodejs22.x"
  handler          = "lambda.handler"
  filename         = data.archive_file.backend.output_path
  source_code_hash = data.archive_file.backend.output_base64sha256
  memory_size      = 512
  timeout          = 10

  vpc_config {
    subnet_ids         = [aws_subnet.private_1.id, aws_subnet.private_2.id]
    security_group_ids = [aws_security_group.lambda.id]
  }

  environment {
    variables = {
      NODE_ENV                   = "production"
      DB_HOST                    = aws_db_instance.postgres.address
      DB_PORT                    = "5432"
      DB_NAME                    = var.RDS_database_name
      DB_USER                    = var.RDS_username
      DB_PASSWORD                = var.RDS_password
      DB_SSL                     = "true"
      AUTH_JWT_SECRET            = random_password.jwt_secret.result
      AUTH_JWT_ISSUER            = "real-estate-api"
      AUTH_JWT_AUDIENCE          = "real-estate-web"
      ACCESS_TOKEN_TTL_SECONDS   = "900"
      REFRESH_TOKEN_TTL_DAYS     = "30"
      WEB_ORIGIN                 = local.site_origin
      SITE_URL                   = local.site_origin
      MEDIA_BUCKET               = aws_s3_bucket.media.bucket
      MEDIA_UPLOAD_TTL_SECONDS   = "300"
      MAX_IMAGE_BYTES            = "5242880"
      MAX_IMAGES_PER_LISTING     = "30"
      REKOGNITION_MIN_CONFIDENCE = "75"
      MODERATION_MIN_CONFIDENCE  = "60"
      MODERATION_BLOCK_THRESHOLD = "80"
      REGION                     = var.AWS_Region
    }
  }

  tracing_config {
    mode = "Active"
  }

  logging_config {
    log_format = "JSON"
    log_group  = aws_cloudwatch_log_group.backend.name
  }

  tags = {
    Name = var.Lambda_private_function_name
  }
}

# Public worker (outside the VPC): S3, Rekognition, Gmail SMTP, and IAM
# invocation of the private backend.
resource "aws_lambda_function" "public_worker" {
  function_name    = var.Lambda_Public_function_name
  role             = aws_iam_role.public_worker.arn
  runtime          = "nodejs22.x"
  handler          = "handler.handler"
  filename         = data.archive_file.public_lambda.output_path
  source_code_hash = data.archive_file.public_lambda.output_base64sha256
  memory_size      = 512
  timeout          = 60

  environment {
    variables = merge(
      {
        NODE_ENV                   = "production"
        MEDIA_BUCKET               = aws_s3_bucket.media.bucket
        DATABASE_FUNCTION_NAME     = aws_lambda_function.backend.function_name
        REGION                     = var.AWS_Region
        MAX_IMAGE_BYTES            = "5242880"
        REKOGNITION_MIN_CONFIDENCE = "75"
        MODERATION_MIN_CONFIDENCE  = "60"
        MODERATION_BLOCK_THRESHOLD = "80"
      },
      local.public_email_env,
    )
  }

  tracing_config {
    mode = "Active"
  }

  logging_config {
    log_format = "JSON"
    log_group  = aws_cloudwatch_log_group.public_worker.name
  }

  tags = {
    Name = var.Lambda_Public_function_name
  }
}

# Database migration Lambda (inside the VPC).
resource "aws_lambda_function" "migrate" {
  function_name    = var.Migrate_function_name
  role             = aws_iam_role.migrate.arn
  depends_on       = [aws_iam_role_policy.migrate]
  runtime          = "nodejs22.x"
  handler          = "migrate.handler"
  filename         = data.archive_file.backend.output_path
  source_code_hash = data.archive_file.backend.output_base64sha256
  memory_size      = 512
  timeout          = 60

  vpc_config {
    subnet_ids         = [aws_subnet.private_1.id, aws_subnet.private_2.id]
    security_group_ids = [aws_security_group.lambda.id]
  }

  environment {
    variables = merge(
      {
        NODE_ENV    = "production"
        DB_HOST     = aws_db_instance.postgres.address
        DB_PORT     = "5432"
        DB_NAME     = var.RDS_database_name
        DB_USER     = var.RDS_username
        DB_PASSWORD = var.RDS_password
        DB_SSL      = "true"
        REGION      = var.AWS_Region
      },
      local.admin_env,
    )
  }

  tracing_config {
    mode = "Active"
  }

  logging_config {
    log_format = "JSON"
    log_group  = aws_cloudwatch_log_group.migrate.name
  }

  tags = {
    Name = var.Migrate_function_name
  }
}

# -----------------------------------------------------------------------------
# S3 event notification: listings/* -> public worker
# -----------------------------------------------------------------------------

resource "aws_lambda_permission" "s3_public_worker" {
  statement_id   = "AllowS3Invoke"
  action         = "lambda:InvokeFunction"
  function_name  = aws_lambda_function.public_worker.function_name
  principal      = "s3.amazonaws.com"
  source_arn     = aws_s3_bucket.media.arn
  source_account = local.account_id
}

resource "aws_s3_bucket_notification" "media_events" {
  bucket = aws_s3_bucket.media.id

  lambda_function {
    lambda_function_arn = aws_lambda_function.public_worker.arn
    events              = ["s3:ObjectCreated:*"]
    filter_prefix       = "listings/"
  }

  depends_on = [aws_lambda_permission.s3_public_worker]
}

# -----------------------------------------------------------------------------
# API Gateway (HTTP API)
# -----------------------------------------------------------------------------

resource "aws_apigatewayv2_api" "http" {
  name          = var.API_name
  protocol_type = "HTTP"

  cors_configuration {
    allow_origins = [local.site_origin]
    allow_methods = ["GET", "POST", "PATCH", "DELETE", "OPTIONS"]
    allow_headers = ["Authorization", "Content-Type"]
    max_age       = 600
  }

  tags = {
    Name = var.API_name
  }
}

resource "aws_apigatewayv2_integration" "backend" {
  api_id                 = aws_apigatewayv2_api.http.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.backend.invoke_arn
  payload_format_version = "2.0"
  timeout_milliseconds   = 30000
}

resource "aws_apigatewayv2_integration" "public_worker" {
  api_id                 = aws_apigatewayv2_api.http.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.public_worker.invoke_arn
  payload_format_version = "2.0"
  timeout_milliseconds   = 30000
}

resource "aws_apigatewayv2_route" "default" {
  api_id    = aws_apigatewayv2_api.http.id
  route_key = "$default"
  target    = "integrations/${aws_apigatewayv2_integration.backend.id}"
}

resource "aws_apigatewayv2_route" "public" {
  for_each = local.public_routes

  api_id    = aws_apigatewayv2_api.http.id
  route_key = each.value
  target    = "integrations/${aws_apigatewayv2_integration.public_worker.id}"
}

resource "aws_apigatewayv2_stage" "v1" {
  api_id      = aws_apigatewayv2_api.http.id
  name        = var.API_stage
  auto_deploy = true

  default_route_settings {
    detailed_metrics_enabled = false
    throttling_burst_limit   = 10
    throttling_rate_limit    = 1000
  }

  tags = {
    Name = "${var.API_name}-${var.API_stage}"
  }
}

resource "aws_lambda_permission" "apigw_backend" {
  statement_id  = "AllowAPIGatewayInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.backend.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.http.execution_arn}/*/*"
}

resource "aws_lambda_permission" "apigw_public_worker" {
  statement_id  = "AllowAPIGatewayInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.public_worker.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.http.execution_arn}/*/*"
}

# The JWT Lambda authorizer is not configured yet: the repository has no
# authorizer handler entry point. Add the handler, then attach an authorizer
# to the protected routes in this API.

# -----------------------------------------------------------------------------
# CloudFront (web bucket via OAC)
# -----------------------------------------------------------------------------

data "aws_cloudfront_cache_policy" "caching_optimized" {
  name = "Managed-CachingOptimized"
}

resource "aws_cloudfront_origin_access_control" "web" {
  name                              = var.Cloudfront_name
  description                       = "OAC for ${var.S3_website_bucket_name}"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_distribution" "web" {
  enabled             = true
  is_ipv6_enabled     = true
  default_root_object = "index.html"
  comment             = var.Cloudfront_name

  origin {
    domain_name              = aws_s3_bucket.web.bucket_regional_domain_name
    origin_id                = "s3-web"
    origin_access_control_id = aws_cloudfront_origin_access_control.web.id
  }

  default_cache_behavior {
    target_origin_id       = "s3-web"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD", "OPTIONS"]
    cached_methods         = ["GET", "HEAD"]
    cache_policy_id        = data.aws_cloudfront_cache_policy.caching_optimized.id
    compress               = true
  }

  custom_error_response {
    error_code            = 403
    response_code         = 200
    response_page_path    = "/index.html"
    error_caching_min_ttl = 0
  }

  custom_error_response {
    error_code            = 404
    response_code         = 200
    response_page_path    = "/index.html"
    error_caching_min_ttl = 0
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }

  tags = {
    Name = var.Cloudfront_name
  }
}

data "aws_iam_policy_document" "web_cloudfront" {
  statement {
    sid       = "AllowCloudFrontServicePrincipalReadOnly"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.web.arn}/*"]

    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "AWS:SourceArn"
      values   = [aws_cloudfront_distribution.web.arn]
    }
  }
}

resource "aws_s3_bucket_policy" "web" {
  bucket = aws_s3_bucket.web.id
  policy = data.aws_iam_policy_document.web_cloudfront.json

  depends_on = [aws_s3_bucket_public_access_block.web]
}

# -----------------------------------------------------------------------------
# Observability: alarms + dashboard
# -----------------------------------------------------------------------------

resource "aws_cloudwatch_metric_alarm" "backend_errors" {
  alarm_name          = "${var.Lambda_private_function_name}-errors"
  alarm_description   = "Backend Lambda reported errors"
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.backend.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
}

resource "aws_cloudwatch_metric_alarm" "public_worker_errors" {
  alarm_name          = "${var.Lambda_Public_function_name}-errors"
  alarm_description   = "Public worker Lambda reported errors"
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.public_worker.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
}

resource "aws_cloudwatch_metric_alarm" "rds_cpu_high" {
  alarm_name          = "${var.VPC_name}-rds-cpu-high"
  alarm_description   = "RDS CPU utilization above 80%"
  namespace           = "AWS/RDS"
  metric_name         = "CPUUtilization"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.postgres.identifier }
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 2
  threshold           = 80
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
}

resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = "${var.VPC_name}-dashboard"

  dashboard_body = jsonencode({
    widgets = [
      {
        type   = "metric"
        x      = 0
        y      = 0
        width  = 12
        height = 6
        properties = {
          title  = "Lambda Invocations And Errors"
          region = var.AWS_Region
          view   = "timeSeries"
          stat   = "Sum"
          period = 300
          metrics = [
            ["AWS/Lambda", "Invocations", "FunctionName", aws_lambda_function.backend.function_name],
            [".", "Errors", ".", "."],
            ["AWS/Lambda", "Invocations", "FunctionName", aws_lambda_function.public_worker.function_name],
            [".", "Errors", ".", "."],
          ]
        }
      },
      {
        type   = "metric"
        x      = 0
        y      = 6
        width  = 12
        height = 6
        properties = {
          title  = "RDS PostgreSQL"
          region = var.AWS_Region
          view   = "timeSeries"
          stat   = "Average"
          period = 300
          metrics = [
            ["AWS/RDS", "CPUUtilization", "DBInstanceIdentifier", aws_db_instance.postgres.identifier],
            ["AWS/RDS", "DatabaseConnections", "DBInstanceIdentifier", aws_db_instance.postgres.identifier],
            ["AWS/RDS", "FreeStorageSpace", "DBInstanceIdentifier", aws_db_instance.postgres.identifier],
          ]
        }
      }
    ]
  })
}

# -----------------------------------------------------------------------------
# Outputs
# -----------------------------------------------------------------------------

output "api_endpoint" {
  description = "HTTP API stage invoke URL"
  value       = aws_apigatewayv2_stage.v1.invoke_url
}

output "website_url" {
  description = "CloudFront website URL"
  value       = "https://${aws_cloudfront_distribution.web.domain_name}"
}

output "web_bucket" {
  description = "S3 website bucket name"
  value       = aws_s3_bucket.web.bucket
}

output "media_bucket" {
  description = "S3 media bucket name"
  value       = aws_s3_bucket.media.bucket
}

output "rds_endpoint" {
  description = "RDS PostgreSQL endpoint"
  value       = aws_db_instance.postgres.address
}

output "backend_lambda_name" {
  description = "Private backend Lambda function name"
  value       = aws_lambda_function.backend.function_name
}

output "public_worker_lambda_name" {
  description = "Public worker Lambda function name"
  value       = aws_lambda_function.public_worker.function_name
}

output "migrate_lambda_name" {
  description = "Database migration Lambda function name"
  value       = aws_lambda_function.migrate.function_name
}
