# AWS Architecture

The AWS infrastructure is defined in Terraform ([`main.tf`](../main.tf), [`variables.tf`](../variables.tf)). This document summarizes the provisioned resources, data flows, IAM, and operational settings.

![AWS architecture diagram](diagram.png)

## Network

- VPC `10.0.0.0/16` across two availability zones, with a public and private subnet in each AZ.
- Public subnets route to an internet gateway. Private subnets have no NAT or internet route; their Lambdas reach only RDS.
- RDS is not publicly accessible. Its security group allows port `5432` only from the Lambda security group, and its subnet group spans the private subnets.
- API Gateway sends the default route to the private backend Lambda inside the VPC and the image/email routes to the public worker Lambda outside the VPC.
- CloudFront serves only the private web bucket through Origin Access Control. API Gateway and the media bucket are reached directly.

### API Gateway routes

HTTP API stage `v1` with `auto_deploy = true`, default throttling burst `10` and rate `1000`, and CORS for the configured site origin (`SiteOrigin`, or the CloudFront domain when empty). Methods: `GET, POST, PATCH, DELETE, OPTIONS`; headers: `Authorization, Content-Type`.

Public worker routes (outside the VPC):

- `POST /listings/{id}/images`
- `POST /listings/{id}/images/upload`
- `POST /listings/{id}/images/{imageId}/complete`
- `DELETE /listings/{id}/images/{imageId}`
- `GET /admin/images/{imageId}`
- `PATCH /admin/images/{imageId}/moderation`
- `POST /admin/images/{imageId}/reprocess`
- `POST /emails/send`

All other routes use the `$default` route to the backend Lambda. A JWT Lambda authorizer is not configured; the backend validates bearer tokens in its Express auth middleware.

## Services

| Service | Configuration | Notes |
| --- | --- | --- |
| **CloudFront** | Origin Access Control to the web bucket, default certificate, SPA fallback (403/404 → `/index.html` with 200) | Serves the Next.js static export |
| **S3 — web** | Private, versioned, SSE-S3, bucket policy limited to CloudFront OAC | Holds the static site |
| **S3 — media** | Private, versioned, SSE-S3, lifecycle to Standard-IA after 90 days and noncurrent version expiry after 30 days, CORS for `PUT`/`GET`/`HEAD` from the site origin, `ObjectCreated` events under `listings/` → public worker | Holds listing photos |
| **API Gateway** | HTTP API, stage `v1`, `$default` backend route plus explicit public worker routes | CORS restricted to the site origin |
| **Lambda — backend** | `nodejs22.x`, 512 MB, 10 s timeout, in private subnets, X-Ray active | Express app for auth, listing/search/admin APIs and database work; no S3, Rekognition, or Gmail access |
| **Lambda — public worker** | `nodejs22.x`, 512 MB, 60 s timeout, outside the VPC, X-Ray active | Handles image upload/object routes, Admin image detail/moderation/reprocess, `POST /emails/send`, S3 `ObjectCreated`, and S3/Rekognition/Gmail SMTP calls |
| **Lambda — migrate** | `nodejs22.x`, 512 MB, 60 s timeout, in private subnets, X-Ray active | Applies database migrations and bootstraps the admin account |
| **RDS** | PostgreSQL 16, `db.t3.micro` default, 20 GB gp3, encrypted, single-AZ default, 7-day backup retention default, `rds.force_ssl = 1`, `pg_stat_statements` preloaded | `postgis` and `pg_trgm` extensions; no RDS Proxy |
| **Secrets Manager** | `db-credentials` and `jwt-signing-key` secrets | Lambda environments currently receive the DB credentials and JWT secret directly from Terraform variables/random password |
| **Rekognition** | `DetectLabels` and `DetectModerationLabels` | Called by `public_lambda` |
| **Gmail SMTP** | `smtp.gmail.com` with `GMAIL_USER` and `GMAIL_APP_PASSWORD` in the public worker environment | Sends verification and password-reset emails |
| **CloudWatch** | 30-day log groups per Lambda, error alarms for backend/public worker, RDS CPU alarm, dashboard | JSON logs |
| **X-Ray** | Active tracing on all three Lambdas | |

