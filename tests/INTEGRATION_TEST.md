# INTEGRATION TEST

The integration test is run with a single test script ([`scripts/api-test.js`](../scripts/api-test.js)). It is a black-box contract test against the deployed API Gateway base URL:

```
https://{BASE_URL}/v1
```

## Test suites

### 1. Health and public reads

- `GET /health` returns `200` with `{ status: "ok" }`.
- Unknown route returns `404 NOT_FOUND`.
- `GET /listings` returns paginated `data` and `nextCursor`.
- `GET /listings` honors `limit`, `sort`, full-text `q`, price/currency filters, and comma-separated `propertyType`.
- `GET /listings` rejects invalid queries with `400 VALIDATION_FAILED`: bad `limit`, unknown parameters, price filter without `currency`, partial geo parameters, `sort=distance` without coordinates.
- `GET /listings/{id}` returns `404 LISTING_NOT_FOUND` for missing or malformed IDs.
- `GET /locations/suggest` returns matching locations and validates `q`/`limit` parameters.

### 2. Public auth validation

- `POST /auth/register` validates input fields, passwords, and unknown fields, and accepts a valid pending registration with `202`.
- `POST /auth/login` rejects invalid credentials with `401 INVALID_CREDENTIALS` and validates request fields.
- `POST /auth/refresh` rejects an unknown refresh token with `401 TOKEN_INVALID` and validates request fields.
- `POST /auth/verify-email` rejects an unknown token with `400 VALIDATION_FAILED`.
- `POST /auth/reset-password` rejects an unknown token with `400 INVALID_RESET_TOKEN`.
- `POST /emails/send` rejects invalid purposes and returns a generic `202` for unknown emails.

### 3. Unauthenticated protected routes

- Missing bearer token returns `401 UNAUTHORIZED`.
- Malformed bearer token returns `401 TOKEN_INVALID`.
- Checked routes: `GET /me`, `GET /me/listings`, listing create/update/delete/publish/archive, `POST /auth/logout`, and `/admin/*` endpoints.

### 4. Authenticated user flow (optional)

Requires `API_TEST_EMAIL` and `API_TEST_PASSWORD`.

- Login returns user profile, access token, and refresh token.
- Profile endpoints: `GET /me`, `GET /me/listings`, `PATCH /me` validation, `PATCH /me/password` wrong current password.
- Authorization: non-admin accounts receive `403 FORBIDDEN` from `/admin/users`.
- Refresh tokens: rotation issues new tokens, reuse of an old token returns `401 TOKEN_REVOKED` and revokes the family.
- Listings: create draft, read, update, reject direct status changes, publish/archive state errors, soft-delete, and `404` after deletion.
- Images: presign upload request, reject invalid content types, delete existing image, `404` for missing image.
- Logout revokes the refresh token; refreshing afterward returns `401 TOKEN_REVOKED`.

Listing tests require an agent/admin account and are skipped otherwise.

### 5. Admin flow (optional)

Requires `API_TEST_ADMIN_EMAIL` and `API_TEST_ADMIN_PASSWORD`.

- Admin login and role check.
- `GET /admin/users` pagination and `limit` validation; `404 USER_NOT_FOUND` for missing users.
- `GET /admin/listings` listing.
- Admin listing mutations: missing reason `400`, missing listing `404`.
- `GET /admin/images` listing; `404 IMAGE_NOT_FOUND` for missing images.
- Image moderation rejects invalid decisions with `400`.

## Setup

Set the environment variables:

```bash
export API_TEST_EMAIL="agent@example.com"
export API_TEST_PASSWORD="correct horse battery staple"
export API_TEST_ADMIN_EMAIL="admin@example.com"
export API_TEST_ADMIN_PASSWORD="admin password"
export API_TEST_TIMEOUT_MS="20000"
```

## Run

```bash
node scripts/api-test.js
```

The script prints `PASS`, `FAIL`, or `SKIP` for each case.
