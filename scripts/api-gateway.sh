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

API_STAGE="${API_STAGE:-v1}"
API_THROTTLE_BURST_LIMIT="${API_THROTTLE_BURST_LIMIT:-10}"
API_THROTTLE_RATE_LIMIT="${API_THROTTLE_RATE_LIMIT:-1000}"
route_settings="$(jq -nc \
  --argjson burst "$API_THROTTLE_BURST_LIMIT" \
  --argjson rate "$API_THROTTLE_RATE_LIMIT" \
  '{ThrottlingBurstLimit: $burst, ThrottlingRateLimit: $rate}')"

find_api_id() {
  local id
  id="$(aws apigatewayv2 get-apis \
    --max-results 500 \
    --query "Items[?Name=='${API_NAME}'].ApiId | [0]" \
    --output text)"
  [[ "$id" == "None" ]] && id=""
  printf '%s' "$id"
}

lambda_exists() {
  [[ -n "$1" ]] || return 1
  aws lambda get-function --function-name "$1" >/dev/null 2>&1
}

list_gateway_permissions() {
  local fn="$1"
  lambda_exists "$fn" || return 0
  aws lambda get-policy --function-name "$fn" --output json 2>/dev/null |
    jq -r '.Policy | fromjson? | .Statement[]?
      | select(.Principal.Service == "apigateway.amazonaws.com")
      | [.Sid, (.Condition.ArnLike["aws:SourceArn"] // "")] | @tsv' || true
}

remove_lambda_permission() {
  aws lambda remove-permission --function-name "$1" --statement-id "$2" >/dev/null 2>&1 || true
}

add_lambda_permission() {
  aws lambda add-permission \
    --function-name "$1" \
    --statement-id "$2" \
    --action lambda:InvokeFunction \
    --principal apigateway.amazonaws.com \
    --source-arn "$3" >/dev/null
}

clean_all_gateway_permissions() {
  local fn="$1" sid arn
  [[ -n "$fn" ]] || return 0
  while IFS=$'\t' read -r sid arn; do
    [[ -n "$sid" ]] || continue
    remove_lambda_permission "$fn" "$sid"
    echo "Removed Gateway permission '${sid}' from '${fn}'."
  done < <(list_gateway_permissions "$fn")
}

if [[ "$MODE" == "delete" ]]; then
  api_id="$(find_api_id)"
  if [[ -n "$api_id" ]]; then
    aws apigatewayv2 delete-api --api-id "$api_id"
    echo "Deleted API '${API_NAME}' (${api_id})."
  else
    echo "API '${API_NAME}' not found; nothing to delete."
  fi
  clean_all_gateway_permissions "${LAMBDA_FUNCTION_NAME:-}"
  clean_all_gateway_permissions "${IMAGE_LAMBDA_FUNCTION_NAME:-}"
  exit 0
fi

account="$(aws sts get-caller-identity --query Account --output text)"
lambda_arn="arn:aws:lambda:${AWS_REGION}:${account}:function:${LAMBDA_FUNCTION_NAME}"
image_arn=""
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
  --output json |
  jq -r --arg key "$route_key" '[(.Items // [])[] | select(.RouteKey == $key) | (.Target // "")][0] // ""')"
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

image_routes_spec='POST|/listings/{id}/images
POST|/listings/{id}/images/upload
POST|/listings/{id}/images/{imageId}/complete
DELETE|/listings/{id}/images/{imageId}
GET|/admin/images/{imageId}
PATCH|/admin/images/{imageId}/moderation
POST|/admin/images/{imageId}/reprocess
POST|/emails/send'

image_integration=""
if [[ -n "$image_arn" ]]; then
  image_integration="$(aws apigatewayv2 get-integrations \
    --api-id "$api_id" \
    --max-results 500 \
    --output json |
    jq -r --arg uri "$image_arn" '[(.Items // [])[]
      | select(.IntegrationType == "AWS_PROXY" and .IntegrationUri == $uri and .PayloadFormatVersion == "2.0")
      | .IntegrationId][0] // ""')"
  if [[ -z "$image_integration" ]]; then
    image_integration="$(aws apigatewayv2 create-integration \
      --api-id "$api_id" \
      --integration-type AWS_PROXY \
      --integration-uri "$image_arn" \
      --payload-format-version "2.0" \
      --query IntegrationId --output text)"
    echo "Created image Lambda integration (${image_integration})."
  fi
