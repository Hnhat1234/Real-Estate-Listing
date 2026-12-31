# Testing

Tests are documented in the `tests/` directory:

- [UNIT_TEST.md](../tests/UNIT_TEST.md): backend tests in `backend/test/`, run with Node's built-in test runner (`node --test`).
- [INTEGRATION_TEST.md](../tests/INTEGRATION_TEST.md): API contract tests in `scripts/api-test.js`, run against the deployed API Gateway.
- [LOAD_TEST.md](../tests/LOAD_TEST.md): k6 load test results for the deployed dev API.

## Backend tests

Coverage is summarized in [tests/UNIT_TEST.md](../tests/UNIT_TEST.md). Pure unit tests run by default; PostgreSQL/PostGIS suites are skipped unless their `RUN_*_DB_TESTS` flag is set.

```bash
cd backend
npm run build              # syntax checks
npm test                   # node --test (DB suites gated by RUN_*_DB_TESTS)
npm run test:integration   # starts an isolated PostGIS container and runs all suites
```

Rules:

- Keep AWS effects mocked. S3, Rekognition, and Lambda invocations are stubbed; email tokens are faked.
- DB suites use isolated schemas and never depend on test order.
- Tests target behavior from [API.md](API.md): status codes, error envelope, request/response shapes, auth, and ownership/role checks.
- Do not test framework behavior, SDK internals, or Tailwind classes.

## Integration tests

The live API contract suite is documented in [tests/INTEGRATION_TEST.md](../tests/INTEGRATION_TEST.md).

```bash
node scripts/api-test.js
```

Optional authenticated and admin flows are enabled with `API_TEST_EMAIL`, `API_TEST_PASSWORD`, `API_TEST_ADMIN_EMAIL`, and `API_TEST_ADMIN_PASSWORD`; see the setup section in the doc.

## Frontend checks

```bash
cd frontend/main
pnpm lint
pnpm exec tsc --noEmit
```

The frontend currently has no test framework configured; CI runs `pnpm run --if-present test` after lint and typecheck.