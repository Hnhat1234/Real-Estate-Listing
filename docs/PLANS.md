# PLANS.md

Roadmap and phases for the Real Estate Listing Portal.

> Status: specification phase. Nothing below is implemented. Items marked *(assumption)* are proposed defaults that need confirmation.

## Guiding principles

1. Ship a thin vertical slice first: one listing with one photo, labeled end to end.
2. Prefer managed AWS services over self-hosted components, except where explicitly decided otherwise (D3).
3. Keep the API stateless; all state lives in RDS or S3.
4. Every infrastructure change is code (CDK), reviewed, and deployed by CI.
5. Cost is a design constraint: no always-on compute beyond RDS and RDS Proxy.

## Phases

| Phase | Deliverables | Exit criteria |
| --- | --- | --- |
| **Phase 0 — Infrastructure & CI/CD** | pnpm workspace, TypeScript/lint config, GitHub Actions (lint, typecheck, test, CDK synth), `docker-compose.yml` (PostGIS), CDK `NetworkStack` + `DataStack` + `AuthStack` + `StorageStack` (VPC, RDS, S3, JWT signing secret), `GET /health` | CI green on `main`; `cdk deploy --context env=dev` creates VPC, RDS, buckets, and the signing secret; `/health` returns `{ status: "ok" }` |
| **Phase 1 — Application Core: Login & Registration, Listings + Photos** | `users`, `refresh_tokens`, `one_time_tokens`; scrypt hashing; `/auth/*` endpoints; Lambda authorizer; `GET /me`. `listings`, `listing_images`, `image_labels`; listing CRUD + publish/archive with ownership checks; presigned uploads; S3 → ingester; Rekognition labels + moderation. Web: login, registration, listing create/edit, image uploader | Register → login → create listing → upload photo → labels appear → publish; non-owner writes return 403; revoked tokens return 401 |
| **Phase 2 — Search & Discovery** | PostGIS `geography` + GIST, `tsvector` full-text, radius/bbox, filters, sorting, cursor pagination, `locations/suggest`. Web: search page with map, listing detail, gallery + label chips | Location and text search return correct, paginated results; anonymous search and detail work |
| **Phase 3 — Seller Dashboard & Moderation** | `/me/listings`, dashboard, edit/reorder/delete images, profile; admin role promotion, account disable, rejected-image review, unarchive. Web: dashboard routes | Owner manages listings end-to-end; admin can moderate and recover rejected images |
| **Phase 4 — Hardening & Launch** | Structured logs, X-Ray, CloudWatch alarms, auth rate limits, backups + restore drill, a11y and bundle-size checks, load test, prod stacks, smoke tests, runbook | Alarms wired; restore drill passes; accessibility audit passes; prod smoke green and rollback rehearsed |

## Workstreams

- **Infrastructure**: CDK stacks, environments, IAM, observability.
- **Data**: schema, indexes, migrations, seed data.
- **API**: handlers, validation, auth, authz, media pipeline.
- **Web**: pages, components, login/registration, upload UX, map.
- **Quality**: tests, CI gates, load test, security review.

## Definition of done (per feature)

- Typed code, no `any` without a comment.
- Unit tests for domain logic; integration test for the handler path.
- Input validated at the boundary; errors use the standard envelope.
- Logs include `requestId` and `listingId` where relevant; credentials and tokens are redacted.
- Relevant `docs/` file updated.
- Deployed to `dev` and smoke-tested.
