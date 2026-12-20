# Deployment and Operations

## Current status

The current workflows build and test the frontend and backend. With an existing `AWS_DEPLOY_ROLE_ARN`, deploy jobs update the API Lambda and HTTP API or sync the static Next.js export to its web bucket. GitHub Actions previously completed both the [backend deploy](https://github.com/Hnhat1234/Real-Estate-Listing/actions/runs/48720366042) and the [web deploy](https://github.com/Hnhat1234/Real-Estate-Listing/actions/runs/48720366102) in `ap-southeast-2`. The course deployment in Learner Lab is unverified. VPC, RDS, the media bucket and its ingestion pipeline, and the full CDK release pipeline are planned.

## AWS Learner Lab

The media pipeline now has an [offline preparation guide](../aws/media/README.md), a CloudFormation template, and a manual deployment script. These files are prepared locally only. No media resources have been deployed or verified by this setup work, and the existing workflows do not invoke this script.

1. Start the lab session and choose `us-east-1` (default) or `us-west-2`. Use the same region for the web and media buckets, API Gateway, Lambda, Rekognition, and RDS. CloudFront is global. If using GitHub Actions, set the repository variable `AWS_REGION` to the lab region under **Settings → Secrets and variables → Actions → Variables**. The repository value takes precedence over the `us-east-1` default in both workflows.
2. Use the console or load the lab's temporary `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and `AWS_SESSION_TOKEN` into your local terminal. Set `AWS_REGION` and check the active account with `aws sts get-caller-identity`. For local Docker Compose, export these values in the terminal or use the Git-ignored `.env` based on `.env.example`. Compose forwards all three credential variables to `backend`. Use the supplied `LabRole` for Lambda. Tag lab resources with `Project` and `Owner`.
3. After creating the media bucket and the image Lambda in that region, configure an S3 event notification for `s3:ObjectCreated:*` with prefix `listings/`. The Lambda needs permission to receive events from that bucket. Upload a test image with a presigned PUT URL and verify that the function runs and saves the status and labels.
4. Connect the Lambdas to the private RDS instance endpoint (the diagram uses direct RDS access, not RDS Proxy). Provide `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` to the Lambda environment and ensure the Lambda security group can reach RDS on port 5432.

Use temporary lab credentials locally if a preconfigured OIDC role is unavailable. The CDK and OIDC setup below is for accounts that permit creating those IAM resources. Learner Lab uses the supplied lab roles.

## Planned release environments

| Environment | Account | Trigger | Approval |
| --- | --- | --- | --- |
| `dev` | dev account *(assumption: separate)* | Push to `main` | none |
| `staging` | staging account *(assumption: separate)* | Tag `rc-*` | none |
| `prod` | prod account *(assumption: separate)* | Tag `v*` | manual, 1 reviewer |

Region is selected with `AWS_REGION`, defaulting to `us-east-1`. Environment name is a CDK context value: `--context env=prod`.

## One-time setup for a CDK-enabled account

1. CDK bootstrap in each account/region:
   ```bash
   npx cdk bootstrap "aws://$ACCOUNT/${AWS_REGION:-us-east-1}"
   ```
2. Create the GitHub OIDC provider and a deploy role trusted by this repository:
   - `sts:AssumeRoleWithWebIdentity` scoped to `repo:ORG/REPO:ref:refs/heads/main` and tags.
   - Permissions: CloudFormation, S3 (CDK staging), Lambda, API Gateway, RDS, Secrets Manager, SES, IAM `PassRole` limited to CDK execution roles, CloudFront, Route 53.
3. Store the role ARN as the `AWS_DEPLOY_ROLE_ARN` repository variable per environment.
4. Request an ACM certificate in `us-east-1` for CloudFront (CloudFront requires that region) and validate it.
5. **Signing key**: `AuthStack` generates the 256-bit JWT signing secret in Secrets Manager. For rotation, a new version is written with a new `kid`, both keys are trusted during the overlap, then the old version is removed after `ACCESS_TOKEN_TTL_SECONDS + 60`.
6. **SES (optional)**: verify the sending domain, move the account out of the sandbox, and set `MAIL_FROM`. Without SES, reset and verification emails are disabled; the API still returns `202` and logs a warning.

No AWS access keys are stored in GitHub.

## Pipeline

```mermaid
flowchart LR
  P[Push / tag] --> V[Verify: lint, typecheck, unit, integration, build, e2e]
  V --> S[cdk synth]
  S --> D[Deploy stacks: dev]
  D --> M[Invoke MigrateLambda]
  M --> F[Sync frontend to S3 + invalidate CloudFront]
  F --> SM[Smoke tests]
  SM -->|tag v*| A[Manual approval]
  A --> PD[Deploy prod: same sequence]
```

Order matters: infrastructure → migrations → code that depends on the schema → frontend.

### Steps

1. **Verify** — see [TESTING.md](TESTING.md). A failure stops the pipeline.
2. **Synth** — `pnpm cdk synth --context env=$ENV`, artifact uploaded.
3. **Deploy stacks** — `pnpm cdk deploy --all --context env=$ENV --require-approval never --outputs-file outputs.json`.
4. **Migrate** — invoke the `MigrateLambda` and wait for success (`backend/migrate.js`, handler `migrate.handler`; the backend workflow deploys it and invokes it automatically):
   ```bash
   aws lambda invoke --function-name "$MIGRATE_FN" --payload '{"direction":"up"}' --cli-binary-format raw-in-base64-out /tmp/out.json
   jq -e '.ok == true' /tmp/out.json
   ```
   Give the function the same VPC/subnet/security-group access and database environment variables as the API Lambda. The function acquires an advisory lock, so concurrent deploys are safe. A failed migration aborts the pipeline before the API code that needs the new schema is promoted.
5. **Frontend** — build with `NEXT_PUBLIC_*` values read from stack exports, `aws s3 sync frontend/out s3://$WEB_BUCKET --delete`, then invalidate `/*`.
6. **Smoke** — `GET /health` returns 200; the smoke account can log in and `GET /me` succeeds; one published listing is returned by search; the site's `index.html` responds 200 with the expected build hash.
7. **Prod** — repeat 2–6 behind a manual approval with the same commit.

Rollback: redeploy the previous tag. CDK rolls back stack updates on failure. Database changes are forward-only, so a rollback never drops columns; deploy the previous Lambda code that still works with the expanded schema.

## Stack deployment notes

- `NetworkStack`, `DataStack`, `AuthStack`, `StorageStack` change rarely; they are deployed first and are safe to update independently.
- `AuthStack` creates the signing secret and optional SES identity. Updating the secret is a key rotation — see the one-time setup step.
- `ApiStack` deploys Lambda code via `NodejsFunction` with esbuild bundling. Keep the bundle deterministic (no timestamps in output).
- Lambda aliases: publish a version and point an alias (`live`) at it. Shift traffic gradually after smoke passes (CodeDeploy can automate this later).
- `WebStack` owns CloudFront. Certificate and DNS changes are the slowest operations; expect a distribution update to take several minutes.

## Configuration and secrets

| Value | Source |
| --- | --- |
| Database endpoint | Private RDS instance endpoint |
| DB credentials | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` Lambda environment variables |
| Media/web bucket names | `StorageStack` outputs |
| JWT signing secret | `AuthStack` → Secrets Manager; the ARN is passed as `AUTH_JWT_SECRET_ARN` |
| JWT issuer/audience | Non-secret CDK context → Lambda env |
| SES sender / identity | `AuthStack` → Lambda env |
| Rekognition thresholds | SSM Parameter Store, read at deploy and injected as env |
| Domain/cert | CDK context (`domainName`, `certificateArn`) |

Store database and JWT credentials in Secrets Manager. Pass secret ARNs to deployed Lambdas and keep secret values out of CDK context, `cdk.json`, and Lambda environment variables.

## Frontend deployment

- Build once per commit; the same artifact is promoted from staging to prod (no rebuild), with prod env values injected via a generated `config` endpoint or build-time flags per environment.
- `aws s3 sync` with `--cache-control` split: hashed assets `public,max-age=31536000,immutable`; HTML `no-cache`.
- Invalidate `/*` after sync (or use versioned HTML paths to avoid invalidation cost).

## Observability

| Signal | Where | Alert |
| --- | --- | --- |
| API error rate | API Gateway + Lambda errors | sustained 5xx → page |
| API latency | API Gateway | above the agreed target → warn |
| Login failures | Custom metric `AuthLoginFailure` | spike → warn (credential stuffing) |
| Refresh-token reuse | Custom metric `AuthTokenRefreshReuse` | any → warn (possible token theft) |
| Lambda throttles | CloudWatch | sustained throttle → warn |
| Ingester failures / DLQ depth | CloudWatch + SQS | any DLQ message → page |
| RDS CPU, connections, storage | CloudWatch | resource pressure → warn |
| Rekognition / SES errors | CloudWatch | repeated errors → warn |
| CloudFront errors / cache hit ratio | CloudWatch | elevated errors or low hit ratio → warn |
| Budget | AWS Budgets | configured thresholds → warn |

Dashboard: one CloudWatch dashboard per environment, defined in `ObservabilityStack`.

Logs: JSON, 30-day retention in dev, 90 days in prod (export to S3 if longer is needed). Query by `requestId`. Never log tokens, password hashes, or emails in plain text.

## Runbook

| Symptom | First checks | Action |
| --- | --- | --- |
| Site 503 | CloudFront origin errors, S3 bucket policy | Verify OAC and bucket policy; re-sync frontend |
| API 502/504 | Lambda timeouts, RDS connections | Check RDS CPU/connections; increase Lambda timeout or reduce concurrency |
| Login failures spike | `AuthLoginFailure` metric, WAF logs, lockout counts | Check credential stuffing; tighten rate limits/WAF; unlock affected accounts |
| Users suddenly logged out | `token_version` bump, signing-key rotation | Confirm the last auth deploy; announce the rotation |
| Refresh-token reuse alert | `AuthTokenRefreshReuse` metric, client logs | Treat as token theft; revoke the family, force re-login for the user |
| Uploads stuck `pending` | S3 event notification, DLQ depth, IAM on ingester | Replay DLQ messages; confirm bucket notification exists |
| Images wrongly `rejected` | Moderation threshold, Rekognition response | Lower threshold, re-run ingester for the image, manual admin override |
| Slow search | `pg_stat_statements`, missing index, large radius | Confirm GIST index is used (`EXPLAIN`), cap radius, analyze table |
| DB connections exhausted | RDS connections, Lambda pool size | Reduce Lambda concurrency and confirm the functions use the configured database endpoint |
| Cost spike | Cost Explorer by service | Check Rekognition call volume, VPC endpoint hours, and data transfer |

## Release checklist

- [ ] CI green on the exact commit.
- [ ] Migrations reviewed for locks; expand/contract followed.
- [ ] `dev` and `staging` smoke tests pass, including the auth round-trip.
- [ ] Load test passes at the agreed target (prod releases).
- [ ] Dashboard and alarms show no new noise.
- [ ] Rollback path verified (previous alias/version exists).
- [ ] Signing key rotation completed if scheduled (old `kid` removed after the overlap).
- [ ] Changelog entry and docs updated.

## Tagging

Tag Learner Lab resources with `Project=real-estate-portal` and `Owner=<team>`. The planned CDK stacks also set `Environment=<env>` and `ManagedBy=cdk`.

## Deploying image review and reprocessing

1. Apply migration `0003_image_moderation.sql` and deploy the updated API and image worker together. The image worker uses handler `ingester.handler` with the same database/VPC access as required by the API.
2. Set `IMAGE_INGESTER_FUNCTION_NAME` on the API Lambda to the worker name or ARN, and `MEDIA_BUCKET` on both functions. Verify the supplied role allows the API to invoke this function and the worker to read S3, call Rekognition, and access RDS. When using private subnets with no NAT, provide the required service endpoints, including the Lambda API for reprocessing delivery.
3. Keep the media bucket private. Review source URLs are signed for 300 seconds. Pending/rejected sources must be inaccessible through public bucket or CDN policies. New rejections retain their original file for Admin review. Plan retention and cleanup for rejected originals, and account for already-issued URL expiry when revoking access.
4. Keep the S3 `ObjectCreated` trigger with prefix `listings/`. The worker accepts both S3 events and versioned reprocessing events. Configure retry handling and a failed-event destination, then test duplicate delivery, a manual decision during processing, and a missing source.
5. A reprocess delivery failure returns `503` with a durable pending generation. Fix the permission/network/configuration issue and retry the same endpoint. After a `202`, inspect image detail and worker logs to confirm completion. AWS deployment and service connectivity remain to be verified.
