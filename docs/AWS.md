# AWS Architecture

This document describes the planned AWS architecture and CDK stacks.

## Accounts and regions

Deploy the course project to AWS Learner Lab. Use `us-east-1` by default or `us-west-2` if needed, and keep regional resources in the same selected region. The GitHub repository variable `AWS_REGION` overrides the workflows' default. CloudFront is a global service. Reuse the provided `LabRole` for Lambda and `LabInstanceProfile` if EC2 is used. Tag project resources with `Project` and `Owner`.

## Network

![AWS architecture diagram](diagram.png)

- Two AZs, one public and one private subnet per AZ. RDS subnet group spans both private subnets.
- RDS is not publicly accessible. Security group ingress only from the Lambda security group on 5432.
- API Gateway sends normal requests to the backend Lambda inside the VPC and routes image upload/object and processing requests plus `POST /emails/send` to `public_lambda` outside it. Public worker routes include creating presigned upload URLs, completing uploads, deleting images, Admin image detail/moderation/reprocess, email delivery, and S3 `ObjectCreated` events under `listings/`.
- `public_lambda` is the only function that interacts with S3, Rekognition, and Gmail SMTP: it creates presigned upload URLs, checks/reads/deletes media objects, calls Rekognition, and sends verification/reset emails. It invokes the private backend through IAM to authenticate/authorize callers, read or write database state, prepare email jobs, and record email completion. The backend performs database work only for these routes and needs no S3 Gateway Endpoint or NAT; the browser triggers email delivery through the public route so the private Lambda never invokes `public_lambda`.
- CloudFront serves the web and image buckets and fronts API Gateway.

## Services

| Service | Configuration | Notes |
| --- | --- | --- |
| **CloudFront** | Origin access control to the web bucket; 404 → `/index.html` | HTTPS, caching, custom domain + ACM cert |
| **S3 — web** | Private, versioned | Holds the Next.js static export |
| **S3 — media** | Private, versioned, lifecycle to IA after 90 days, CORS for `PUT` from the site origin | Holds listing photos |
| **API Gateway** | HTTP API, stage `v1`, Lambda authorizer, per-route throttling | CORS restricted to the site origin |
| **Lambda — authorizer** | Node.js `nodejs22.x`, 256 MB, 2 s timeout, result cache 300 s | Verifies HS256 JWTs outside the VPC |
| **Lambda — API** | Node.js `nodejs22.x`, 512 MB, 10 s timeout, esbuild bundle | Handles auth, listing/search/admin REST routes and all database reads/writes; no S3 or Rekognition access |
| **Lambda — public worker** | Node.js `nodejs22.x`, outside the project VPC. Receives the image upload/object and processing routes, `POST /emails/send`, S3 `ObjectCreated` for `listings/`, and `email.send` jobs | Only function with S3, Rekognition, and Gmail SMTP access; invokes the private backend for authentication, authorization, database work, `email.prepare`, and `email.complete` |
| **Rekognition** | `DetectLabels` (MaxLabels 20), `DetectModerationLabels` | Called by `public_lambda` |
| **RDS** | PostgreSQL 16, `db.t4g.micro` dev / `db.t4g.medium` prod, Multi-AZ in prod, 7-day PITR | `postgis`, `pg_trgm` extensions |
| **Secrets Manager** | Database credentials and the JWT signing key | Backend/authorizer Lambdas read credentials at runtime; `public_lambda` needs no database credentials |
| **Gmail SMTP** | External `smtp.gmail.com` with an app password stored in the public Lambda environment | `public_lambda` sends queued verification/reset emails; if unset, non-production environments log tokens |
| **CloudWatch** | Log groups per Lambda (30-day retention), alarms, dashboard | JSON structured logs |
| **X-Ray** | Active tracing on all Lambdas and API Gateway | Sampled in prod |
| **WAF** | *(optional, prod only)* AWS managed rule set on CloudFront | Blocks common exploits and bad bots |

## CDK stack layout

| Stack | Resources |
| --- | --- |
| `NetworkStack` | VPC, subnets, endpoints, security groups |
| `DataStack` | RDS instance, subnet group, parameter group, DB secret |
| `AuthStack` | JWT signing secret in Secrets Manager |
| `StorageStack` | Web bucket, media bucket, bucket policies, CORS, lifecycle rules |
| `ApiStack` | API Gateway, API/authorizer/public worker Lambdas, S3 event notification, IAM roles |
| `WebStack` | CloudFront distribution, OAC, ACM certificate, Route 53 record |
| `ObservabilityStack` | Alarms, dashboard, log retention |

Stack dependencies: `NetworkStack` → `DataStack` → `ApiStack`; `AuthStack` and `StorageStack` feed `ApiStack` and `WebStack`.

## Data flows

### Authentication

