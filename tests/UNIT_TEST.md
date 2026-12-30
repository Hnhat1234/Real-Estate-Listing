# UNIT TESTING

Backend tests live in [backend/test/](../backend/test/). They are triggered in GitHub Actions before the backend is deployed.

## Commands

```bash
cd backend
npm run build              # syntax checks for backend source and scripts
npm test                   # node --test (DB suites skipped without RUN_*_DB_TESTS)
npm run test:integration   # starts a throwaway PostGIS container via Docker and runs all suites
```

## Summary of tests

| File | Type | What it covers |
| --- | --- | --- |
| `health.test.js` | Unit | Health endpoint with and without the stage prefix. |
| `http-errors.test.js` | Unit | Error envelope for oversized and malformed JSON. |
| `auth-utils.test.js` | Unit | Password hashing, JWT tokens, and token helpers. |
| `listings-validation.test.js` | Unit | Listing validation, search query rules, cursors, image rules, and label helpers. |
| `locations.test.js` | Unit + DB | Location query validation plus DB-gated suggestion ranking and search. |
| `migrate.test.js` | Unit | Migration loading, transactions, and migrate Lambda actions. |
| `listings-routes.test.js` | Unit | Route validation/auth guards and ingester key handling. |
| `email-jobs.test.js` | Unit | Email content generation and job completion validation. |
| `image-jobs.test.js` | Unit | Async image job enqueue and failure handling. |
| `image-request.test.js` | Unit | Public image Lambda S3 operation handoff. |
| `listings-integration.test.js` | DB integration | DB-gated listing pagination, filters, lifecycle, and registration flow. |
| `admin-users.test.js` | Unit + DB integration | Admin validation plus DB-gated user, listing, and image moderation behavior. |
