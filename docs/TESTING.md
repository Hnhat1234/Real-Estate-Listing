# Testing

Goal: catch regressions and enforce the API contract without slowing delivery. Tests run locally with Docker and in CI without an AWS account.

## Goals

- Verify domain logic: listing state machine, search filters, cursors, validation.
- Enforce [API.md](API.md): status codes, error envelope, request/response shapes.
- Prove auth properties: scrypt hashing, JWT expiry/tamper rejection, refresh rotation and reuse detection, lockout, revocation via `token_version`.
- Keep external effects out of tests: no real AWS calls, emails, or production data.

## Method

| Level | What it covers | Tooling |
| --- | --- | --- |
| Unit | Pure logic — schemas, password/JWT helpers, cursor codec, state machine | Vitest |
| Integration | Handlers invoked with API Gateway events against real Postgres + LocalStack S3; Rekognition stubbed | Vitest + Testcontainers (`postgis/postgis:16-3.4`) |
| E2E | Critical user flows: search, register/login, create + publish listing, password reset | Playwright + axe |
| Load | Search and auth latency under concurrency | k6 |

Rules:

- Mock at boundaries (`lib/api.ts`, `lib/s3.ts`, `lib/rekognition.ts`), not inside modules.
- Integration tests isolate via a rolled-back transaction; never depend on test order.
- Auth tests use a fixed signing key, frozen time (`vi.setSystemTime`), and a fake mailer that captures reset tokens.
- E2E serves the static `out/` build (`next start` is unavailable under `output: 'export'`).
- Do not test framework behavior, SDK internals, or Tailwind classes.

## Commands

```bash
pnpm lint
pnpm typecheck
pnpm test                 # unit
pnpm test:integration     # Postgres + LocalStack, migrations applied
pnpm test:e2e             # static build + API + Playwright
pnpm test:load            # k6 against dev, not in CI
```

## Coverage

Coverage is a floor, not a target: changed lines must be covered, and auth plus domain logic need both unit and integration tests. CDK changes are validated by snapshotting the synthesized template.

## CI

`verify` runs lint → typecheck → unit → integration → frontend build → Playwright. `deploy-dev` depends on it; `deploy-prod` adds a manual approval. Playwright retries once in CI; a test that only passes on retry is quarantined.

Load test (before prod releases): exercise search and the login/refresh flow under concurrency at the agreed target.

Security: `pnpm audit --prod` and `gitleaks` on every push.
