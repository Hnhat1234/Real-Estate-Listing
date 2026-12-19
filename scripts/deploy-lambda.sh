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

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="${ROOT_DIR}/backend"
DATABASE_DIR="${ROOT_DIR}/database"
BUILD_DIR="${ROOT_DIR}/.build/lambda"
ZIP_PATH="${ROOT_DIR}/.build/backend.zip"

rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR" "$(dirname "$ZIP_PATH")"

if [[ -n "$LAMBDA_INCLUDE" ]]; then
  read -ra include_paths <<< "$LAMBDA_INCLUDE"
  (
    cd "$BACKEND_DIR"
    rsync -aR "${include_paths[@]}" "${BUILD_DIR}/"
  )
  cp "${BACKEND_DIR}/package.json" "${BUILD_DIR}/"
  if [[ -f "${BACKEND_DIR}/package-lock.json" ]]; then
    cp "${BACKEND_DIR}/package-lock.json" "${BUILD_DIR}/"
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
    --timeout "$LAMBDA_TIMEOUT" >/dev/null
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