fi

desired_route_keys=('$default')
desired_route_targets=("integrations/${integration_id}")
if [[ -n "$image_integration" ]]; then
  while IFS='|' read -r method path; do
    desired_route_keys+=("${method} ${path}")
    desired_route_targets+=("integrations/${image_integration}")
  done <<<"$image_routes_spec"
fi

existing_routes="$(aws apigatewayv2 get-routes \
  --api-id "$api_id" \
  --max-results 500 \
  --output json |
  jq -r '(.Items // [])[] | [.RouteKey, .RouteId, (.Target // "")] | @tsv')"

route_line_for() {
  printf '%s\n' "$existing_routes" | awk -F'\t' -v key="$1" '$1 == key { print $2 "\t" $3; exit }'
}

for i in "${!desired_route_keys[@]}"; do
  key="${desired_route_keys[$i]}"
  target="${desired_route_targets[$i]}"
  line="$(route_line_for "$key")"
  if [[ -z "$line" ]]; then
    aws apigatewayv2 create-route \
      --api-id "$api_id" \
      --route-key "$key" \
      --target "$target" >/dev/null
    echo "Created route ${key}."
  else
    IFS=$'\t' read -r route_id current_target <<<"$line"
    if [[ "$current_target" != "$target" ]]; then
      aws apigatewayv2 update-route \
        --api-id "$api_id" \
        --route-id "$route_id" \
        --target "$target" >/dev/null
      echo "Updated route ${key}."
    fi
  fi
done

is_desired_route_key() {
  local key
  for key in "${desired_route_keys[@]}"; do
    [[ "$key" == "$1" ]] && return 0
  done
  return 1
}

while IFS=$'\t' read -r key route_id _; do
  [[ -n "$key" ]] || continue
  if ! is_desired_route_key "$key"; then
    aws apigatewayv2 delete-route --api-id "$api_id" --route-id "$route_id" >/dev/null
    echo "Removed stale route ${key}."
  fi
done <<<"$existing_routes"

is_desired_integration() {
  local target
  for target in "${desired_route_targets[@]}"; do
    [[ "$target" == "integrations/$1" ]] && return 0
  done
  return 1
}

existing_integrations="$(aws apigatewayv2 get-integrations \
  --api-id "$api_id" \
  --max-results 500 \
  --output json |
  jq -r '(.Items // [])[] | [.IntegrationId, (.IntegrationUri // "")] | @tsv')"
while IFS=$'\t' read -r existing_integration _; do
  [[ -n "$existing_integration" ]] || continue
  if ! is_desired_integration "$existing_integration"; then
    aws apigatewayv2 delete-integration --api-id "$api_id" --integration-id "$existing_integration" >/dev/null
    echo "Removed stale integration ${existing_integration}."
  fi
done <<<"$existing_integrations"

if lambda_exists "$LAMBDA_FUNCTION_NAME"; then
  backend_sid="apigateway-${API_NAME}-invoke"
  backend_source_arn="arn:aws:execute-api:${AWS_REGION}:${account}:${api_id}/*"
  while IFS=$'\t' read -r sid arn; do
    [[ -n "$sid" ]] || continue
    if [[ "$sid" != "$backend_sid" || "$arn" != "$backend_source_arn" ]]; then
      remove_lambda_permission "$LAMBDA_FUNCTION_NAME" "$sid"
      echo "Removed stale Gateway permission '${sid}' from '${LAMBDA_FUNCTION_NAME}'."
    fi
  done < <(list_gateway_permissions "$LAMBDA_FUNCTION_NAME")
  remove_lambda_permission "$LAMBDA_FUNCTION_NAME" "$backend_sid"
  add_lambda_permission "$LAMBDA_FUNCTION_NAME" "$backend_sid" "$backend_source_arn"
  echo "Granted API Gateway invoke permission."
