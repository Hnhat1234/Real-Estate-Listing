#!/usr/bin/env bash
set -euo pipefail

: "${AWS_REGION:?AWS_REGION is required}"
: "${LAMBDA_FUNCTION_NAME:?LAMBDA_FUNCTION_NAME is required}"
: "${LAMBDA_ROLE_ARN:?LAMBDA_ROLE_ARN is required}"

LAMBDA_HANDLER="${LAMBDA_HANDLER:-lambda.handler}"
LAMBDA_RUNTIME="${LAMBDA_RUNTIME:-nodejs22.x}"
LAMBDA_MEMORY_SIZE="${LAMBDA_MEMORY_SIZE:-512}"
LAMBDA_TIMEOUT="${LAMBDA_TIMEOUT:-10}"
LAMBDA_ALIAS="${LAMBDA_ALIAS:-}"
LAMBDA_INCLUDE="${LAMBDA_INCLUDE:-}"
LAMBDA_ENV_VARS="${LAMBDA_ENV_VARS:-}"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="${ROOT_DIR}/backend"
DATABASE_DIR="${ROOT_DIR}/database"
BUILD_DIR="${ROOT_DIR}/.build/lambda"
ZIP_PATH="${ROOT_DIR}/.build/backend.zip"

rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR" "$(dirname "$ZIP_PATH")"

if [[ -n "$LAMBDA_INCLUDE" ]]; then
  read -ra include_paths <<< "$LAMBDA_INCLUDE"
  for include_path in "${include_paths[@]}"; do
    if [[ "$include_path" == */ ]]; then
      source_dir="${ROOT_DIR}/${include_path%/}"
      if [[ ! -d "$source_dir" ]]; then
        source_dir="${BACKEND_DIR}/${include_path%/}"
      fi
      if [[ ! -d "$source_dir" ]]; then
        echo "Include directory not found: ${include_path}" >&2
        exit 1
      fi
      rsync -a "${source_dir}/" "${BUILD_DIR}/"
    else
      if [[ -e "${BACKEND_DIR}/${include_path}" ]]; then
        source_base="$BACKEND_DIR"
      elif [[ -e "${ROOT_DIR}/${include_path}" ]]; then
        source_base="$ROOT_DIR"
      else
        echo "Include path not found: ${include_path}" >&2
        exit 1
      fi
      (
        cd "$source_base"
        rsync -aR "$include_path" "${BUILD_DIR}/"
      )
    fi
  done
  if [[ ! -f "${BUILD_DIR}/package.json" ]]; then
    cp "${BACKEND_DIR}/package.json" "${BUILD_DIR}/"
    if [[ -f "${BACKEND_DIR}/package-lock.json" ]]; then
      cp "${BACKEND_DIR}/package-lock.json" "${BUILD_DIR}/"
    fi
  fi
else
  rsync -a \
    --exclude 'node_modules' \
    --exclude 'test' \
    --exclude '.commandcode' \
    --exclude '.git' \
    "${BACKEND_DIR}/" "${BUILD_DIR}/"
fi

rsync -a \
  --exclude '.git' \
  "${DATABASE_DIR}/" "${BUILD_DIR}/database/"

(
  cd "$BUILD_DIR"
  npm ci --omit=dev --no-audit --no-fund
  rm -f "$ZIP_PATH"
  zip -qr "$ZIP_PATH" .
)

lambda_env_json=""
if [[ -n "$LAMBDA_ENV_VARS" ]]; then
  existing_env='{}'
  if aws lambda get-function --function-name "$LAMBDA_FUNCTION_NAME" >/dev/null 2>&1; then
    existing_env="$(aws lambda get-function-configuration \
      --function-name "$LAMBDA_FUNCTION_NAME" \
      --query 'Environment.Variables // {}' \
      --output json)"
    if [[ -z "$existing_env" || "$existing_env" == "null" ]]; then
      existing_env='{}'
    fi
  fi
  for env_name in $LAMBDA_ENV_VARS; do
    if [[ -z "${!env_name:-}" ]]; then
      echo "Environment variable ${env_name} is required for Lambda '${LAMBDA_FUNCTION_NAME}'." >&2
      exit 1
    fi
    existing_env="$(jq --arg name "$env_name" --arg value "${!env_name}" \
      '. + {($name): $value}' <<<"$existing_env")"
  done
  lambda_env_json="$(jq -n --argjson vars "$existing_env" '{Variables: $vars}')"
fi

lambda_env_args=()
if [[ -n "$lambda_env_json" ]]; then
  lambda_env_args=(--environment "$lambda_env_json")
fi

if aws lambda get-function --function-name "$LAMBDA_FUNCTION_NAME" >/dev/null 2>&1; then
  aws lambda update-function-code \
    --function-name "$LAMBDA_FUNCTION_NAME" \
    --zip-file "fileb://${ZIP_PATH}" >/dev/null
  aws lambda wait function-updated --function-name "$LAMBDA_FUNCTION_NAME"
  aws lambda update-function-configuration \
    --function-name "$LAMBDA_FUNCTION_NAME" \
    --runtime "$LAMBDA_RUNTIME" \
    --handler "$LAMBDA_HANDLER" \
    --memory-size "$LAMBDA_MEMORY_SIZE" \
    --timeout "$LAMBDA_TIMEOUT" \
    "${lambda_env_args[@]}" >/dev/null
  aws lambda wait function-updated --function-name "$LAMBDA_FUNCTION_NAME"
  echo "Updated Lambda function '${LAMBDA_FUNCTION_NAME}'."
else
  aws lambda create-function \
    --function-name "$LAMBDA_FUNCTION_NAME" \
    --runtime "$LAMBDA_RUNTIME" \
    --role "$LAMBDA_ROLE_ARN" \
    --handler "$LAMBDA_HANDLER" \
    --memory-size "$LAMBDA_MEMORY_SIZE" \
    --timeout "$LAMBDA_TIMEOUT" \
    "${lambda_env_args[@]}" \
    --zip-file "fileb://${ZIP_PATH}" >/dev/null
  aws lambda wait function-active --function-name "$LAMBDA_FUNCTION_NAME"
  echo "Created Lambda function '${LAMBDA_FUNCTION_NAME}'."
fi

version="$(aws lambda publish-version \
  --function-name "$LAMBDA_FUNCTION_NAME" \
  --query Version --output text)"

if [[ -n "$LAMBDA_ALIAS" ]]; then
  if aws lambda get-alias \
    --function-name "$LAMBDA_FUNCTION_NAME" \
    --name "$LAMBDA_ALIAS" >/dev/null 2>&1; then
    aws lambda update-alias \
      --function-name "$LAMBDA_FUNCTION_NAME" \
      --name "$LAMBDA_ALIAS" \
      --function-version "$version" >/dev/null
  else
    aws lambda create-alias \
      --function-name "$LAMBDA_FUNCTION_NAME" \
      --name "$LAMBDA_ALIAS" \
      --function-version "$version" >/dev/null
  fi
  echo "Pointed alias '${LAMBDA_ALIAS}' at version ${version}."
fi

echo "Deployed ${ZIP_PATH} to '${LAMBDA_FUNCTION_NAME}' (version ${version})."
