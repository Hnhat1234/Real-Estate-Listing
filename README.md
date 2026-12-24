# Real Estate Listing Portal

## Planned Features

- Create, edit, publish, and archive property listings.
- Upload photos with presigned S3 URLs (browser-to-S3, no proxy through the API).
- Automatic image labeling and content moderation via Amazon Rekognition.
- Location search by radius and bounding box, plus full-text search over title/description/address.
- Filters (price, bedrooms, bathrooms, area, property type) and sorting.
- Self-managed email/password authentication: JWT access tokens, rotating refresh tokens, roles (`user`, `agent`, `admin`), and edit access scoped to the listing owner.
- Seller dashboard, image gallery, and map view.

## Tech Stack

| Layer | Technology | Notes |
| --- | --- | --- |
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS | Static export, hosted on S3 + CloudFront |
| Maps | MapLibre GL JS + OpenStreetMap tiles | Avoids Google Maps licensing cost |
| Backend | Node.js 20.9+ on AWS Lambda | `nodejs22.x` runtime recommended (Node.js 16 is EOL) |
| API | Amazon API Gateway (HTTP API) | Lambda authorizer validating self-issued JWTs |
| Auth | Custom JWT (HS256) + opaque refresh tokens | scrypt password hashing; no managed identity provider |
| AI/ML | Amazon Rekognition | `DetectLabels` + `DetectModerationLabels` |
| Database | Amazon RDS for PostgreSQL 16 + PostGIS | Direct RDS access from Lambda inside the VPC; no RDS Proxy |
| Storage | Amazon S3 | Media bucket, private, presigned access |
| Infrastructure | AWS CDK v2 (TypeScript) | Planned infrastructure as code |
| CI/CD | GitHub Actions + OIDC | No long-lived AWS keys |
| Observability | CloudWatch + AWS X-Ray | Structured JSON logs |

## Planned Architecture

```mermaid
flowchart LR
  U[Users] --> CF[CloudFront]
  CF --> S3W[(S3: Website bucket)]
  CF --> S3I[(S3: Image bucket)]
  CF --> APIGW[API Gateway]
  APIGW -->|Image upload and processing routes| L[Lambda: public image]
  L --> REK[Amazon Rekognition]
  APIGW -->|Invoke Lambda| VPC

  subgraph VPC["VPC: 10.0.0.0/16"]
    subgraph AZA[AZ A]
      PUBA["Public subnet 10.0.0.0/24"]
      subgraph PRIVA["Private subnet 10.0.10.0/24"]
        LA[Lambda: backend] --> RDSA[(RDS)]
      end
    end
    subgraph AZB[AZ B]
      PUBB["Public subnet 10.0.1.0/24"]
      subgraph PRIVB["Private subnet 10.0.11.0/24"]
        LB[Lambda: backend] --> RDSB[(RDS)]
      end
    end
  end
```

CloudFront fronts the website bucket, image bucket, and API Gateway. API Gateway invokes the backend Lambda inside the VPC (direct RDS access, no RDS Proxy) for auth, listing/search/admin APIs, and database work, and the public Lambda outside the VPC for image upload/object and processing routes. The public Lambda is the only function that interacts with S3, Rekognition, and Gmail SMTP (presigned uploads, media object checks/reads/deletes, `DetectLabels`/`DetectModerationLabels`, and queued verification/reset emails); it invokes the private backend for authentication, authorization, and database reads/writes, including email job completion. The browser uploads photos directly to S3, and S3 `ObjectCreated` events under `listings/` also trigger the public Lambda. See [AWS architecture](docs/AWS.md).

## Directory Structure

```
.github/      CI/CD workflows
aws/          Placeholder for the planned AWS CDK app
database/     Initial PostgreSQL and PostGIS schema
backend/      Node.js Lambda service
frontend/     Next.js app (static build for S3)
docs/         Architecture, design, and operational documentation
scripts/      Local development and release helper scripts
public_lambda/ Public Lambda for S3 uploads/objects, Rekognition, and Gmail SMTP email jobs.
```

## Getting Started

