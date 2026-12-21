#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: $0 [apply|delete]" >&2
  exit 2
}

MODE="${1:-apply}"
[[ "$MODE" == "apply" || "$MODE" == "delete" ]] || usage

: "${AWS_REGION:?AWS_REGION is required}"
: "${API_NAME:?API_NAME is required}"

if [[ "$MODE" == "apply" ]]; then
  : "${LAMBDA_FUNCTION_NAME:?LAMBDA_FUNCTION_NAME is required for apply}"
  : "${CORS_ALLOW_ORIGIN:?CORS_ALLOW_ORIGIN is required for apply}"
fi

API_STAGE="${API_STAGE:-\$default}"

find_api_id() {
  local id
  id="$(aws apigatewayv2 get-apis \
    --max-results 500 \
    --query "Items[?Name=='${API_NAME}'].ApiId | [0]" \
    --output text)"
  [[ "$id" == "None" ]] && id=""
  printf '%s' "$id"
}

if [[ "$MODE" == "delete" ]]; then
  api_id="$(find_api_id)"
  if [[ -z "$api_id" ]]; then
    echo "API '${API_NAME}' not found; nothing to delete."
    exit 0
  fi
  aws apigatewayv2 delete-api --api-id "$api_id"
  echo "Deleted API '${API_NAME}' (${api_id})."
  exit 0
fi

account="$(aws sts get-caller-identity --query Account --output text)"
lambda_arn="arn:aws:lambda:${AWS_REGION}:${account}:function:${LAMBDA_FUNCTION_NAME}"
if [[ -n "${IMAGE_LAMBDA_FUNCTION_NAME:-}" ]]; then
  image_arn="$(aws lambda get-function --function-name "$IMAGE_LAMBDA_FUNCTION_NAME" \
    --query Configuration.FunctionArn --output text)"
  if [[ "$image_arn" == "$lambda_arn" || "$image_arn" == "$lambda_arn":* ]]; then
    echo "Image and backend Lambda functions must differ." >&2
    exit 1
  fi
fi
cors="$(jq -nc \
  --arg origins "$CORS_ALLOW_ORIGIN" \
  '{AllowOrigins: ($origins | split(",")), AllowMethods: ["GET","POST","PATCH","DELETE","OPTIONS"], AllowHeaders: ["Authorization","Content-Type"]}')"

api_id="$(find_api_id)"
if [[ -z "$api_id" ]]; then
  api_id="$(aws apigatewayv2 create-api \
    --name "$API_NAME" \
    --protocol-type HTTP \
    --cors-configuration "$cors" \
    --query ApiId --output text)"
  echo "Created API '${API_NAME}' (${api_id})."
else
  aws apigatewayv2 update-api \
    --api-id "$api_id" \
    --cors-configuration "$cors" >/dev/null
  echo "Updating API '${API_NAME}' (${api_id})."
fi

# Update the integration owned by the default route. The first AWS_PROXY
# integration may belong to the public image Lambda.
route_key='$default'
default_target="$(aws apigatewayv2 get-routes \
  --api-id "$api_id" \
  --max-results 500 \
  --query "Items[?RouteKey=='${route_key}'].Target | [0]" \
  --output text)"
