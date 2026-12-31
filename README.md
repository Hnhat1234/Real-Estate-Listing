# Real Estate Listing Portal

## Features

- Create, edit, publish, and archive property listings.
- Upload photos directly or with presigned S3 URLs (browser-to-S3, no proxy through the API).
- Automatic image labeling and content moderation via Amazon Rekognition.
- Location search by radius and bounding box, plus full-text search over title/description/address.
- Filters (price, bedrooms, bathrooms, area, property type, listing type) and sorting.
- Self-managed email/password authentication: JWT access tokens, rotating refresh tokens, roles (`user`, `agent`, `admin`), and edit access scoped to the listing owner.
- Seller dashboard, image gallery, Google Maps location picker, and listing detail map.
- Admin APIs for account roles/status, listing moderation, and image review.

## Tech Stack

| Layer | Technology | Notes |
| --- | --- | --- |
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4 | Static export in `frontend/main/`, hosted on S3 + CloudFront |
| Maps | Google Maps JavaScript API, Geocoding API, Embed API | Location picker, nearby search, and listing detail map |
| Backend | Node.js 22 on AWS Lambda | Private backend, public worker, and migration Lambdas |
| API | Amazon API Gateway (HTTP API) | JWT validated in the backend auth middleware |
| Auth | Custom JWT (HS256) + opaque refresh tokens | scrypt password hashing; no managed identity provider |
| AI/ML | Amazon Rekognition | `DetectLabels` + `DetectModerationLabels` |
| Database | Amazon RDS for PostgreSQL 16 + PostGIS | Direct RDS access from Lambda inside the VPC; no RDS Proxy |
| Storage | Amazon S3 | Private web and media buckets; presigned media access |
| Infrastructure | Terraform (`main.tf`, `variables.tf`) | VPC, RDS, S3, Lambdas, API Gateway, CloudFront |
| CI/CD | GitHub Actions + OIDC | No long-lived AWS keys |
| Observability | CloudWatch + AWS X-Ray | Structured JSON logs, alarms, dashboard |

## Architecture

```mermaid
flowchart LR
  U[Users] --> CF[CloudFront]
  CF --> S3W[(S3: website bucket)]
  U --> APIGW[API Gateway HTTP API]

  APIGW -->|default route| LA[Lambda: backend]
  APIGW -->|image and email routes| LP[Lambda: public worker]

  subgraph VPC["VPC: 10.0.0.0/16"]
    LA
    LM[Lambda: migrate]
    LA --> RDS[(RDS PostgreSQL/PostGIS)]
    LM --> RDS
  end

  LP --> S3M[(S3: media bucket)]
  LP --> REK[Amazon Rekognition]
  LP -->|IAM invoke| LA
  S3M -->|ObjectCreated listings/*| LP
```

CloudFront serves the static site from the private web bucket through Origin Access Control. API Gateway routes normal requests to the private backend Lambda in the VPC and the image/email routes to the public worker Lambda outside the VPC. The public worker is the only function that interacts with S3, Rekognition, and Gmail SMTP; it invokes the private backend through IAM for authentication, authorization, and database work. The browser uploads photos directly to S3 with presigned URLs, and S3 `ObjectCreated` events under `listings/` also trigger the public worker. See [docs/AWS.md](docs/AWS.md).

## Directory Structure

```
.github/      CI/CD workflows
backend/      Private API Lambda service and unit/integration tests
public_lambda/ Public worker Lambda for S3 objects, Rekognition, and Gmail SMTP email jobs
frontend/main/ Next.js app (static export for S3)
database/     PostgreSQL/PostGIS schema and SQL migrations
scripts/      Local development, deployment, and API test scripts
tests/        Unit and integration test documentation
docs/         Architecture, API, database, backend, frontend, and testing docs
main.tf       Terraform infrastructure definition
variables.tf  Terraform variables
docker-compose.yml Local PostgreSQL/PostGIS and backend development
```

## Getting Started

Prerequisites:

- Node.js 22 and npm (backend, public_lambda); pnpm 11 (frontend)
- Docker (local PostgreSQL + PostGIS)
- AWS CLI v2 and Terraform >= 1.5
- An AWS account or AWS Learner Lab environment for deployment

## Configuration

Environment variables are grouped by scope. Defaults and full descriptions are in [docs/BACKEND.md](docs/BACKEND.md#configuration) and [docs/AWS.md](docs/AWS.md).

| Scope | Variables |
| --- | --- |
| frontend | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, `NEXT_PUBLIC_SITE_URL` |
| backend | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL`, `AUTH_JWT_SECRET`, `AUTH_JWT_ISSUER`, `AUTH_JWT_AUDIENCE`, `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`, `WEB_ORIGIN`, `SITE_URL`, `MEDIA_BUCKET`, `MEDIA_UPLOAD_TTL_SECONDS`, `MAX_IMAGE_BYTES`, `MAX_IMAGES_PER_LISTING`, `REKOGNITION_MIN_CONFIDENCE`, `MODERATION_MIN_CONFIDENCE`, `MODERATION_BLOCK_THRESHOLD` |
| public_lambda | `DATABASE_FUNCTION_NAME`, `MEDIA_BUCKET`, `GMAIL_USER`, `GMAIL_APP_PASSWORD` |
| migrate | `DB_*`, `ADMIN_PASSWORD` |

## Testing

```bash
cd backend
npm run build              # syntax checks
npm test                   # Node test runner (DB suites gated by RUN_*_DB_TESTS)
npm run test:integration   # disposable PostGIS container and full suite

node scripts/api-test.js   # API contract tests against the deployed API

cd ../frontend/main
pnpm build
pnpm lint
pnpm exec tsc --noEmit
```

Test documentation:

- [docs/TESTING.md](docs/TESTING.md): overview and CI behavior.
- [tests/UNIT_TEST.md](tests/UNIT_TEST.md): backend test summary.
- [tests/INTEGRATION_TEST.md](tests/INTEGRATION_TEST.md): API contract test suites and setup.
- [tests/LOAD_TEST.md](tests/LOAD_TEST.md): integration load test results for the deployed API.

## Documentation

- [docs/PLANS.md](docs/PLANS.md): roadmap, milestones, and open work.
- [docs/AWS.md](docs/AWS.md): Terraform AWS architecture, networking, IAM, and cost.
- [docs/API.md](docs/API.md): REST API design, authentication endpoints, and contracts.
- [docs/DATABASE.md](docs/DATABASE.md): schema, indexes, migrations, PostGIS usage.
- [docs/BACKEND.md](docs/BACKEND.md): backend service structure, endpoints, JWT auth, and media pipeline.
- [docs/FRONTEND.md](docs/FRONTEND.md): Next.js rendering strategy, routes, and components.
- [docs/TESTING.md](docs/TESTING.md): test strategy and tooling.

## Contributing

- Keep changes scoped and typed; no `any` without justification.
- Run the checks under [Testing](#testing) before opening a PR.
- Update the relevant `docs/` file when a design decision changes.

## License

TBD.
