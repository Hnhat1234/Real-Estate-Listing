# Real Estate Listing Portal

## Features

Main features:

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
| Database | Amazon RDS for PostgreSQL 16 + PostGIS | Accessed through RDS Proxy |
| Storage | Amazon S3 | Media bucket, private, presigned access |
| Infrastructure | AWS CDK v2 (TypeScript) | All resources defined in `aws/` |
| CI/CD | GitHub Actions + OIDC | No long-lived AWS keys |
| Observability | CloudWatch + AWS X-Ray | Structured JSON logs |

## Architecture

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
  L -->|presigned URL| S3M[(S3: media)]
  U -->|PUT presigned| S3M
  S3M -->|ObjectCreated| LI[Lambda: image ingester]
  LI --> R[Rekognition]
  LI --> P
```

Two write paths exist for photos: the browser uploads directly to S3, and an S3 event triggers the ingester Lambda to run Rekognition and persist labels. See [docs/AWS.md](docs/AWS.md).

## Directory Structure

```
.github/      CI/CD workflows
aws/          AWS CDK app (stacks, constructs, config)
database/     SQL schema, migrations, seeds
backend/      Node.js Lambda service
frontend/     Next.js app (static build for S3)
docs/         Architecture, design, and operational documentation
scripts/      Local development and release helper scripts
```

## Getting Started

Prerequisites:

- Node.js 20.9+ and pnpm 9+
- Docker (local PostgreSQL + PostGIS)
- AWS CLI v2 and AWS CDK v2 (only needed to deploy)
- An AWS account with permissions to create the stacks in `aws/`

Install and run locally:

```bash
pnpm install
docker compose up -d db          # PostgreSQL 16 + PostGIS on :5432
pnpm db:migrate                  # apply migrations
pnpm db:seed                     # optional sample data, creates a test admin
pnpm dev                         # frontend on :3000, local API on :3001
```

Local AWS emulation (S3, Rekognition) is optional and documented in [docs/TESTING.md](docs/TESTING.md). Auth runs locally without emulation: the API signs tokens with `AUTH_JWT_SECRET` from `.env`.

## Configuration

All configuration is environment-driven. Local values live in `.env.local` (frontend) and `.env` (backend); deployed values come from SSM Parameter Store / Secrets Manager and CDK stack outputs.

| Variable | Scope | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | frontend | API Gateway base URL |
| `NEXT_PUBLIC_MAP_TILE_URL` | frontend | Map tile source |
| `DB_HOST` / `DB_NAME` / `DB_USER` | backend | RDS Proxy endpoint and IAM-auth user; local override |
| `MEDIA_BUCKET` | backend | Media bucket name |
| `AUTH_JWT_SECRET` | backend | Local-only signing key; deployed value comes from Secrets Manager |
| `AUTH_JWT_SECRET_ARN` | backend | Secrets Manager ARN of the HS256 signing key |
| `AUTH_JWT_ISSUER` / `AUTH_JWT_AUDIENCE` | backend | Token `iss` / `aud` claims |
| `ACCESS_TOKEN_TTL_SECONDS` | backend | Access token lifetime (default 900) |
| `REFRESH_TOKEN_TTL_DAYS` | backend | Refresh token lifetime (default 30) |
| `REKOGNITION_MIN_CONFIDENCE` | backend | Label confidence cutoff (default 75) |
| `MODERATION_BLOCK_THRESHOLD` | backend | Moderation action cutoff (default 80) |
| `LOG_LEVEL` | backend | `debug` / `info` / `warn` / `error` |

Secrets are never committed. `.env*` files are gitignored except `.env.example`.

## Testing

```bash
pnpm lint
pnpm typecheck
pnpm test                # unit tests
pnpm test:integration    # handlers against local Postgres + LocalStack
pnpm test:e2e            # Playwright against a built frontend
```

Strategy and tooling are in [docs/TESTING.md](docs/TESTING.md).

## Deployment

Environments: `dev`, `staging`, `prod`, each in its own AWS account *(assumption)* and region `ap-southeast-1` *(assumption)*. Deploys run through GitHub Actions using OIDC:

```bash
pnpm cdk synth
pnpm cdk deploy --all --context env=dev
```

Stack layout, pipeline stages, migrations, and rollback are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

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

Specification phase. The codebase is not implemented yet; this README and `docs/` describe the intended design. Items marked *(assumption)* are proposed defaults that need confirmation before implementation.

## Contributing

- Keep changes scoped and typed; no `any` without justification.
- Run `pnpm lint && pnpm typecheck && pnpm test` before opening a PR.
- Update the relevant `docs/` file when a design decision changes.

## License

TBD.
