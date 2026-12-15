# AWS Architecture

This document describes the planned AWS architecture and CDK stacks. See [deployment status](DEPLOYMENT.md#current-status) for the resources previously updated by GitHub Actions.

## Accounts and regions

Deploy the course project to AWS Learner Lab. Use `us-east-1` by default or `us-west-2` if needed, and keep regional resources in the same selected region. The GitHub repository variable `AWS_REGION` overrides the workflows' default. CloudFront is a global service. Reuse the provided `LabRole` for Lambda and `LabInstanceProfile` if EC2 is used. Tag project resources with `Project` and `Owner`.

## Network

```mermaid
flowchart TB
  subgraph VPC["VPC 10.0.0.0/16"]
    subgraph AZ1["AZ a"]
      PUB1[Public subnet 10.0.0.0/24]
      PRIV1[Private subnet 10.0.10.0/24]
    end
    subgraph AZ2["AZ b"]
      PUB2[Public subnet 10.0.1.0/24]
      PRIV2[Private subnet 10.0.11.0/24]
    end
    NAT[NAT Gateway]
    ENDP[VPC endpoints: S3, Secrets Manager, SSM, CloudWatch Logs]
    LAM[Lambda: API + ingester]
    RDS[(RDS PostgreSQL 16 + PostGIS)]
    PROXY[RDS Proxy]
  end
  PUB1 --> NAT
  NAT --> IGW[Internet Gateway]
  LAM --> PRIV1
  LAM --> PROXY
  PROXY --> RDS
```

- Two AZs, one public and one private subnet per AZ. RDS subnet group spans both private subnets.
- Lambda functions run in the private subnets; they reach AWS APIs through **VPC interface endpoints** where available (S3 gateway endpoint, Secrets Manager, SSM, CloudWatch Logs) and through the **NAT Gateway** for everything else (Rekognition, SES).
- The **authorizer Lambda runs outside the VPC**: it only verifies a JWT and reads the signing secret, so it needs no database access and avoids VPC cold-start cost.
- RDS is private. With RDS Proxy, allow TCP 5432 from the Lambda security group to the proxy security group, and from the proxy security group to the database security group. If the lab cannot provision RDS Proxy, connect Lambda to the private RDS instance endpoint using credentials read from Secrets Manager. Allow TCP 5432 from the Lambda security group to the database security group for that path.
- One NAT Gateway in dev is acceptable; use one per AZ in prod if availability matters.

## Services

| Service | Configuration | Notes |
| --- | --- | --- |
| **CloudFront** | Origin access control to the web bucket; 404 → `/index.html` | HTTPS, caching, custom domain + ACM cert |
| **S3 — web** | Private, versioned | Holds the Next.js static export |
| **S3 — media** | Private, versioned, lifecycle to IA after 90 days, CORS for `PUT` from the site origin | Holds listing photos |
| **API Gateway** | HTTP API, stage `v1`, Lambda authorizer, per-route throttling | CORS restricted to the site origin |
| **Lambda — authorizer** | Node.js `nodejs22.x`, 256 MB, 2 s timeout, result cache 300 s | Verifies HS256 JWTs outside the VPC |
| **Lambda — API** | Node.js `nodejs22.x`, 512 MB, 10 s timeout, esbuild bundle | Handles all REST routes including `/auth/*` |
| **Lambda — ingester** | Node.js `nodejs22.x`, 1024 MB, 60 s timeout. Trigger on `s3:ObjectCreated:*` in the media bucket with object key prefix `listings/` | Keep the bucket and function in the same region |
| **Rekognition** | `DetectLabels` (MaxLabels 20, MinConfidence from env), `DetectModerationLabels` (MinConfidence 60) | Called by the ingester only |
| **RDS** | PostgreSQL 16, `db.t4g.micro` dev / `db.t4g.medium` prod, Multi-AZ in prod, 7-day PITR | `postgis`, `pg_trgm` extensions |
| **RDS Proxy** | IAM auth, 2 connections per Lambda concurrency target | Use if the lab supports the service and provides a compatible IAM role |
| **Secrets Manager** | Database credentials and the JWT signing key | RDS Proxy reads the database secret for the proxy path. Lambdas read it at runtime for direct RDS. |
| **SES** | *(optional)* Verified domain identity for reset/verification emails | If unset, tokens are logged locally only in `dev` |
| **CloudWatch** | Log groups per Lambda (30-day retention), alarms, dashboard | JSON structured logs |
| **X-Ray** | Active tracing on all Lambdas and API Gateway | Sampled in prod |
| **WAF** | *(optional, prod only)* AWS managed rule set on CloudFront | Blocks common exploits and bad bots |

## CDK stack layout

| Stack | Resources |
| --- | --- |
| `NetworkStack` | VPC, subnets, NAT, endpoints, security groups |
| `DataStack` | RDS instance, subnet group, parameter group, RDS Proxy, DB secret |
| `AuthStack` | JWT signing secret in Secrets Manager, optional SES domain identity and IAM policy |
| `StorageStack` | Web bucket, media bucket, bucket policies, CORS, lifecycle rules |
| `ApiStack` | API Gateway, API/authorizer/ingester Lambdas, S3 event notification, IAM roles |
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

### Upload and labeling

1. Browser calls `POST /listings/{id}/images` with file metadata.
2. API Lambda validates ownership and MIME type, writes a `pending` `listing_images` row, and returns a presigned `PUT` URL (5-minute expiry, key `listings/{listingId}/{imageId}.{ext}`).
3. Browser uploads directly to S3.
4. The media bucket sends `s3:ObjectCreated:*` notifications to the ingester Lambda for object keys starting with `listings/`.
5. Ingester calls `DetectLabels` and `DetectModerationLabels`.
6. If moderation confidence ≥ `MODERATION_BLOCK_THRESHOLD`, the image is marked `rejected`, the object is deleted, and the listing is flagged for review. Otherwise labels are written to `image_labels` and the image becomes `ready`.
7. The frontend polls `GET /listings/{id}` (or refreshes) to see labels.

### Search

1. Browser calls `GET /listings?lat=…&lng=…&radiusKm=…&q=…`.
2. API Lambda builds a parameterized SQL query against `listings` using PostGIS `ST_DWithin` and the `search_doc` index.
3. Results are returned with an opaque cursor.

## IAM

For Learner Lab, use the supplied roles and verify their permissions before deploying. The table lists permissions needed by the proposed architecture. RDS Proxy needs a role that the RDS service can assume and that can access its database secret. Use the direct private RDS connection if the lab does not provide a compatible role. GitHub OIDC requires a preconfigured deploy role.

| Role | Permissions |
| --- | --- |
| Authorizer Lambda | `secretsmanager:GetSecretValue` for the JWT signing secret, logs scoped to its log group, `xray:PutTraceSegments` |
| API Lambda | `s3:PutObject` on `media/listings/*` (presign), `s3:GetObject` on media, IAM database authentication via the proxy or `secretsmanager:GetSecretValue` for direct RDS, Secrets Manager read for the JWT secret, `ses:SendEmail` on the verified identity (if enabled), logs, X-Ray |
| Ingester Lambda | `s3:GetObject`, `s3:DeleteObject` on media, `rekognition:DetectLabels`, `rekognition:DetectModerationLabels`, IAM database authentication via the proxy or `secretsmanager:GetSecretValue` for direct RDS, logs, X-Ray |
| GitHub Actions | OIDC trust to a deploy role: `cloudformation:*`, `s3:*` on CDK staging bucket, `iam:PassRole` limited to CDK roles |
| CloudFront | OAC read on the web bucket only |

No wildcard `Action: "*"` or `Resource: "*"` in application roles. Presigned URLs are scoped to a single object key and expire in 5 minutes.

## Security

- TLS everywhere (CloudFront, API Gateway, RDS `sslmode=require`).
- S3 buckets block public access; only CloudFront reaches the web bucket.
- Encryption at rest: SSE-S3 by default; SSE-KMS if per-object audit is required.
- Media bucket key names are UUIDs; no user-controlled path segments.
- API Gateway throttling per route, with stricter limits on auth routes.
- Upload allowlist: `image/jpeg`, `image/png`, `image/webp`; max 15 MB enforced by presigned policy.
- Passwords: scrypt with `N=16384, r=8, p=1`, 16-byte salt; minimum 12 characters. Login lockout after 5 failures for 15 minutes.
- JWT signing key: 256-bit random value in Secrets Manager, rotated with overlapping `kid`s; access tokens expire in 15 minutes.
- Refresh tokens: opaque, only SHA-256 hashes stored, rotated on use, reuse revokes the session family.

## Cost

Fixed cost is dominated by RDS, RDS Proxy, and the NAT Gateway; usage cost comes from Lambda, S3, CloudFront, Rekognition, SES, and CloudWatch. At this scale, sizing and availability choices (single-AZ dev, Multi-AZ prod) matter more than request volume.

Estimate with the AWS pricing calculator before committing to a budget, and set an AWS Budgets alarm. Production costs more than dev because of Multi-AZ RDS, a second NAT Gateway, and higher traffic.

## Backup and recovery

- RDS automated backups: 7 days (dev), 14 days (prod); PITR enabled.
- Quarterly restore drill into a scratch account.
- S3 versioning on both buckets; media deletions are soft (versioned) for 30 days.
- `users`, `refresh_tokens`, and `one_time_tokens` live in RDS and are covered by PITR. There is no external identity provider to reconcile; the database is the source of truth.
