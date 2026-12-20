# AWS Architecture

This document describes the planned AWS architecture and CDK stacks. See [deployment status](DEPLOYMENT.md#current-status) for the resources previously updated by GitHub Actions.

The media pipeline has a separate [prepared CloudFormation template and offline configuration](../aws/media/README.md). It reuses LabRole and existing VPC/RDS resources. This preparation has not deployed AWS resources; the CDK stack layout below remains a broader design.

## Accounts and regions

Deploy the course project to AWS Learner Lab. Use `us-east-1` by default or `us-west-2` if needed, and keep regional resources in the same selected region. The GitHub repository variable `AWS_REGION` overrides the workflows' default. CloudFront is a global service. Reuse the provided `LabRole` for Lambda and `LabInstanceProfile` if EC2 is used. Tag project resources with `Project` and `Owner`.

## Network

![Planned website, API and image-processing flows](diagram.png)

[Editable Draw.io source](diagram.drawio)

The overview follows the current backend and prepared media template: authentication runs in the API Lambda, and both API and image processing connect directly to RDS. It omits subnet details, service endpoints, logs, and the failed-event queue for readability. It is a deployment design, not evidence that the full flow has run on AWS.

- Two AZs, one public and one private subnet per AZ. RDS subnet group spans both private subnets.
- RDS is not publicly accessible. Security group ingress only from the Lambda security group on 5432.
- The API and ingester Lambdas are intended to run inside the VPC for RDS access. Authentication currently runs in API middleware; a separate Lambda authorizer is a possible extension.
- The no-NAT design needs an S3 gateway endpoint and interface endpoints for Rekognition and SQS, plus the Lambda API for reprocessing requests. Other service endpoints depend on the features enabled. These network resources still need configuration and verification.
- CloudFront for serving S3 and interact with API Gateway.

## Services

| Service | Configuration | Notes |
| --- | --- | --- |
| **CloudFront** | Origin access control to the web bucket; 404 → `/index.html` | HTTPS, caching, custom domain + ACM cert |
| **S3 — web** | Private, versioned | Holds the Next.js static export |
| **S3 — media** | Private, versioned, lifecycle to IA after 90 days, CORS for `PUT` from the site origin | Holds listing photos |
| **API Gateway** | HTTP API, stage `v1`; authentication handled by the API Lambda | CORS restricted to the site origin; throttling requires deployment verification |
| **Lambda — authorizer** | Optional future extension | Not implemented or wired into the current API |
| **Lambda — API** | Node.js `nodejs22.x`, 512 MB, 10 s timeout, ZIP package | Handles REST routes and authentication, including `/auth/*` |
| **Lambda — ingester** | Node.js `nodejs22.x`, 1024 MB, 60 s timeout. Trigger on `s3:ObjectCreated:*` in the media bucket with object key prefix `listings/` | Keep the bucket and function in the same region |
| **Rekognition** | `DetectLabels` (MaxLabels 20, MinConfidence from env), `DetectModerationLabels` (MinConfidence 60) | Called by the ingester and the API's upload-completion fallback |
| **RDS** | PostgreSQL 16, `db.t4g.micro` dev / `db.t4g.medium` prod, Multi-AZ in prod, 7-day PITR | `postgis`, `pg_trgm` extensions |
| **Secrets Manager** | Prepared media template resolves database credentials into the worker environment at deployment | API DB credentials and JWT key currently come from environment variables; runtime secret retrieval is not implemented |
| **SQS — image failures** | Prepared asynchronous failure destination for the image worker | Requires worker permission to send messages; not shown in the overview |
| **SES** | *(optional)* Verified domain identity for reset/verification emails | If unset, tokens are logged locally only in `dev` |
| **CloudWatch** | Log groups per Lambda (30-day retention), alarms, dashboard | JSON structured logs |
| **X-Ray** | Active tracing on all Lambdas and API Gateway | Sampled in prod |
| **WAF** | *(optional, prod only)* AWS managed rule set on CloudFront | Blocks common exploits and bad bots |

## CDK stack layout (planned)

| Stack | Resources |
| --- | --- |
| `NetworkStack` | VPC, subnets, endpoints, security groups |
| `DataStack` | RDS instance, subnet group, parameter group, DB secret |
| `AuthStack` | JWT signing secret in Secrets Manager, optional SES domain identity and IAM policy |
| `StorageStack` | Web bucket, media bucket, bucket policies, CORS, lifecycle rules |
| `ApiStack` | API Gateway, API/ingester Lambdas, S3 event notification, existing LabRole bindings; optional future authorizer |
| `WebStack` | CloudFront distribution, OAC, ACM certificate, Route 53 record |
| `ObservabilityStack` | Alarms, dashboard, log retention |

Stack dependencies: `NetworkStack` → `DataStack` → `ApiStack`; `AuthStack` and `StorageStack` feed `ApiStack` and `WebStack`.

## Data flows

### Authentication

1. Browser calls `POST /auth/login` with email and password.
2. The API Lambda verifies the scrypt hash, creates a refresh-token family, and returns a 15-minute HS256 access token plus an opaque refresh token.
3. Subsequent protected calls carry `Authorization: Bearer <access-token>`.
4. API Gateway forwards the request to the API Lambda. Its authentication middleware verifies the access token using the configured environment key.
5. The API Lambda loads the user, checks the current role, and rejects stale tokens (`ver !== token_version`) or disabled accounts.
6. `POST /auth/refresh` rotates the refresh token and issues a new access token; reuse of a rotated token revokes the family.

### Upload and labeling

1. Browser calls `POST /listings/{id}/images` with file metadata.
2. API Lambda validates ownership and MIME type, writes a `pending` `listing_images` row, and returns a presigned `PUT` URL (5-minute expiry, key `listings/{listingId}/{imageId}.{ext}`).
3. Browser uploads directly to S3.
4. The media bucket sends `s3:ObjectCreated:*` notifications to the ingester Lambda for object keys starting with `listings/`.
5. Ingester calls `DetectLabels` and `DetectModerationLabels`.
6. If moderation confidence ≥ `MODERATION_BLOCK_THRESHOLD`, the image is marked `rejected`, the private source is retained for Admin review. Otherwise labels are written to `image_labels` and the image becomes `ready`.
7. The frontend polls `GET /listings/{id}` (or refreshes) to see labels.

### Search

1. Browser calls `GET /listings?lat=…&lng=…&radiusKm=…&q=…`.
2. API Lambda builds a parameterized SQL query against `listings` using PostGIS `ST_DWithin` and the `search_doc` index.
3. Results are returned with an opaque cursor.

## IAM

For Learner Lab, use the supplied roles and verify their permissions before deploying. The table lists permissions needed by the proposed architecture. Lambdas connect directly to the private RDS instance endpoint and read database credentials from the configured environment/Secrets Manager. GitHub OIDC requires a preconfigured deploy role.

| Role | Permissions |
| --- | --- |
| API Lambda | S3 object PUT/GET/DELETE scoped to `listings/*`, both Rekognition detection actions for fallback completion, invocation of the ingester, private RDS access, logs, and VPC ENI permissions |
| Ingester Lambda | S3 GET scoped to `listings/*`, both Rekognition detection actions, SQS send to the failure destination, private RDS access, logs, and VPC ENI permissions |
| GitHub Actions | OIDC trust to a deploy role: `cloudformation:*`, `s3:*` on CDK staging bucket, `iam:PassRole` limited to CDK roles |
| CloudFront | OAC read on the web bucket only |

Avoid wildcard actions and scope resource ARNs wherever supported. The standard image-label/moderation calls and Lambda VPC ENI permissions need wildcard resources; review the generated media-role policy reference against the supplied LabRole. Presigned URLs are scoped to a single object key and expire in 5 minutes.

## Security

- TLS everywhere (CloudFront, API Gateway, RDS `sslmode=require`).
- S3 buckets block public access; only CloudFront reaches the web bucket.
- Encryption at rest: SSE-S3 by default; SSE-KMS if per-object audit is required.
- Media bucket key names are UUIDs; no user-controlled path segments.
- API Gateway throttling per route, with stricter limits on auth routes.
- Upload allowlist: `image/jpeg`, `image/png`; max 5 MiB validated before presigning and during processing.
- Passwords: scrypt with `N=16384, r=8, p=1`, 16-byte salt; minimum 12 characters. Login lockout after 5 failures for 15 minutes.
- The API reads its JWT key from `AUTH_JWT_SECRET`; access tokens expire in 15 minutes by default. Secret retrieval and overlapping-key rotation are future work.
- Refresh tokens: opaque, only SHA-256 hashes stored, rotated on use, reuse revokes the session family.

## Cost

Fixed cost is dominated by RDS; usage cost comes from Lambda, S3, CloudFront, Rekognition, SES, and CloudWatch. At this scale, sizing and availability choices (single-AZ dev, Multi-AZ prod) matter more than request volume.

Estimate with the AWS pricing calculator before committing to a budget, and set an AWS Budgets alarm. Production costs more than dev because of Multi-AZ RDS, higher traffic, and VPC interface endpoints.

## Backup and recovery

- RDS automated backups: 7 days (dev), 14 days (prod); PITR enabled.
- Quarterly restore drill into a scratch account.
- S3 versioning on both buckets; media deletions are soft (versioned) for 30 days.
- `users`, `refresh_tokens`, and `one_time_tokens` live in RDS and are covered by PITR. There is no external identity provider to reconcile; the database is the source of truth.
