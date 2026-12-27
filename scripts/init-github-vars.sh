#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat >&2 <<'EOF'
Initialize GitHub environment variables and secrets for dev and production.

Usage:
  scripts/init-github-vars.sh [--env dev|production|all] [--repo owner/name]

Values are read from DEV_<NAME> / PROD_<NAME>, then <NAME>, then the defaults
below. Secrets are read from DEV_<SECRET> / PROD_<SECRET> (or <SECRET>) and
stored with `gh secret set`. Empty values are skipped.

Examples:
  DEV_AWS_DEPLOY_ROLE_ARN=... DEV_WEB_BUCKET=... scripts/init-github-vars.sh --env dev
  PROD_AWS_DEPLOY_ROLE_ARN=... PROD_WEB_BUCKET=... scripts/init-github-vars.sh --env production
EOF
  exit 2
}

TARGET_ENV="all"
REPO="${GH_REPO:-}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env)
      TARGET_ENV="${2:-}"
      shift 2
      ;;
    --repo)
      REPO="${2:-}"
      shift 2
      ;;
    -h|--help)
      usage
      ;;
    *)
      usage
      ;;
  esac
done

command -v gh >/dev/null 2>&1 || {
  echo "The GitHub CLI (gh) is required." >&2
  exit 1
}

gh auth status >/dev/null 2>&1 || {
  echo "GitHub CLI is not authenticated. Run 'gh auth login' first." >&2
  exit 1
}

if [[ -z "$REPO" ]]; then
  REPO="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"
fi

env_value() {
  local prefix="$1" name="$2" default="${3:-}"
  local prefixed_var="${prefix}${name}"
  local plain_var="$name"
  if [[ -n "${!prefixed_var:-}" ]]; then
    printf '%s' "${!prefixed_var}"
  elif [[ -n "${!plain_var:-}" ]]; then
    printf '%s' "${!plain_var}"
  else
    printf '%s' "$default"
  fi
}

ensure_environment() {
  local environment="$1"
  gh api --method PUT "repos/${REPO}/environments/${environment}" >/dev/null
  echo "environment ready: ${environment}"
}

set_variable() {
  local environment="$1" name="$2" value="$3"
  if [[ -z "$value" ]]; then
    echo "skip variable ${environment}:${name} (empty)"
    return 0
  fi
  gh variable set "$name" --env="$environment" --repo="$REPO" --body="$value"
  echo "set variable ${environment}:${name}"
}

set_secret() {
  local environment="$1" name="$2" value="$3"
  if [[ -z "$value" ]]; then
    echo "skip secret ${environment}:${name} (empty)"
    return 0
  fi
  gh secret set "$name" --env="$environment" --repo="$REPO" --body="$value"
  echo "set secret ${environment}:${name}"
}