else
  echo "Lambda '${LAMBDA_FUNCTION_NAME}' not found; skipping invoke permission." >&2
fi

if [[ -n "$image_arn" ]]; then
  desired_perm_sids=()
  desired_perm_arns=()
  while IFS='|' read -r method path; do
    # Scope Gateway permission to the image routes on this API. AWS resource
    # policies express path parameters as wildcards.
    permission_path="${path//\{id\}/\*}"
    permission_path="${permission_path//\{imageId\}/\*}"
    safe_route="$(printf '%s%s' "$method" "$path" | tr -c 'A-Za-z0-9' '-' | sed 's/-*$//')"
    desired_perm_sids+=("apigateway-${api_id}-${safe_route}")
    desired_perm_arns+=("arn:aws:execute-api:${AWS_REGION}:${account}:${api_id}/*/${method}${permission_path}")
  done <<<"$image_routes_spec"

  desired_permission_arn() {
    local i
    for i in "${!desired_perm_sids[@]}"; do
      if [[ "${desired_perm_sids[$i]}" == "$1" ]]; then
        printf '%s' "${desired_perm_arns[$i]}"
        return 0
      fi
    done
    return 1
  }

  while IFS=$'\t' read -r sid arn; do
    [[ -n "$sid" ]] || continue
    wanted_arn="$(desired_permission_arn "$sid")" || wanted_arn=""
    if [[ -z "$wanted_arn" || "$wanted_arn" != "$arn" ]]; then
      remove_lambda_permission "$IMAGE_LAMBDA_FUNCTION_NAME" "$sid"
      echo "Removed stale Gateway permission '${sid}' from '${IMAGE_LAMBDA_FUNCTION_NAME}'."
    fi
  done < <(list_gateway_permissions "$IMAGE_LAMBDA_FUNCTION_NAME")

  existing_image_permissions="$(list_gateway_permissions "$IMAGE_LAMBDA_FUNCTION_NAME")"
  for i in "${!desired_perm_sids[@]}"; do
    sid="${desired_perm_sids[$i]}"
    arn="${desired_perm_arns[$i]}"
    current_arn="$(printf '%s\n' "$existing_image_permissions" | awk -F'\t' -v s="$sid" '$1 == s { print $2; exit }')"
    if [[ "$current_arn" != "$arn" ]]; then
      [[ -n "$current_arn" ]] && remove_lambda_permission "$IMAGE_LAMBDA_FUNCTION_NAME" "$sid"
      add_lambda_permission "$IMAGE_LAMBDA_FUNCTION_NAME" "$sid" "$arn"
      echo "Granted image Lambda invoke permission (${sid})."
    fi
  done
fi

existing_stages="$(aws apigatewayv2 get-stages \
  --api-id "$api_id" \
  --max-results 500 \
  --output json |
  jq -r '(.Items // [])[].StageName')"
stage_exists=""
while IFS= read -r stage_name; do
  [[ -n "$stage_name" ]] || continue
  if [[ "$stage_name" == "$API_STAGE" ]]; then
    stage_exists=1
  else
    aws apigatewayv2 delete-stage --api-id "$api_id" --stage-name "$stage_name" >/dev/null
    echo "Removed stale stage '${stage_name}'."
  fi
done <<<"$existing_stages"

if [[ -n "$stage_exists" ]]; then
  aws apigatewayv2 update-stage \
    --api-id "$api_id" \
    --stage-name "$API_STAGE" \
    --auto-deploy \
    --default-route-settings "$route_settings" >/dev/null
  echo "Stage '${API_STAGE}' already exists."
else
  aws apigatewayv2 create-stage \
    --api-id "$api_id" \
    --stage-name "$API_STAGE" \
    --auto-deploy \
    --default-route-settings "$route_settings" >/dev/null
  echo "Created stage '${API_STAGE}'."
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