1. Browser calls `POST /auth/login` (public route, no authorizer) with email and password.
2. The API Lambda verifies the scrypt hash, creates a refresh-token family, and returns a 15-minute HS256 access token plus an opaque refresh token.
3. Subsequent protected calls carry `Authorization: Bearer <access-token>`.
4. API Gateway invokes the **authorizer Lambda**, which verifies the signature, `iss`, `aud`, and `exp` using the signing key from Secrets Manager and returns `{ userId, role, sid, ver }`.
5. The API Lambda loads the user and rejects stale tokens (`ver !== token_version`) or disabled accounts.
6. `POST /auth/refresh` rotates the refresh token and issues a new access token; reuse of a rotated token revokes the family.
7. Registration creates the pending row in RDS; the browser then calls `POST /emails/send` (routed to `public_lambda`), which invokes the backend `email.prepare` IAM operation to create the token and `email_jobs` row, sends the email through Gmail SMTP, and reports completion back through the `email.complete` IAM operation.

### Upload and labeling

1. Browser calls `POST /listings/{id}/images` with file metadata; API Gateway routes it to the public image Lambda.
2. The public image Lambda invokes the API Lambda to validate ownership and MIME type, enforce the 30-image limit, and write a `pending` `listing_images` row with the S3 key. Using its S3 permissions, the public image Lambda returns a presigned `PUT` URL (5-minute expiry, key `listings/{listingId}/{imageId}.{ext}`).
3. Browser uploads directly to the S3 media bucket.
4. The media bucket sends `s3:ObjectCreated:*` notifications to the public image Lambda for object keys starting with `listings/`.
5. The public image Lambda asks the backend for pending work, reads the S3 object, calls `DetectLabels` and `DetectModerationLabels`, and submits the result to the backend for database persistence.
6. If moderation confidence ≥ `MODERATION_BLOCK_THRESHOLD`, the backend marks the image `rejected` and the private source is retained for Admin review. Otherwise labels are written to `image_labels` and the image becomes `ready`.
7. The frontend polls `GET /listings/{id}` (or refreshes) to see labels.

### Search

1. Browser calls `GET /listings?lat=…&lng=…&radiusKm=…&q=…`.
2. API Lambda builds a parameterized SQL query against `listings` using PostGIS `ST_DWithin` and the `search_doc` index.
3. Results are returned with an opaque cursor.

## IAM

For Learner Lab, use the supplied roles and verify their permissions before deploying. The table lists permissions needed by the proposed architecture. The backend Lambdas connect directly to the private RDS instance endpoint and read database credentials from the configured environment/Secrets Manager. `public_lambda` runs outside the VPC, calls S3 and Rekognition, and invokes the backend over IAM for authorization and database work. GitHub OIDC requires a preconfigured deploy role.

| Role | Permissions |
| --- | --- |
| Authorizer Lambda | `secretsmanager:GetSecretValue` for the JWT signing secret, logs scoped to its log group, `xray:PutTraceSegments` |
| API Lambda | Access to the private RDS endpoint (database credentials from env or Secrets Manager), Secrets Manager read for the JWT secret, logs, X-Ray. No S3, Rekognition, Gmail, or outbound Lambda invoke permissions. |
| Public worker Lambda | `s3:PutObject` on media `listings/*` (presign), `s3:GetObject` and `s3:GetObjectVersion` on media `listings/*`, `s3:DeleteObject` on media `listings/*`, `rekognition:DetectLabels`, `rekognition:DetectModerationLabels`, `lambda:InvokeFunction` on the backend and itself, logs, X-Ray |
| GitHub Actions | OIDC trust to a deploy role: `cloudformation:*`, `s3:*` on CDK staging bucket, `iam:PassRole` limited to CDK roles |
| CloudFront | OAC read on the web bucket only |

No wildcard `Action: "*"` or `Resource: "*"` in application roles. Presigned URLs are scoped to a single object key and expire in 5 minutes.

## Security

- TLS everywhere (CloudFront, API Gateway, RDS `sslmode=require`).
- S3 buckets block public access; only CloudFront reaches the web bucket.
- Encryption at rest: SSE-S3 by default; SSE-KMS if per-object audit is required.
- Media bucket key names are UUIDs; no user-controlled path segments.
- API Gateway throttling per route, with stricter limits on auth routes.
- Upload allowlist: `image/jpeg`, `image/png`; max 5 MiB validated by the public image Lambda before presigning and during processing.
- Passwords: scrypt with `N=16384, r=8, p=1`, 16-byte salt; minimum 12 characters. Login lockout after 5 failures for 15 minutes.
- JWT signing key: 256-bit random value in Secrets Manager, rotated with overlapping `kid`s; access tokens expire in 15 minutes.
- Refresh tokens: opaque, only SHA-256 hashes stored, rotated on use, reuse revokes the session family.

## Cost

Fixed cost is dominated by RDS; usage cost comes from Lambda, S3, CloudFront, Rekognition, and CloudWatch. At this scale, sizing and availability choices (single-AZ dev, Multi-AZ prod) matter more than request volume.

Estimate with the AWS pricing calculator before committing to a budget, and set an AWS Budgets alarm. Production costs more than dev because of Multi-AZ RDS, higher traffic, and VPC interface endpoints.

## Backup and recovery

- RDS automated backups: 7 days (dev), 14 days (prod); PITR enabled.
- Quarterly restore drill into a scratch account.
- S3 versioning on both buckets; media deletions are soft (versioned) for 30 days.
- `users`, `refresh_tokens`, and `one_time_tokens` live in RDS and are covered by PITR. There is no external identity provider to reconcile; the database is the source of truth.