Prerequisites:

- Node.js 20.9+ and pnpm 9+
- Docker (local PostgreSQL + PostGIS)
- AWS CLI v2 and AWS CDK v2
- An AWS Learner Lab account for the course deployment

## Configuration

Environment variables:

| Variable | Scope | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | frontend | API Gateway base URL |
| `NEXT_PUBLIC_MAP_TILE_URL` | frontend | Map tile source |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | frontend | Google Maps API key (Maps JavaScript + Embed APIs) |
| `DB_HOST` / `DB_NAME` / `DB_USER` | backend | Local PostgreSQL or the private RDS instance endpoint. Load the DB user and password from Secrets Manager for deployed Lambdas. |
| `MEDIA_BUCKET` | backend | Media bucket name |
| `AUTH_JWT_SECRET` | backend | Local-only signing key; deployed value comes from Secrets Manager |
| `AUTH_JWT_SECRET_ARN` | backend | Secrets Manager ARN of the HS256 signing key |
| `AUTH_JWT_ISSUER` / `AUTH_JWT_AUDIENCE` | backend | Token `iss` / `aud` claims |
| `ACCESS_TOKEN_TTL_SECONDS` | backend | Access token lifetime (default 900) |
| `REFRESH_TOKEN_TTL_DAYS` | backend | Refresh token lifetime (default 30) |
| `SITE_URL` | backend | Public site origin used in email links (default `WEB_ORIGIN`) |
| `EMAIL_SENDER_FUNCTION_NAME` | backend | Public Lambda function name that sends email jobs |
| `GMAIL_USER` | public_lambda | Gmail address used as the SMTP sender |
| `GMAIL_APP_PASSWORD` | public_lambda | Gmail app password for SMTP authentication |
| `REKOGNITION_MIN_CONFIDENCE` | backend | Label confidence cutoff (default 75) |
| `MODERATION_BLOCK_THRESHOLD` | backend | Moderation action cutoff (default 80) |
| `LOG_LEVEL` | backend | `debug` / `info` / `warn` / `error` |

## Testing

After installing dependencies, run `npm run build` and `npm test` in `backend/` for syntax checks and the Lambda health test. In `frontend/main/`, run `pnpm build`, `pnpm lint`, and `pnpm exec tsc --noEmit` to check the static site.

The planned integration and end-to-end tests are described in [docs/TESTING.md](docs/TESTING.md).

## Deployment

The course deployment defaults to `us-east-1`. Set `AWS_REGION` to `us-west-2` if using that region for all regional resources. Both GitHub Actions workflows give the repository variable `AWS_REGION` precedence over their `us-east-1` default. Use the provided `LabRole` for Lambda.

## Documentation

- [docs/PLANS.md](docs/PLANS.md): roadmap, milestones, decisions, and open questions.
- [docs/AWS.md](docs/AWS.md): AWS architecture, networking, IAM, and cost.
- [docs/API.md](docs/API.md): REST API design, authentication endpoints, and contracts.
- [docs/DATABASE.md](docs/DATABASE.md): schema, indexes, migrations, PostGIS usage.
- [docs/BACKEND.md](docs/BACKEND.md): Lambda service structure, JWT auth implementation, and media pipeline.
- [docs/FRONTEND.md](docs/FRONTEND.md): Next.js rendering strategy, routes, and components.
- [docs/TESTING.md](docs/TESTING.md): test strategy and tooling.

## Status

The repo has an Express Lambda handler serving `GET /health`, authentication, listing CRUD and public listing APIs, and listing-image management. Rekognition processing is packaged separately under `public_lambda`. The Next.js app currently contains auth pages and a dashboard shell; listing UI pages are planned. GitHub Actions previously updated Lambda and API Gateway and synced the static site to S3 in `ap-southeast-2`. The Learner Lab deployment is unverified. CDK stacks are still planned.

## Contributing

- Keep changes scoped and typed; no `any` without justification.
- Run the checks under [Testing](#testing) before opening a PR.
- Update the relevant `docs/` file when a design decision changes.

## License

TBD.