Not provisioned: WAF, ACM/custom domain, CloudFront distribution for the API or media bucket, API Gateway authorizer Lambda, API Gateway access logs.

## Data flows

### Authentication

1. Browser calls `POST /auth/login`; API Gateway invokes the backend Lambda.
2. The backend verifies the scrypt hash, creates a refresh-token family, and returns an HS256 access token plus an opaque refresh token.
3. Protected calls send `Authorization: Bearer <access-token>`. The backend middleware verifies the signature, `iss`, `aud`, and `exp`, loads the user, and rejects disabled accounts, unverified email, or stale `token_version`.
4. `POST /auth/refresh` rotates the refresh token; reuse of a rotated token revokes the family.
5. Registration writes a `pending_registrations` row. The browser calls `POST /emails/send` (public worker), which invokes the backend `email.prepare` IAM operation to create the token and `email_jobs` row, sends through Gmail SMTP, and reports completion through `email.complete`.

### Upload and labeling

1. Browser calls `POST /listings/{id}/images` (or `/images/upload`); API Gateway routes it to the public worker.
2. The public worker invokes the backend to validate ownership/metadata, enforce the 30-image limit, and create the `pending` `listing_images` row. It then returns a presigned `PUT` URL (5-minute expiry, key `listings/{listingId}/{imageId}.{ext}`) or stores the raw upload bytes.
3. Browser uploads directly to the media bucket.
4. The bucket sends `ObjectCreated` events under `listings/` to the public worker.
5. The public worker asks the backend for pending work, reads the object, and calls Rekognition `DetectLabels` and `DetectModerationLabels`.
6. If moderation confidence meets `MODERATION_BLOCK_THRESHOLD`, the image is marked `rejected` and the source is retained. Otherwise labels are stored and the image becomes `ready`.
7. The frontend polls or calls the `complete` endpoint to see labels and status.

### Search

1. Browser calls `GET /listings` with text, geo, price, area, type, sort, cursor, and limit parameters.
2. The backend builds a parameterized PostGIS/full-text SQL query against RDS and returns published listings with an opaque cursor.

### Database migrations

CI deploys the migrate Lambda, invokes `{ "action": "migrate" }`, then `{ "action": "init-admin" }`. The Lambda runs inside the VPC and applies migrations with the same runner used locally.

## IAM

| Role | Permissions |
| --- | --- |
| Backend Lambda | CloudWatch Logs (own log group), X-Ray write, VPC ENI create/describe/delete |
| Public worker Lambda | CloudWatch Logs (own log group), X-Ray write, `s3:GetObject`/`GetObjectVersion`/`PutObject`/`DeleteObject` on `media/listings/*`, `rekognition:DetectLabels`, `rekognition:DetectModerationLabels`, `lambda:InvokeFunction` on the backend and itself |
| Migrate Lambda | CloudWatch Logs (own log group), X-Ray write, VPC ENI create/describe/delete |
| GitHub Actions | OIDC role assumption configured through workflow variables |
| CloudFront | OAC read on the web bucket only |

## Security

- TLS via CloudFront/API Gateway; RDS enforces SSL and the backend uses `DB_SSL=true`.
- S3 buckets block public access; CloudFront reaches the web bucket only through OAC.
- Encryption at rest: SSE-S3 on both buckets; RDS storage encrypted.
- Media keys use UUID path segments only.
- Passwords: scrypt (`N=16384, r=8, p=1`, 16-byte salt), 12-character minimum, login lockout after 5 failures for 15 minutes.
- JWT: HS256 with a Terraform-generated 64-character secret, `iss`/`aud`/`exp` verified in the backend, 15-minute access token lifetime.
- Refresh tokens: opaque, SHA-256 hashed in RDS, rotated on use, reuse revokes the family.

## Cost and recovery

- Fixed cost is dominated by RDS; usage cost comes from Lambda, API Gateway, S3, CloudFront, Rekognition, and CloudWatch.
- RDS automated backups default to 7 days; set `RDS_backup_retention_period` and `RDS_multi_az` per environment.
- S3 versioning is enabled on both buckets; media noncurrent versions expire after 30 days.
- `users`, `refresh_tokens`, `one_time_tokens`, listings, and image metadata live in RDS and are covered by automated backups/PITR.
