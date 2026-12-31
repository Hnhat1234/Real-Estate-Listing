# PLANS.md

Roadmap and current status for the Real Estate Listing Portal.

## Guiding principles

1. Ship a thin vertical slice first: one listing with one photo, labeled end to end.
2. Prefer managed AWS services over self-hosted components.
3. Keep the API stateless; all state lives in RDS or S3.
4. Every infrastructure change is Terraform code in `main.tf`/`variables.tf`, reviewed and deployed by CI.
5. Cost is a design constraint: no always-on compute beyond RDS.

## Phases

| Phase | Status | Delivered | Remaining |
| --- | --- | --- | --- |
| **Phase 0 — Infrastructure & CI/CD** | Complete | Terraform VPC, subnets, RDS PostgreSQL/PostGIS, S3 buckets, Lambdas, API Gateway HTTP API, CloudFront, CloudWatch logs/alarms/dashboard, X-Ray; GitHub Actions deploy workflows; `docker-compose.yml`; `GET /health` | — |
| **Phase 1 — Auth, Listings & Photos** | Complete | `users`, `refresh_tokens`, `one_time_tokens`, `pending_registrations`, `email_jobs`; scrypt auth and `/auth/*` endpoints; listing CRUD, publish/archive, ownership/role checks; presigned and direct S3 uploads; S3 → public worker → Rekognition labels/moderation; frontend login, registration, reset/verify, listing create/edit, image manager | — |
| **Phase 2 — Search & Discovery** | Complete | PostGIS geography/GIST, `tsvector` full-text, radius/bbox, filters, sorting, cursor pagination, `locations/suggest`; frontend home search/filters, nearby search, listing detail with map and labels | Curated `locations` dataset and import script |
| **Phase 3 — Dashboard & Moderation** | Mostly complete | `/me/listings`, seller dashboard, edit/delete images, profile, settings; admin account roles/status, listing archive/unarchive, image review/moderation/reprocess APIs and audit tables; admin users/listings pages | Admin image moderation UI; listing reorder UI |
| **Phase 4 — Hardening & Launch** | In progress | Structured JSON logs, X-Ray, CloudWatch alarms/dashboard, S3 lifecycle/versioning, backups | Load test, restore drill, accessibility audit, production deployment rehearsal and runbook |

## Workstreams

- **Infrastructure**: Terraform stacks, environments, IAM, observability.
- **Data**: schema, indexes, migrations, seed data.
- **API**: handlers, validation, auth, authorization, media pipeline.
- **Web**: pages, components, login/registration, upload UX, map.
- **Quality**: tests, CI gates, load test, security review.

## Definition of done (per feature)

- Typed frontend code, no `any` without a comment.
- Backend unit tests for domain logic; integration test for the handler path (see [tests/UNIT_TEST.md](../tests/UNIT_TEST.md)); API contract tests updated when endpoints change ([tests/INTEGRATION_TEST.md](../tests/INTEGRATION_TEST.md)).
- Input validated at the boundary; errors use the standard envelope.
- Logs include `requestId` and `listingId` where relevant; credentials and tokens are redacted.
- Relevant `docs/` file updated.
- Deployed to `dev` and smoke-tested.
