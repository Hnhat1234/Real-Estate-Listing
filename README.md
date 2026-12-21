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
| Database | Amazon RDS for PostgreSQL 16 + PostGIS | RDS Proxy if available in the lab |
| Storage | Amazon S3 | Media bucket, private, presigned access |
| Infrastructure | AWS CDK v2 (TypeScript) | Planned infrastructure as code |
| CI/CD | GitHub Actions + OIDC | No long-lived AWS keys |
| Observability | CloudWatch + AWS X-Ray | Structured JSON logs |

## Planned Architecture

```mermaid
flowchart LR
  U[Browser] -->|HTTPS| CF[CloudFront]
  CF --> S3W[(S3: web assets)]
  U -->|REST API| APIGW[API Gateway]
  APIGW -.->|bearer token| AU[Lambda authorizer]
  AU -.->|signing key| SM[(Secrets Manager)]
  APIGW --> L[Lambda: API]
  L --> P[(RDS Proxy)]
  P --> DB[(RDS PostgreSQL/PostGIS)]
  L -.->|returns presigned URL via API Gateway| U
  U -->|PUT presigned| S3M[(S3: media)]
  APIGW -->|Image completion and reprocess| LI[Public Lambda: image processing]
  S3M -->|ObjectCreated on listings/| LI
  LI --> R[Rekognition]
  LI -->|Authorize and save results| L
```

The browser uploads photos directly to S3. The public image Lambda receives events under `listings/` and the existing image completion and reprocess routes. It calls Rekognition and sends results to the private backend. Other API requests go directly to the backend. See [public image Lambda setup](public_lambda/README.md).

## Directory Structure

```
.github/      CI/CD workflows
aws/          Placeholder for the planned AWS CDK app
database/     Initial PostgreSQL and PostGIS schema
backend/      Node.js Lambda service
frontend/     Next.js app (static build for S3)
docs/         Architecture, design, and operational documentation
scripts/      Local development and release helper scripts
public_lambda/ Public lambda to interact with Public API endpoints.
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
| `DB_HOST` / `DB_NAME` / `DB_USER` | backend | Local PostgreSQL or the planned RDS Proxy IAM connection. For direct private RDS, use the instance endpoint and load the DB user and password from Secrets Manager. |
| `MEDIA_BUCKET` | backend | Media bucket name |
| `AUTH_JWT_SECRET` | backend | Local-only signing key; deployed value comes from Secrets Manager |
| `AUTH_JWT_SECRET_ARN` | backend | Secrets Manager ARN of the HS256 signing key |
| `AUTH_JWT_ISSUER` / `AUTH_JWT_AUDIENCE` | backend | Token `iss` / `aud` claims |
| `ACCESS_TOKEN_TTL_SECONDS` | backend | Access token lifetime (default 900) |
| `REFRESH_TOKEN_TTL_DAYS` | backend | Refresh token lifetime (default 30) |
| `REKOGNITION_MIN_CONFIDENCE` | backend | Label confidence cutoff (default 75) |
| `MODERATION_BLOCK_THRESHOLD` | backend | Moderation action cutoff (default 80) |
| `LOG_LEVEL` | backend | `debug` / `info` / `warn` / `error` |

## Testing

After installing dependencies, run `npm run build` and `npm test` in `backend/` for syntax checks and the Lambda health test. In `frontend/main/`, run `pnpm build`, `pnpm lint`, and `pnpm exec tsc --noEmit` to check the static site.

The planned integration and end-to-end tests are described in [docs/TESTING.md](docs/TESTING.md).

## Deployment

The course deployment defaults to `us-east-1`. Set `AWS_REGION` to `us-west-2` if using that region for all regional resources. Both GitHub Actions workflows give the repository variable `AWS_REGION` precedence over their `us-east-1` default. Use the provided `LabRole` for Lambda. See [deployment notes](docs/DEPLOYMENT.md#aws-learner-lab) for temporary credentials and the S3 photo trigger.

## Documentation

- [docs/PLANS.md](docs/PLANS.md): roadmap, milestones, decisions, and open questions.
- [docs/AWS.md](docs/AWS.md): AWS architecture, networking, IAM, and cost.
- [docs/API.md](docs/API.md): REST API design, authentication endpoints, and contracts.
- [docs/DATABASE.md](docs/DATABASE.md): schema, indexes, migrations, PostGIS usage.
- [docs/BACKEND.md](docs/BACKEND.md): Lambda service structure, JWT auth implementation, and media pipeline.
- [docs/FRONTEND.md](docs/FRONTEND.md): Next.js rendering strategy, routes, and components.
- [docs/TESTING.md](docs/TESTING.md): test strategy and tooling.
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): infrastructure deployment, environments, and operations.

## Status

The repo has an Express Lambda handler serving `GET /health`, authentication, listing CRUD and public listing APIs, and listing-image management. Rekognition processing is packaged separately under `public_lambda`. The Next.js app currently contains auth pages and a dashboard shell; listing UI pages are planned. GitHub Actions previously updated Lambda and API Gateway and synced the static site to S3 in `ap-southeast-2`. The Learner Lab deployment is unverified. CDK stacks are still planned. See [deployment status](docs/DEPLOYMENT.md#current-status).

## Contributing

- Keep changes scoped and typed; no `any` without justification.
- Run the checks under [Testing](#testing) before opening a PR.
- Update the relevant `docs/` file when a design decision changes.

## License

TBD.
