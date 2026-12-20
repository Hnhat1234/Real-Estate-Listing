#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
MODE="${1:-plan}"
CONFIG="${2:-aws/media/config.example.json}"

if [[ "$MODE" == "plan" ]]; then
  node scripts/prepare-media.js plan "$CONFIG"
  exit 0
fi
if [[ "$MODE" != "deploy" || $# -ne 3 ]]; then
  echo "Usage: bash scripts/deploy-media.sh [plan [config.json] | deploy config.local.json artifact.zip]" >&2
  exit 2
fi

# Only this explicit branch can contact AWS. No workflow calls this script.
ARTIFACT="$3"
node scripts/prepare-media.js check "$CONFIG" "$ARTIFACT"
command -v aws >/dev/null || { echo "AWS CLI is required for deployment." >&2; exit 1; }
command -v unzip >/dev/null || { echo "unzip is required to inspect the artifact." >&2; exit 1; }
for required in ingester.js src/lib/image-processing.js node_modules/pg/package.json node_modules/@aws-sdk/client-rekognition/package.json; do
  unzip -t "$ARTIFACT" "$required" >/dev/null || { echo "Artifact is missing or has invalid $required" >&2; exit 1; }
done

value() { node scripts/prepare-media.js value .build/media/plan.json "$1"; }
REGION="$(value region)"
STACK="$(value stackName)"
API_FUNCTION="$(value apiFunctionName)"
ARTIFACT_BUCKET="$(value artifactBucket)"
ARTIFACT_KEY="$(value artifactKey)"
OWNER="$(value owner)"
EXPECTED_ACCOUNT="$(value account)"

export AWS_PAGER=""
umask 077
ACTUAL_ACCOUNT="$(aws sts get-caller-identity --region "$REGION" --query Account --output text)"
[[ "$ACTUAL_ACCOUNT" == "$EXPECTED_ACCOUNT" ]] || { echo "Active account does not match LabRole." >&2; exit 1; }
aws cloudformation validate-template --region "$REGION" --template-body file://aws/media/template.json >/dev/null
aws s3api head-bucket --region "$REGION" --bucket "$ARTIFACT_BUCKET" --expected-bucket-owner "$EXPECTED_ACCOUNT"
aws lambda get-function-configuration --region "$REGION" --function-name "$API_FUNCTION" \
  --output json > .build/media/api-current.json
node scripts/prepare-media.js merge-api .build/media/api-current.json
REVISION="$(node scripts/prepare-media.js value .build/media/api-current.json RevisionId)"
aws s3 cp "$ARTIFACT" "s3://${ARTIFACT_BUCKET}/${ARTIFACT_KEY}" --region "$REGION" --only-show-errors
aws cloudformation deploy --region "$REGION" --stack-name "$STACK" \
  --template-file aws/media/template.json --parameter-overrides file://.build/media/parameters.json \
  --tags Project=real-estate-portal "Owner=$OWNER" --no-fail-on-empty-changeset

# Keep the existing DB/JWT settings; use the revision to reject a concurrent change.
aws lambda update-function-configuration --region "$REGION" --function-name "$API_FUNCTION" \
  --revision-id "$REVISION" --environment file://.build/media/api-environment.json >/dev/null
aws lambda wait function-updated --region "$REGION" --function-name "$API_FUNCTION"
echo "Media stack and API configuration updated. Run the real upload smoke test next."