init_dev() {
  local env_name="dev" prefix="DEV_"
  ensure_environment "$env_name"

  set_variable "$env_name" AWS_REGION "$(env_value "$prefix" AWS_REGION "us-east-1")"
  set_variable "$env_name" AWS_DEPLOY_ROLE_ARN "$(env_value "$prefix" AWS_DEPLOY_ROLE_ARN "")"
  set_variable "$env_name" WEB_BUCKET "$(env_value "$prefix" WEB_BUCKET "")"
  set_variable "$env_name" API_NAME "$(env_value "$prefix" API_NAME "real-easte-listing-dev")"
  set_variable "$env_name" API_STAGE "$(env_value "$prefix" API_STAGE "v1")"
  set_variable "$env_name" LAMBDA_FUNCTION_NAME "$(env_value "$prefix" LAMBDA_FUNCTION_NAME "real-estate-listing-dev-database")"
  set_variable "$env_name" IMAGE_LAMBDA_FUNCTION_NAME "$(env_value "$prefix" IMAGE_LAMBDA_FUNCTION_NAME "")"
  set_variable "$env_name" MIGRATE_LAMBDA_FUNCTION_NAME "$(env_value "$prefix" MIGRATE_LAMBDA_FUNCTION_NAME "real-estate-listing-dev-migrate")"
  set_variable "$env_name" LAMBDA_ALIAS "$(env_value "$prefix" LAMBDA_ALIAS "")"
  set_variable "$env_name" LAMBDA_ROLE_ARN "$(env_value "$prefix" LAMBDA_ROLE_ARN "")"
  set_variable "$env_name" CORS_ALLOW_ORIGIN "$(env_value "$prefix" CORS_ALLOW_ORIGIN "")"
  set_variable "$env_name" NEXT_PUBLIC_API_URL "$(env_value "$prefix" NEXT_PUBLIC_API_URL "")"
  set_variable "$env_name" NEXT_PUBLIC_MAP_TILE_URL "$(env_value "$prefix" NEXT_PUBLIC_MAP_TILE_URL "")"

  set_secret "$env_name" NEXT_PUBLIC_GOOGLE_MAPS_API_KEY "$(env_value "$prefix" NEXT_PUBLIC_GOOGLE_MAPS_API_KEY "")"
  set_secret "$env_name" ADMIN_PASSWORD "$(env_value "$prefix" ADMIN_PASSWORD "")"
}

init_production() {
  local env_name="production" prefix="PROD_"
  ensure_environment "$env_name"

  set_variable "$env_name" AWS_REGION "$(env_value "$prefix" AWS_REGION "ap-southeast-2")"
  set_variable "$env_name" AWS_DEPLOY_ROLE_ARN "$(env_value "$prefix" AWS_DEPLOY_ROLE_ARN "")"
  set_variable "$env_name" WEB_BUCKET "$(env_value "$prefix" WEB_BUCKET "real-estate-listing")"
  set_variable "$env_name" API_NAME "$(env_value "$prefix" API_NAME "real-estate-listing")"
  set_variable "$env_name" API_STAGE "$(env_value "$prefix" API_STAGE "v1")"
  set_variable "$env_name" LAMBDA_FUNCTION_NAME "$(env_value "$prefix" LAMBDA_FUNCTION_NAME "real-estate-listing-database")"
  set_variable "$env_name" IMAGE_LAMBDA_FUNCTION_NAME "$(env_value "$prefix" IMAGE_LAMBDA_FUNCTION_NAME "real-estate-listing-065158220553")"
  set_variable "$env_name" MIGRATE_LAMBDA_FUNCTION_NAME "$(env_value "$prefix" MIGRATE_LAMBDA_FUNCTION_NAME "real-estate-listing-migrate")"
  set_variable "$env_name" LAMBDA_ALIAS "$(env_value "$prefix" LAMBDA_ALIAS "")"
  set_variable "$env_name" LAMBDA_ROLE_ARN "$(env_value "$prefix" LAMBDA_ROLE_ARN "")"
  set_variable "$env_name" CORS_ALLOW_ORIGIN "$(env_value "$prefix" CORS_ALLOW_ORIGIN "")"
  set_variable "$env_name" NEXT_PUBLIC_API_URL "$(env_value "$prefix" NEXT_PUBLIC_API_URL "")"
  set_variable "$env_name" NEXT_PUBLIC_MAP_TILE_URL "$(env_value "$prefix" NEXT_PUBLIC_MAP_TILE_URL "")"

  set_secret "$env_name" NEXT_PUBLIC_GOOGLE_MAPS_API_KEY "$(env_value "$prefix" NEXT_PUBLIC_GOOGLE_MAPS_API_KEY "")"
  set_secret "$env_name" ADMIN_PASSWORD "$(env_value "$prefix" ADMIN_PASSWORD "")"
}

case "$TARGET_ENV" in
  dev)
    init_dev
    ;;
  production)
    init_production
    ;;
  all)
    init_dev
    init_production
    ;;
  *)
    usage
    ;;
esac