integration_id=""
if [[ "$default_target" == integrations/* ]]; then
  integration_id="${default_target#integrations/}"
fi

if [[ -z "$integration_id" ]]; then
  integration_id="$(aws apigatewayv2 create-integration \
    --api-id "$api_id" \
    --integration-type AWS_PROXY \
    --integration-uri "$lambda_arn" \
    --payload-format-version "2.0" \
    --query IntegrationId --output text)"
  echo "Created Lambda integration (${integration_id})."
else
  aws apigatewayv2 update-integration \
    --api-id "$api_id" \
    --integration-id "$integration_id" \
    --integration-uri "$lambda_arn" \
    --payload-format-version "2.0" >/dev/null
  echo "Updated Lambda integration (${integration_id})."
fi

route_id="$(aws apigatewayv2 get-routes \
  --api-id "$api_id" \
  --max-results 500 \
  --query "Items[?RouteKey=='${route_key}'].RouteId | [0]" \
  --output text)"
[[ "$route_id" == "None" ]] && route_id=""

if [[ -z "$route_id" ]]; then
  aws apigatewayv2 create-route \
    --api-id "$api_id" \
    --route-key "$route_key" \
    --target "integrations/${integration_id}" >/dev/null
  echo "Created route ${route_key}."
else
  aws apigatewayv2 update-route \
    --api-id "$api_id" \
    --route-id "$route_id" \
    --target "integrations/${integration_id}" >/dev/null
  echo "Updated route ${route_key}."
fi

if aws lambda get-function --function-name "$LAMBDA_FUNCTION_NAME" >/dev/null 2>&1; then
  statement_id="apigateway-${API_NAME}-invoke"
  aws lambda remove-permission \
    --function-name "$LAMBDA_FUNCTION_NAME" \
    --statement-id "$statement_id" >/dev/null 2>&1 || true
  aws lambda add-permission \
    --function-name "$LAMBDA_FUNCTION_NAME" \
    --statement-id "$statement_id" \
    --action lambda:InvokeFunction \
    --principal apigateway.amazonaws.com \
    --source-arn "arn:aws:execute-api:${AWS_REGION}:${account}:${api_id}/*" >/dev/null
  echo "Granted API Gateway invoke permission."
else
  echo "Lambda '${LAMBDA_FUNCTION_NAME}' not found; skipping invoke permission." >&2
fi

if [[ -n "${IMAGE_LAMBDA_FUNCTION_NAME:-}" ]]; then
  image_integration="$(aws apigatewayv2 get-integrations --api-id "$api_id" \
    --query "Items[?IntegrationType=='AWS_PROXY' && IntegrationUri=='${image_arn}' && PayloadFormatVersion=='2.0'].IntegrationId | [0]" \
    --output text)"
  if [[ -z "$image_integration" || "$image_integration" == "None" ]]; then
    image_integration="$(aws apigatewayv2 create-integration --api-id "$api_id" \
      --integration-type AWS_PROXY --integration-uri "$image_arn" --payload-format-version 2.0 \
      --query IntegrationId --output text)"
  fi

  for prefix in '' /v1; do
    while IFS='|' read -r method path; do
      image_route="${method} ${prefix}${path}"
      # Scope Gateway permission to the image routes on this API. AWS resource
      # policies express path parameters as wildcards.
      permission_path="${prefix}${path//\{id\}/\*}"
      permission_path="${permission_path//\{imageId\}/\*}"
      safe_route="$(printf '%s%s%s' "$method" "$prefix" "$path" | tr -c 'A-Za-z0-9' '-' | sed 's/-*$//')"
      permission_id="apigateway-${api_id}-${safe_route}"
      if ! aws lambda get-policy --function-name "$IMAGE_LAMBDA_FUNCTION_NAME" --output json |
        jq -e --arg sid "$permission_id" '.Policy | fromjson | .Statement | any(.Sid == $sid)' >/dev/null; then
        aws lambda add-permission --function-name "$IMAGE_LAMBDA_FUNCTION_NAME" \
          --statement-id "$permission_id" --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
          --source-arn "arn:aws:execute-api:${AWS_REGION}:${account}:${api_id}/*/${method}${permission_path}" >/dev/null
      fi
      image_route_id="$(aws apigatewayv2 get-routes --api-id "$api_id" \
        --query "Items[?RouteKey=='${image_route}'].RouteId | [0]" --output text)"
      if [[ -z "$image_route_id" || "$image_route_id" == "None" ]]; then
        aws apigatewayv2 create-route --api-id "$api_id" \
          --route-key "$image_route" --target "integrations/${image_integration}" >/dev/null
      else
        aws apigatewayv2 update-route --api-id "$api_id" \
          --route-id "$image_route_id" --target "integrations/${image_integration}" >/dev/null
      fi
    done <<'ROUTES'
POST|/listings/{id}/images
POST|/listings/{id}/images/{imageId}/complete
DELETE|/listings/{id}/images/{imageId}
GET|/admin/images/{imageId}
PATCH|/admin/images/{imageId}/moderation
POST|/admin/images/{imageId}/reprocess
ROUTES
  done
fi

stage="$(aws apigatewayv2 get-stages \
  --api-id "$api_id" \
  --max-results 500 \
  --query "Items[?StageName=='${API_STAGE}'].StageName | [0]" \
  --output text)"
[[ "$stage" == "None" ]] && stage=""

if [[ -z "$stage" ]]; then
  aws apigatewayv2 create-stage \
    --api-id "$api_id" \
    --stage-name "$API_STAGE" \
    --auto-deploy >/dev/null
  echo "Created stage '${API_STAGE}'."
else
  echo "Stage '${API_STAGE}' already exists."
fi

aws apigatewayv2 create-deployment \
  --api-id "$api_id" \
  --stage-name "$API_STAGE" \
  --description "Deploy from scripts/api-gateway.sh" >/dev/null
echo "Deployed API routes to stage '${API_STAGE}'."

if [[ "$API_STAGE" == '$default' ]]; then
  echo "API endpoint: https://${api_id}.execute-api.${AWS_REGION}.amazonaws.com/"
else
  echo "API endpoint: https://${api_id}.execute-api.${AWS_REGION}.amazonaws.com/${API_STAGE}/"
fi
