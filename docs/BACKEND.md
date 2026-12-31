# Backend APIs by role

The backend supports a real estate listing portal. The course deliverable covers listings with photos on S3, Rekognition labeling and moderation, PostGIS radius search, price and area filters, and listing details.

The current implementation uses Express and CommonJS, running locally or through a Lambda adapter. This document groups APIs by user role and retains feature IDs `FE_01`–`FE_23` for cross-reference.

**Status markers** use ☑ for implemented code and ☐ for pending verification.

**Implemented** means the repository contains the route and its backend logic; runtime verification in the deployed AWS environment is tracked separately. Backend tests are summarized in [tests/UNIT_TEST.md](../tests/UNIT_TEST.md). The frontend listing management, search, and dashboard flows are implemented; admin image moderation UI and listing image reordering UI are still pending.

## Roles and access rules

| Role | User type | Main permissions |
| --- | --- | --- |
| Guest | Unauthenticated visitor | Browse and search public listings, register, log in, and recover an account. |
| User | Newly registered account | Use public APIs, view their account, and manage their session. |
| Agent | Account authorized to post listings | Use User APIs and create and manage their own listings and images. |
| Admin | Portal administrator | Use public/account APIs, manage accounts, archive or restore listings across owners, and manage their own listings. Review images, record manual decisions, and request image reprocessing. |

The database stores three role values, `user`, `agent`, and `admin`. Guest represents an unauthenticated visitor. Registration creates a `pending_registrations` row; email verification promotes it to a verified `user`. The account must be promoted to `agent` before it can create listings.

Protected APIs accept `Authorization: Bearer <accessToken>`. The refresh endpoint accepts a refresh token in the request body so that it can work after the access token expires. Protected requests check account status, email verification, and token version against the database. Accounts must verify their email before login, refresh, or protected APIs; unverified requests return `403 EMAIL_NOT_VERIFIED`. Changing the email through `PATCH /me` clears `email_verified_at`, increments `token_version`, revokes refresh tokens, and sends a new verification email; the user must verify the new address and log in again.

Owner APIs authenticate the caller and check `owner_id`, including for Admin callers. Creating a listing and listing owned properties also require role `agent` or `admin`. Existing listing and image mutation routes check authentication and ownership, so a demoted owner can still modify their existing listings while their account is active.

Paths in the tables are relative to the API base URL. Express mounts routes at both `/` and `/v1`. The deployed base URL depends on the API Gateway stage. For a base URL ending in `/v1`, append `/listings` to request listings.

## Directory structure (current)

```
backend/
├── app.js                    # Express app: request ID, CORS, JSON parsing, health route,
│                             # mounts auth, listing, admin, and location routers at / and /v1
├── lambda.js                 # Lambda entry: serverless-http wrapper, strips API Gateway stage prefix
├── ingester.js               # Local image event adapter used for backend development and tests
├── migrate.js                # Lambda entry: migration handler ({ok, action, results|migrations})
├── package.json              # Scripts and dependencies (express, jose, pg, serverless-http, AWS SDK v3)
├── scripts/
│   ├── check.js              # Cross-platform syntax checks
│   └── integration.js        # Isolated Docker/PostGIS test runner and cleanup
├── src/
│   ├── db/
│   │   ├── init-admin.js     # Bootstrap admin account from ADMIN_PASSWORD (create or update)
│   │   └── migrate.js        # Migration loader, runner, status, advisory lock, CLI
│   ├── lib/
│   │   ├── config.js         # Environment parsing (db, jwt, password, login, media, email, rekognition)
│   │   ├── db.js             # Lazy pg Pool (max 1) connecting directly to RDS, withTransaction, closePool
│   │   ├── email-jobs.js     # Email job rows, verification/reset templates, async dispatch, job completion
│   │   ├── errors.js         # AppError + validation/invalid-credentials/forbidden/not-found/conflict helpers
│   │   ├── image-jobs.js     # Versioned asynchronous worker delivery
│   │   ├── image-processing.js # AWS analysis outside transactions; guarded result persistence
│   │   ├── image-request.js  # AsyncLocalStorage context deferring S3/analysis work to the public Lambda
│   │   ├── jwt.js            # HS256 access token sign/verify with jose
│   │   ├── password.js       # scrypt hash/verify + dummy verification
│   │   ├── pagination.js     # Listing cursors and shared Admin pagination
│   │   ├── rekognition.js    # Local-development Rekognition helper; AWS analysis runs in public_lambda
│   │   ├── s3.js             # Local-development S3 helpers and media URL resolution; AWS image S3 object operations run in public_lambda
│   │   ├── tokens.js         # randomToken, sha256Hex, uuidv7
│   │   └── validation.js     # Shared object, UUID, text, and query validation
│   ├── middleware/
│   │   └── auth.js           # requireAuth, optionalAuth, requireRole, user load, status/token_version checks
│   └── modules/
│       ├── admin/
│       │   ├── routes.js     # Admin account and listing moderation endpoints
│       │   ├── service.js    # Account mutations, session revocation, and access checks
│       │   ├── listings-service.js # Listing search, archive/unarchive, and audit
│       │   ├── images-service.js # Image review, decisions, and reprocessing
│       │   └── validation.js # User IDs, filters, cursor, and mutation payloads
│       ├── auth/
│       │   └── routes.js     # /auth/register, login, refresh, logout, reset-password,
│       │                     # verify-email, and GET /me
│       ├── locations/
│       │   ├── routes.js     # Public location autocomplete
│       │   ├── service.js    # Lookup search, ranking, and coordinate projection
│       │   └── validation.js # Required q and bounded limit
│       └── listings/
│           ├── routes.js     # Listing CRUD, publish/archive, public list/detail, /me/listings, images
│           ├── service.js    # Public entry point for listing services
│           ├── listing-service.js # Listing CRUD, publish/archive, and detail access
│           ├── search-service.js # Public/owned queries, shared media joins, precise cursors
│           ├── images-service.js # Owner image operations and worker entry helpers
│           ├── labels.js # Label groups and Rekognition label standardization
│           ├── repository.js # Shared listing projections, lookups, and owner checks
│           ├── serializers.js # Listing and image response shapes
│           └── validation.js # Listing bodies, filters, and image upload/reorder rules
└── test/
    ├── admin-users.test.js      # Admin account/listing validation and PostgreSQL integration tests
    ├── auth-utils.test.js       # password, JWT, and token helper tests
    ├── email-jobs.test.js       # email templates, async sender dispatch, and job completion validation
    ├── health.test.js           # Lambda handler health tests (direct and stage-prefixed paths)
    ├── http-errors.test.js      # Oversized and malformed JSON errors
    ├── image-jobs.test.js       # Worker delivery and configuration errors
    ├── image-request.test.js    # Image request handoff: deferred S3 operations and sticky IDs
    ├── listings-integration.test.js # Real PostGIS pagination, price, filters, and listing/image flow
    ├── listings-routes.test.js  # listing route error/validation and ingester key tests
    ├── listings-validation.test.js # listing validation, query parsing, cursor, image rules tests
    ├── locations.test.js        # Query validation and PostGIS endpoint integration tests
    └── migrate.test.js          # migration loader/executor/handler tests
```

Notes:

- Admin account, listing, and image administration and location suggestions are implemented. Curated location data still needs to be imported.
- Auth routes contain handlers directly. Listing services separate listing management, search, and images; shared lookups and serializers avoid duplicate SQL projections and response mapping. Existing callers use `service.js` as the public entry point.
- `lambda.js` is the private API Lambda entry (auth, listing/search/admin APIs, and database work), including the `email.prepare` and `email.complete` IAM operations. `public_lambda/handler.js` handles the image upload/object and processing routes, `POST /emails/send`, S3 events, and Gmail delivery jobs; it is the only function that interacts with S3, Rekognition, and Gmail SMTP. `migrate.js` is the migration Lambda entry.
- The database connection is a module-scoped `pg.Pool` (max 1) connecting directly to the private RDS PostgreSQL/PostGIS endpoint using env credentials; no RDS Proxy is used.

## Guest — Public APIs

Authenticated roles can also use these public APIs.

| API | Purpose and main input | Response | Status |
| --- | --- | --- | --- |
| `GET /listings` | Browse and search by `q`, `lat/lng/radiusKm` or `bbox`, price with `currency`, area, property type, sort, and pagination. | `200` listing summaries and `nextCursor` | ☑ Implemented · FE_09/10 |
| `GET /listings/{id}` | View listing information, images, and labels. | `200`, or `404` for an inaccessible listing | ☑ Implemented · FE_11 |
| `POST /auth/register` | Register with `email`, `password`, and `displayName`. | `202` message; pending registration created | ☑ Implemented · FE_01 |
| `POST /auth/login` | Log in with `email` and `password`. | `200` account and tokens | ☑ Implemented · FE_02 |
| `POST /auth/reset-password` | Reset the password with `token` and `newPassword`. | `204` | ☑ Implemented · FE_06 |
| `POST /auth/verify-email` | Verify the account using an email verification `token`. | `204` | ☑ Implemented · FE_07 |
| `POST /emails/send` | Trigger a verification or password-reset email using `email` and `purpose` (public worker route). | `202` generic message | ☑ Implemented · FE_01/05/07 |
| `GET /locations/suggest` | Find locations by `q`, bounded by `limit`. | `200` locations and coordinates | ☑ Implemented · FE_12 |

Location suggestions use the existing `locations` table and return `{ data: [{ city, state, country, lat, lng }] }`. The limit accepts 1-20, defaults to 10, and returns at most that many results. The repository does not include a location dataset or import script yet; an empty table returns an empty list. Coordinates selected on a map can also be used for radius search.

### FE_01 — Account registration

- [x] Backend implemented.

- **Feature_id:** FE_01
- **Name:** Account registration
- **Role:** Guest
- **Depend on:** None (creates the pending registration and email-verification token; promotion to `users` happens in FE_07)
- **Flow:**
  1. Guest opens `/register` and submits `email`, `password`, and `displayName`.
  2. Client validates the fields and calls `POST /auth/register`.
  3. Server normalizes email, checks password rules (12–128 chars, not equal to email/display name), hashes the password with scrypt, and creates or replaces a `pending_registrations` row with the password hash, display name, placeholder token hash, and 24-hour expiry. No `users` row is written and no email job is created yet.
  4. Client calls the public `/emails/send` route with `{ email, purpose: "email_verification" }`; the public worker invokes the backend `email.prepare` operation, which generates the verification token/token hash and `email_jobs` row, then sends `{SITE_URL}/verify-email?token=...` through Gmail SMTP.
  5. Server returns `202` with `{ message: "Check your email to verify your account." }`; the client shows the verification notice and links to `/login`.
  6. The account is created in `users` with `email_verified_at` set only when `POST /auth/verify-email` succeeds.
- **Exception Flow:**
  - Invalid/missing/unknown fields, invalid email, bad password length, or password equal to email/display name → `400 VALIDATION_FAILED` with field details.
  - Existing registered account email → `409 EMAIL_ALREADY_REGISTERED`. A still-pending email is replaced rather than rejected.
  - Email delivery failure does not fail registration; the client can retry through `POST /emails/send`.
  - Database or token-signing failure → `500 INTERNAL_ERROR`.

### FE_02 — Login

- [x] Backend implemented.

- **Feature_id:** FE_02
- **Name:** Login
- **Role:** Guest
- **Depend on:** FE_01 (existing account), refresh-token store, JWT signing
- **Flow:**
  1. Guest opens `/login` and submits email and password.
  2. Client calls `POST /auth/login`; server looks up the user by `lower(email)`.
  3. Server verifies the password with scrypt and checks account lock/disabled/verification state.
  4. Server resets failed-login counters, creates a new refresh-token family/session, and signs an access token.
  5. Server returns `200` with the auth payload; client stores the session and redirects to `returnTo` or `/dashboard`.
- **Exception Flow:**
  - Unknown email or wrong password → `401 INVALID_CREDENTIALS` (unknown email still runs a dummy scrypt verification so timing does not reveal account existence).
  - Five failed logins within 15 minutes → account is locked for 15 minutes; while locked → `429 ACCOUNT_LOCKED`. The attempt that triggers the lock still returns `401 INVALID_CREDENTIALS`.
  - Disabled account → `403 ACCOUNT_DISABLED` after password verification.
  - Unverified account → `403 EMAIL_NOT_VERIFIED` after password verification; the login page offers to resend the verification email through `POST /emails/send`.
  - Invalid body fields → `400 VALIDATION_FAILED`.
  - Database failure → `500 INTERNAL_ERROR`.

### FE_05 — Forgot password request

- [x] Backend implemented.

- **Feature_id:** FE_05
- **Name:** Password-reset request
- **Role:** Guest
- **Depend on:** FE_01 (account existence), `one_time_tokens` table
- **Flow:**
  1. Guest opens `/forgot-password` and submits email.
  2. Client calls the public `/emails/send` route with `{ email, purpose: "password_reset" }`.
  3. The public worker invokes backend `email.prepare`, which (if the account exists and has fewer than 3 non-failed `password_reset` emails in the last hour) creates a 1-hour single-use reset token (SHA-256 hash stored) and an `email_jobs` row, then sends `{SITE_URL}/reset-password?token=...` through Gmail SMTP.
  4. The route always returns `202` with a generic message; UI shows "If the account exists, a reset link has been sent."
- **Exception Flow:**
  - Invalid email/body → `400 VALIDATION_FAILED`.
  - Unknown email or rate limit reached (3 per hour) → no token is created but response is still `202` to prevent account enumeration.
  - Database failure → `500 INTERNAL_ERROR`.

### FE_06 — Reset password

- [x] Backend implemented.

- **Feature_id:** FE_06
- **Name:** Password reset
- **Role:** Guest (with a reset token)
- **Depend on:** FE_05 (reset token), `users`/`one_time_tokens`/`refresh_tokens` tables
- **Flow:**
  1. Guest opens `/reset-password?token=...`, enters a new password and confirmation.
  2. Client calls `POST /auth/reset-password` with `{ token, newPassword }`.
  3. Server hashes the new password and, in a transaction, consumes the matching unused unexpired `password_reset` token.
  4. Server updates `password_hash`, increments `token_version`, resets failed-login/lock fields, and revokes all active refresh tokens for the user.
  5. Server returns `204`; UI confirms success and links to `/login`.
- **Exception Flow:**
  - Password validation failure → `400 VALIDATION_FAILED`; missing token in URL is handled client-side before submission.
  - Unknown, used, or expired token → `400 INVALID_RESET_TOKEN`; UI shows the reset link is invalid/used/expired.
  - Concurrent reset requests: the atomic `used_at IS NULL` consumption allows only one to succeed.
  - Database failure → `500 INTERNAL_ERROR`.

### FE_07 — Verify email

- [x] Backend and `/verify-email` page implemented.

- **Feature_id:** FE_07
- **Name:** Email verification
- **Role:** Guest (with a verification token)
- **Depend on:** FE_01 (pending registration and verification token), `pending_registrations`/`one_time_tokens`/`users` tables
- **Flow:**
  1. Guest follows the verification link (`{SITE_URL}/verify-email?token=...`); the `/verify-email` page calls `POST /auth/verify-email` with `{ token }`.
  2. Server matches the token hash in `pending_registrations` first, then `one_time_tokens` for existing unverified accounts (such as after an email change).
  3. For a pending registration, in one transaction the server inserts the `users` row with `email_verified_at = now()`, copies the consumed token into `one_time_tokens` for idempotency, links email jobs to the new user, and deletes the pending row.
  4. Server returns `204`; profile displays `emailVerified: true`.
  5. After verification, the account can log in and use protected APIs.
  6. Resend: the client calls `POST /emails/send` with `{ email, purpose: "email_verification" }` and always receives `202`; a pending registration or active unverified account receives a fresh 24-hour token and email job, limited to 3 non-failed verification emails per hour.
- **Exception Flow:**
  - Missing/invalid token → `400 VALIDATION_FAILED` (`Invalid verification token.`).
  - Expired token → `400 VALIDATION_FAILED` (`Verification token has expired.`).
  - Already-used token → `204` (idempotent).
  - Another account registers the same email before verification completes → `409 EMAIL_ALREADY_REGISTERED`.
  - Email delivery failures through the public worker leave the job failed, which does not consume the rate limit.
  - Database failure → `500 INTERNAL_ERROR`.

### FE_09 — View estate listings

- [x] Backend implemented.

- **Feature_id:** FE_09
- **Name:** View estate listings (home/listing feed)
- **Role:** Guest, User, Agent, Admin
- **Depend on:** `listings`/`listing_images`/`image_labels`, public `GET /listings` endpoint
- **Flow:**
  1. Actor opens the landing page `/` (or another public listing feed).
  2. Client loads published estate listings without requiring authentication (for example `GET /listings` with a public feed query such as newest/featured and a page limit).
  3. Server returns published, non-deleted listing cards: title, property type, price/currency, area, location summary, cover image (lowest-position `ready` image), top labels, and `publishedAt`.
  4. Page renders the listing cards; actor can select a card to open listing detail (`FE_11`) or go to search (`FE_10`) for filtered exploration.
- **Exception Flow:**
  - No published listings → show an empty-state message.
  - API/network error → show an error state with retry.
  - Invalid feed query parameters → `400 VALIDATION_FAILED`; server/database error → `500 INTERNAL_ERROR`.
  - The public feed includes only published, non-deleted listings. The current schema has no separate listing approval state.
  - Public viewing does not require a bearer token; an expired local session does not block the feed.
  - Current implementation note: both `GET /listings` and the landing-page listing feed/search are implemented.

### FE_10 — Search listings

- [x] Backend implemented.

- **Feature_id:** FE_10
- **Name:** Listing search
- **Role:** Guest, User, Agent, Admin
- **Depend on:** FE_09 (public listing data), `listings` (PostGIS + full-text index), `listing_images`/`image_labels` for cover/labels
- **Flow:**
  1. Actor uses the listing search and filters on the home page: `q`, `lat`/`lng`/`radiusKm`, price range + `currency`, area range, property types, `sort`, `cursor`, `limit`.
  2. Client calls `GET /listings` with the validated query parameters.
  3. Server builds one parameterized SQL query combining full-text search, PostGIS radius/bbox, filters, sort, and keyset cursor pagination (limit up to 100).
  4. Server returns published, non-deleted listing summaries with cover image, top labels, and `nextCursor`; the home page renders results and cursor pagination, with nearby search using browser geolocation and Google Geocoding.
- **Exception Flow:**
  - Invalid filter combinations (e.g. `lat`/`lng` without `radiusKm`, `bbox` with `radiusKm`, `sort=distance` without coordinates, price filter without currency) or invalid values → `400 VALIDATION_FAILED`.
  - An invalid cursor is rejected as a validation error.
  - Database failure → `500 INTERNAL_ERROR`.

### FE_11 — View listing detail

- [x] Backend implemented.

- **Feature_id:** FE_11
- **Name:** Listing detail page
- **Role:** Guest, User, Agent, Admin
- **Depend on:** FE_09, FE_10 (feed/search links), `listings`/`listing_images`/`image_labels`
- **Flow:**
  1. Actor opens `/listings/{id}`; client calls `GET /listings/{id}`.
  2. Server loads the listing, images ordered by `position`, and labels per image.
  3. Published listings are visible to all actors; draft listings are visible only to their owner and admins.
  4. Page renders detail, gallery, labels, price, attributes, and owner actions when applicable.
- **Exception Flow:**
  - Missing, soft-deleted, or non-visible listing (including another user's draft) → `404 LISTING_NOT_FOUND`.
  - Database failure → `500 INTERNAL_ERROR`.

### FE_12 — Location autocomplete

- [x] Backend implemented; location data import and frontend integration pending.

- **Feature_id:** FE_12
- **Name:** Location autocomplete
- **Role:** Guest, User, Agent, Admin
- **Depend on:** `locations` lookup table
- **Flow:**
  1. Actor types in a location field (`?q=...&limit=...`); client calls `GET /locations/suggest`.
  2. Server requires a trimmed `q` of 1-200 characters and an optional integer `limit` of 1-20 (default 10). Unknown and repeated query parameters are rejected.
  3. Search matches literal text in city, state, or country code without case sensitivity. Accent normalization is not provided.
  4. Matches are ranked by prefix then population (descending, nulls last), with stable ties, and returned as `{ data: [{ city, state, country, lat, lng }] }`.
  5. Client shows suggestions for selection in search and listing forms.
- **Exception Flow:**
  - Missing/invalid query or limit → `400 VALIDATION_FAILED`.
  - No matches → empty `data` list.
  - Database failure → `500 INTERNAL_ERROR`.

## User — Shared account APIs

Agent and Admin accounts also use these APIs.

| API | Purpose and main input | Response | Status |
| --- | --- | --- | --- |
| `GET /me` | Read the signed-in account. | `200` profile with role and email verification status | ☑ Implemented · FE_08 |
| `POST /auth/refresh` | Submit `refreshToken` to obtain a new token pair. | `200` account and tokens | ☑ Implemented · FE_03 |
| `POST /auth/logout` | Submit a bearer token and `refreshToken` to end the session. | `204` | ☑ Implemented · FE_04 |

The initial version can grant posting access through administrator tooling. APIs for requesting Agent access, editing profiles, saving favorites, and search history are possible extensions after the required AWS workflow is operational.

### FE_03 — Refresh session

- [x] Backend implemented.

- **Feature_id:** FE_03
- **Name:** Session restoration and token rotation
- **Role:** User, Agent, Admin
- **Depend on:** FE_02 or FE_01 (session), `refresh_tokens` table, JWT signing
- **Flow:**
  1. On app start (refresh token stored in `sessionStorage`) or when an access token is near expiry / a request returns `TOKEN_EXPIRED`, the client calls `POST /auth/refresh` single-flight with its `refreshToken`.
  2. Server hashes the token in a transaction and locks the matching `refresh_tokens` row with `FOR UPDATE`.
  3. If active and unexpired, server inserts a new refresh token in the same family, marks the old row revoked with `replaced_by_id`, and signs a new access token.
  4. Server returns `200` with a new auth payload; client replaces the session and retries the pending request.
- **Exception Flow:**
  - Unknown token hash → `401 TOKEN_INVALID`; client clears local tokens.
  - Presenting an already-revoked token (reuse or concurrent refresh) → `401 TOKEN_REVOKED`; server revokes the entire token family and client clears local tokens and redirects to login.
  - Expired token → `401 TOKEN_EXPIRED`.
  - Disabled user → `403 ACCOUNT_DISABLED`; unverified user → `403 EMAIL_NOT_VERIFIED`.
  - Missing/invalid body → `400 VALIDATION_FAILED`.
  - Network/server failure → client clears tokens in the refresh helper and treats the user as anonymous.

### FE_04 — Logout

- [x] Backend implemented.

- **Feature_id:** FE_04
- **Name:** Logout
- **Role:** User, Agent, Admin
- **Depend on:** FE_03 (valid access token), FE_02/FE_03 refresh token
- **Flow:**
  1. Authenticated actor clicks Logout in the dashboard/header.
  2. Client calls `POST /auth/logout` with the bearer access token and current `refreshToken`.
  3. Server marks that refresh token revoked for the caller; returns `204`.
  4. Client clears the local session and redirects to `/login`.
- **Exception Flow:**
  - Missing/invalid/expired/revoked access token → `401` from the auth middleware; disabled account → `403 ACCOUNT_DISABLED`.
  - Missing/invalid `refreshToken` body → `400 VALIDATION_FAILED`.
  - Unknown/other user's refresh token is a no-op and still returns `204`.
  - If the access token is expired, the client refreshes once and retries logout; local state is cleared even if the server call fails.

### FE_08 — View own profile

- [x] Backend implemented.

- **Feature_id:** FE_08
- **Name:** Current user profile and account overview
- **Role:** User, Agent, Admin
- **Depend on:** FE_02/FE_03 (authenticated session)
- **Flow:**
  1. Authenticated actor opens `/dashboard`; the auth context exposes the signed-in user and refreshes the session if needed.
  2. Client calls `GET /me` with the bearer access token.
  3. Server validates the token, loads the user, checks account status, email verification, and `token_version`, and returns `{ id, email, displayName, role, emailVerified, createdAt }`.
  4. Dashboard displays the account details and role; listing tools are shown only for `agent`/`admin`. A `user` sees a note to ask an admin for promotion.
- **Exception Flow:**
  - Missing/invalid token → `401 UNAUTHORIZED` or `401 TOKEN_INVALID`.
  - Expired token → client refreshes once and retries; if refresh fails → redirect to login.
  - Revoked token (`token_version` mismatch) → `401 TOKEN_REVOKED`; client clears session and redirects.
  - Unverified account → `403 EMAIL_NOT_VERIFIED`; protected routes are unavailable until verification.
  - Disabled account → `403 ACCOUNT_DISABLED`.
  - Database failure → `500 INTERNAL_ERROR`.

## Agent — Listing and image APIs

Admins can use these APIs for their own listings. Every mutation requires a bearer token, and operations on existing listings check ownership.

| API | Purpose and main input | Response | Status |
| --- | --- | --- | --- |
| `GET /me/listings` | List owned properties with cursor pagination. | `200` listings and `nextCursor` | ☑ Implemented · FE_21 |
| `POST /listings` | Create a draft with property information and coordinates. | `201` new listing | ☑ Implemented · FE_13 |
| `PATCH /listings/{id}` | Update submitted fields. State transitions use separate APIs. | `200` updated listing | ☑ Implemented · FE_14 |
| `DELETE /listings/{id}` | Soft-delete using `deleted_at` and remove the listing from search. | `204` | ☑ Implemented · FE_15 |
| `POST /listings/{id}/publish` | Publish a complete draft with at least one `ready` image. | `200` published listing | ☑ Implemented · FE_16 |
| `POST /listings/{id}/archive` | Archive a published listing. | `200` archived listing | ☑ Implemented · FE_17 |
| `POST /listings/{id}/images` | Submit `contentType` and `sizeBytes` to create an image record and request an S3 upload URL. | `201` `imageId`, PUT URL, headers, and expiry | ☑ Implemented · FE_18 |
| `POST /listings/{id}/images/upload` | Upload image bytes directly in the request body (`image/jpeg` or `image/png`). | `201` `{ imageId, status: "pending" }` | ☑ Implemented · FE_18 |
| `POST /listings/{id}/images/{imageId}/complete` | Check the S3 object and process a pending upload on demand. | `200` image and status | ☑ Implemented · FE_20 |
| `PATCH /listings/{id}/images/order` | Submit `{ imageIds }` to reorder listing images. | `200` updated image order | ☑ Implemented · FE_20 |
| `DELETE /listings/{id}/images/{imageId}` | Delete the image record and S3 object. | `204` | ☑ Implemented · FE_20 |

The demo flow is draft creation → upload URL → S3 upload → image `ready` → publish → search and view details. APIs return `400` for invalid input, `401` for an invalid session, `403` for insufficient permissions, and `404` for missing or inaccessible resources. Listing state conflicts return `409`.

The current lifecycle is `draft` → `published` → `archived`. Admin recovery returns an archived listing to `draft`. Frontend creation, editing, gallery, and listing management pages remain to be implemented.

### FE_13 — Create listing

- [x] Backend implemented.

- **Feature_id:** FE_13
- **Name:** Create a draft listing
- **Role:** Agent, Admin
- **Depend on:** FE_08 (authenticated session), `listings` table
- **Flow:**
  1. Agent/Admin opens `/dashboard/listings/new` and submits title, description, property type, price, currency, bedrooms, bathrooms, area, address, and map coordinates.
  2. Client validates and calls `POST /listings` with the bearer token.
  3. Server authenticates the caller, requires role `agent` or `admin`, validates required fields strictly, and inserts a listing with `status = draft` owned by the caller.
  4. Server returns `201` with the created listing; client navigates to the listing edit/detail view to add images and publish.
- **Exception Flow:**
  - Unknown/missing/invalid fields, non-positive price/area, or out-of-range coordinates → `400 VALIDATION_FAILED`.
  - Missing/invalid token → `401`.
  - Caller has role `user` → `403 FORBIDDEN`.
  - Database failure → `500 INTERNAL_ERROR`.

### FE_14 — Update listing

- [x] Backend implemented.

- **Feature_id:** FE_14
- **Name:** Edit listing
- **Role:** Agent, Admin (listing owner)
- **Depend on:** FE_13 (existing listing), FE_08 (authenticated session)
- **Flow:**
  1. Owner opens `/dashboard/listings/{id}/edit`; client loads the listing and submits changed fields.
  2. Client calls `PATCH /listings/{id}` with only the fields to change.
  3. Server authenticates, verifies the caller owns the listing, rejects `status` in the body, updates provided fields, bumps `updatedAt`, and preserves `publishedAt` on published listings.
  4. Server returns `200` with the updated listing.
- **Exception Flow:**
  - Invalid/unknown fields or invalid values → `400 VALIDATION_FAILED`.
  - Non-owner caller → `403 NOT_OWNER`. The current update route checks authentication and ownership; role changes need the policy described above.
  - Missing listing → `404 LISTING_NOT_FOUND`.
  - Disallowed state change → `409 INVALID_STATE_TRANSITION`.
  - Missing/invalid token → `401`.

### FE_15 — Delete listing

- [x] Backend implemented.

- **Feature_id:** FE_15
- **Name:** Delete listing
- **Role:** Agent, Admin (listing owner)
- **Depend on:** FE_13 (existing listing), FE_08 (authenticated session)
- **Flow:**
  1. Owner selects delete for one of their listings.
  2. Client calls `DELETE /listings/{id}` with the bearer token.
  3. Server verifies ownership, soft-deletes the listing by setting `deleted_at`, and hides it from search immediately.
  4. Server returns `204`; client removes it from the dashboard.
- **Exception Flow:**
  - Missing/invalid token → `401`.
  - Non-owner → `403 NOT_OWNER`.
  - Missing or already-deleted listing → `404 LISTING_NOT_FOUND`.
  - Database failure → `500 INTERNAL_ERROR`.

### FE_16 — Publish listing

- [x] Backend implemented.

- **Feature_id:** FE_16
- **Name:** Publish a listing
- **Role:** Agent, Admin (listing owner)
- **Depend on:** FE_13, FE_14, FE_18/FE_19 (at least one ready image)
- **Flow:**
  1. Owner clicks Publish on a draft listing in the edit view.
  2. Client checks required fields and calls `POST /listings/{id}/publish`.
  3. Server verifies ownership and listing state, checks required fields and that at least one image has status `ready`.
  4. Server transitions `draft` → `published`, sets `published_at` the first time, and returns `200` with the updated listing.
- **Exception Flow:**
  - Missing required fields or no ready image → `409 INVALID_STATE_TRANSITION` with `details.missing`; client shows what is missing and keeps Publish disabled.
  - Listing is not in a publishable state / already published → `409 INVALID_STATE_TRANSITION` or `409 ALREADY_PUBLISHED`.
  - Non-owner → `403 NOT_OWNER`; missing listing → `404 LISTING_NOT_FOUND`; missing/invalid token → `401`.

### FE_17 — Archive listing

- [x] Backend implemented.

- **Feature_id:** FE_17
- **Name:** Archive listing
- **Role:** Agent, Admin (listing owner)
- **Depend on:** FE_16 (published listing)
- **Flow:**
  1. Owner selects Archive on a published listing.
  2. Client calls `POST /listings/{id}/archive`.
  3. Server verifies ownership and transitions `published` → `archived`.
  4. Server returns `200` with the updated listing; the listing no longer appears in public search.
- **Exception Flow:**
  - Listing is not published → `409 INVALID_STATE_TRANSITION`.
  - Non-owner → `403 NOT_OWNER`; missing listing → `404 LISTING_NOT_FOUND`; missing/invalid token → `401`.
  - Database failure → `500 INTERNAL_ERROR`.

### FE_18 — Upload listing image

- [x] Backend implemented.

- **Feature_id:** FE_18
- **Name:** Request image upload
- **Role:** Agent, Admin (listing owner)
- **Depend on:** FE_13 (existing listing), S3 media bucket
- **Flow:**
  1. Owner selects an image in `/dashboard/listings/{id}/edit`; client checks type (`jpeg`/`png`) and size (up to 5 MiB) before upload.
  2. Client calls `POST /listings/{id}/images` with `{ contentType, sizeBytes }` and the bearer token.
  3. The public image Lambda invokes the backend to verify ownership, check the 30-image listing limit, and insert a `pending` `listing_images` row; using its S3 access, it generates a presigned `PUT` URL for key `listings/{listingId}/{imageId}.{ext}`.
  4. The public image Lambda returns `201` with `{ imageId, uploadUrl, method, headers, expiresAt }`.
  5. Client uploads the file directly to S3 using the presigned URL (no bearer header) and begins polling image status.
- **Direct upload alternative:** the client may instead send the raw image bytes to `POST /listings/{id}/images/upload` with `Content-Type: image/jpeg` or `image/png` and the bearer token. The public image Lambda validates the type and size and forwards the metadata to the backend, which enforces ownership and the 30-image limit, inserts the `pending` row, and has the public Lambda store the bytes at `listings/{listingId}/{imageId}.{ext}`. It returns `201` with `{ imageId, status: "pending" }`; processing then follows the same S3 event or complete flow.
- **Exception Flow:**
  - Invalid content type, size, or body fields → `400 VALIDATION_FAILED`.
  - Listing already has 30 images → `403 IMAGE_LIMIT_REACHED`.
  - Non-owner → `403 NOT_OWNER`; missing listing → `404 LISTING_NOT_FOUND`; missing/invalid token → `401`.
  - The API rejects oversized JSON with `413 PAYLOAD_TOO_LARGE`. Direct S3 PUT requests return S3 errors separately; image type/size validation returns `400 VALIDATION_FAILED` before an upload URL is issued.

### FE_20 — Manage listing images

- [x] Backend implemented.

- **Feature_id:** FE_20
- **Name:** Complete, reorder, and remove listing images
- **Role:** Agent, Admin (listing owner)
- **Depend on:** FE_18, FE_19 (image records and processing state)
- **Flow:**
  1. **Complete upload (fallback):** after 60 seconds without an S3 event, client calls `POST /listings/{id}/images/{imageId}/complete`; the public image Lambda invokes the backend for ownership and state checks, checks S3 `HeadObject`, and runs Rekognition; the backend persists the result synchronously and returns `200`.
  2. **Reorder:** owner drags images; client calls `PATCH /listings/{id}/images/order` with `{ imageIds }`; backend checks the IDs belong to the listing and rewrites positions in one transaction, returning `200`.
  3. **Delete:** owner removes an image; client calls `DELETE /listings/{id}/images/{imageId}`; the public image Lambda handles the S3 object deletion and invokes the backend to verify ownership and delete the image record, returning `204`.
- **Exception Flow:**
  - Invalid IDs, duplicates, or more than 30 IDs in reorder → `400 VALIDATION_FAILED`.
  - Non-owner → `403 NOT_OWNER`; missing listing/image → `404 LISTING_NOT_FOUND` or `404 IMAGE_NOT_FOUND`.
  - Missing/invalid token → `401`.
  - Database or S3 failure → `500 INTERNAL_ERROR`.

### FE_21 — Seller dashboard

- [x] Backend implemented.

- **Feature_id:** FE_21
- **Name:** Seller dashboard and own listings
- **Role:** Agent, Admin
- **Depend on:** FE_08 (authenticated session), FE_13–FE_20 (listing and image management)
- **Flow:**
  1. Agent/Admin opens `/dashboard`.
  2. Client loads profile (`/me`) and paginated owned listings via `GET /me/listings?cursor&limit`.
  3. Dashboard lists the caller's listings with status and provides links to create, edit, manage images, publish, archive, and delete.
  4. A `user` role does not get listing tools and sees a prompt to request promotion to agent.
- **Exception Flow:**
  - Missing/invalid/expired/revoked token → redirect to login after failed refresh.
  - Role `user` → `403 FORBIDDEN` on `/me/listings`.
  - Invalid cursor/limit → `400 VALIDATION_FAILED`.
  - Database failure → `500 INTERNAL_ERROR`.
  - Current implementation note: backend `GET /me/listings` and the seller/admin dashboard pages are implemented.

## Admin — Administration APIs

Account, listing, and image administration APIs are implemented. The contracts are documented in [API.md](API.md#admin-account-management) and [listing management](API.md#admin-listing-management).

| API | Purpose | Main input | Success response | Status |
| --- | --- | --- | --- | --- |
| `GET /admin/users` | List, search, and filter accounts. | Query `q`, `role`, `status`, `cursor`, `limit` | `200` accounts and `nextCursor` | ☑ Implemented |
| `GET /admin/users/{id}` | Inspect an account before changing access or status. | Account ID | `200` administrative profile | ☑ Implemented |
| `PATCH /admin/users/{id}/role` | Grant Agent access or change an account role. | `{ role, reason }`, role in `user`, `agent`, `admin` | `200` updated profile | ☑ Implemented |
| `PATCH /admin/users/{id}/status` | Disable or reactivate an account. | `{ status, reason }`, status in `active`, `disabled` | `200` updated profile | ☑ Implemented |
| `GET /admin/listings` | Find listings across all owners for review. | Query `status`, `ownerId`, `q`, `cursor`, `limit` | `200` listings and `nextCursor` | ☑ Implemented |
| `POST /admin/listings/{id}/archive` | Remove a published listing from public view for moderation. | `{ reason }` | `200` archived listing | ☑ Implemented |
| `POST /admin/listings/{id}/unarchive` | Return an archived listing to draft for its owner to review and republish. | `{ reason }` | `200` draft listing | ☑ Implemented |
| `GET /admin/images` | Find images by status or listing for troubleshooting and moderation. | Query `status`, `listingId`, `cursor`, `limit` | `200` images and `nextCursor` | ☑ Implemented |
| `GET /admin/images/{imageId}` | Inspect labels, status, and the source image when available on S3. | Image ID | `200` image details | ☑ Implemented |
| `POST /admin/images/{imageId}/reprocess` | Request another analysis of an available image. | `{ reason }` | `202` processing request accepted | ☑ Implemented |
| `PATCH /admin/images/{imageId}/moderation` | Record a manual approval or rejection. | `{ decision, reason }`, decision in `approve`, `reject` | `200` updated image | ☑ Implemented |

Admin API rules

- Every `/admin/*` API checks the current database role. Administrative profiles expose account management fields and exclude password hashes and tokens. Return `401` for invalid sessions, `403` for insufficient permissions, `404` for missing IDs, and `400` for invalid input.
- Role changes and account disabling revoke sessions consistently. The implementation prevents demoting or disabling the last active Admin through a serialized transactional check, returning `409 LAST_ACTIVE_ADMIN` on a conflict.
- Bootstrap the first Admin through database administration tooling or the Migrate Lambda `init-admin` action. Public registration always creates a `user`.
- Unarchive accepts an `archived` listing and returns it to `draft`. Soft-deleted listings return `404`. This uses the existing three states. The owner checks the listing and invokes publish to make it public again.
- Rejected source objects are retained in the private media bucket for Admin review. Public details include only ready images. Owners can inspect processing status and rejection reasons, while rejected/pending images have no media URL. Admin detail issues a private GET URL valid for 300 seconds when the source exists.
- Reprocessing records a generation UUID and pending state before asynchronous Lambda delivery. Retry after a delivery failure reuses that generation. Version checks and short row locks prevent duplicate or stale results from overwriting a manual decision. Concurrent workers may repeat AWS analysis before one result commits.
- Image decisions and reprocessing requests are recorded in `image_admin_audit` by migration `0003_image_moderation.sql`. Missing source files return `409 IMAGE_SOURCE_MISSING` for approval or reprocessing. Rejection can still be recorded for a missing source.

### FE_22 — Admin user and role management

- [x] Backend implemented.

- **Feature_id:** FE_22
- **Name:** User role and account management
- **Role:** Admin
- **Depend on:** FE_08 (authenticated session), `users` table
- **Flow:**
  1. Admin selects a user and changes their role (`user`, `agent`, `admin`) or account status (`active`, `disabled`).
  2. Server verifies the caller has role `admin` and updates the user row.
  3. Role changes apply to subsequent request authorization (handlers read the current user row) and to the role claim on the next login/refresh.
  4. Disabling an account immediately blocks login (`403 ACCOUNT_DISABLED`) and protected routes via the auth middleware.
- **Exception Flow:**
  - Non-admin caller → `403 FORBIDDEN`.
  - Unknown user → `404`.
  - Invalid role/status or malformed body → `400 VALIDATION_FAILED`.
  - Database failure → `500 INTERNAL_ERROR`.
  - Account list/detail and role/status changes are implemented. Each actual change revokes sessions and writes an audit record. Concurrent changes preserve the last active Admin. See the account contract in API.md.

### FE_23 — Admin moderation and recovery

- [x] Admin listing search, archive, and recovery to draft implemented.
- [x] Admin image review, manual decisions, and asynchronous reprocessing implemented.

- **Feature_id:** FE_23
- **Name:** Content moderation and listing recovery
- **Role:** Admin
- **Depend on:** FE_11 (listing detail), FE_17 (archive state), FE_19 (image moderation)
- **Flow:**
  1. Admin opens a listing or moderation view and inspects drafts and image records, including rejected images when the source file is available.
  2. Admin records a decision or requests reprocessing. Approving or reprocessing requires an available source file; a missing source returns `409 IMAGE_SOURCE_MISSING`.
  3. Admin restores an archived listing to draft through the admin-only unarchive API (`archived` → `draft`).
  4. Server checks the caller has role `admin`, updates the listing/image state, and returns the updated resource.
  5. Owner sees the restored listing/image on their next refresh.
- **Exception Flow:**
  - Non-admin caller → `403 FORBIDDEN` (or `403 NOT_OWNER` on owner-scoped routes).
  - Missing listing/image → `404 LISTING_NOT_FOUND` or `404 IMAGE_NOT_FOUND`.
  - Unarchive from a non-archived state → `409 INVALID_STATE_TRANSITION`.
  - Database/S3 failure → `500 INTERNAL_ERROR`.
  - Current status: listing and image administration are implemented. AWS invocation, permissions, and networking require deployment verification.

### Account and listing administration implementation

- Apply `database/migrations/0001_account_admin_audit.sql` with the existing migration runner before calling role/status mutations. The baseline schema remains unchanged for existing databases.
- List/detail responses expose account management fields and exclude secrets. Lists use a descending UUID cursor, default limit 20, maximum 100, and literal case-insensitive search over email/display name.
- Each actual role/status change increments the target token version, revokes all refresh tokens, and inserts an audit row in one transaction. Repeated requests for the current value return the profile without another change.
- Mutations acquire transaction advisory lock `4922`, lock and recheck the acting Admin and target, and preserve the last active Admin. Self-demotion or self-disabling is permitted when another active Admin exists.
- Existing owner mutation routes continue to check ownership. A demoted owner can still modify their existing listings while active. Creating listings and listing owned properties require Agent/Admin access.
- Apply migration `0002_listing_admin_audit.sql` for Admin archive/unarchive. Listing changes lock and recheck the Admin account and lock the listing, then commit status and audit together. Missing or soft-deleted listings return `404`, invalid states return `409`. Unarchive returns the listing to draft and preserves its owner and publication timestamp.
- Admin listing search supports literal text matching, owner/status filters, and descending UUID cursor pagination. It returns draft, published, and archived listings while excluding soft-deleted rows.
- `test/admin-users.test.js` includes validation tests and opt-in PostgreSQL integration coverage for normal/versioned routes, authorization, filters, pagination, session revocation, audit rollback, and concurrent changes. Run `RUN_ADMIN_DB_TESTS=1 node --test test/admin-users.test.js` against a disposable PostgreSQL database configured through `PG*` and `DB_*`. The suite creates and drops its own schema. AWS verification remains pending.

## Automated processing and cloud operations

System entry points for event triggers and deployment

| Entry point | Caller | Purpose | Status |
| --- | --- | --- | --- |
| `GET /health` | Health checker or operator | Check API responsiveness. RDS connectivity requires a separate check. | ☑ Implemented |
| `public_lambda/handler.handler` | Image upload/object/processing routes and S3 `ObjectCreated` events with prefix `listings/` | Interact with S3 and Rekognition; invoke the private backend for authentication, authorization, and database reads/writes. | ☑ Implemented, AWS deployment and trigger verification pending |
| `migrate.handler` | Deployment workflow or operator | Apply migrations or report migration status. | ☑ Handler and workflow implemented, Learner Lab execution verification pending |

### FE_19 — Image labeling and moderation

- [x] Image processing code implemented.
- [ ] AWS integration verified.

- **Feature_id:** FE_19
- **Name:** Automatic image labeling and moderation
- **Role:** Agent, Admin (listing owner; processing is automatic)
- **Depend on:** FE_18 (uploaded object and `pending` image row), S3 event notification, Rekognition
- **Flow:**
  1. S3 sends an `ObjectCreated` event for keys under `listings/` to the public image Lambda.
  2. The public Lambda checks pending work through the backend, reads object metadata, and calls Rekognition `DetectLabels` and `DetectModerationLabels`.
  3. If moderation confidence meets the block threshold, the backend marks the image `rejected`, records a reason and processing timestamp, and retains the private source.
  4. Otherwise, in one transaction it stores labels in `image_labels`, marks the image `ready`, and records the processing timestamp. Image dimensions remain nullable until dimension extraction is implemented.
  5. Owner sees image status and label chips after the image manager calls `POST /listings/{id}/images/{imageId}/complete`, or after polling `GET /listings/{id}` for S3-event processing.
- **Exception Flow:**
  - S3/Rekognition analysis runs outside transactions. Before committing labels/status, the worker locks the listing and image and rechecks the pending state, generation, and absence of a manual decision. Admin review and new generations can complete during analysis; superseded results are skipped.
  - A missing source becomes `rejected`; transient S3 or Rekognition errors leave database state unchanged for retry. Database write failures roll back the result transaction.
  - Async retry and dead-letter handling depend on AWS configuration and still require deployment verification.
  - Rekognition failures are retried according to Lambda configuration. Rejection reasons are stored and exposed to the owner and Admin.
  - Frontend behavior: the image manager uploads directly and calls `POST /listings/{id}/images/{imageId}/complete` immediately after upload.

### Image moderation implementation and AWS setup

- Apply migration `0003_image_moderation.sql` before using image processing or the image Admin APIs. It adds generation tokens, review fields, reprocess request time, and an audit table. Existing image rows receive generation UUIDs automatically.
- Upload validation accepts JPEG and PNG up to 5 MiB. `MAX_IMAGE_BYTES` can lower the limit. Dimensions remain nullable until image dimension extraction is implemented.
- Route image upload/object routes (`POST /listings/{id}/images`, `POST /listings/{id}/images/upload`, `complete`, `DELETE` image, and Admin image detail/moderation/reprocess) to the public image Lambda. `public_lambda` is the only function that interacts with S3 and Rekognition; the private backend handles authentication, ownership/Admin checks, and database reads/writes for these routes.
- Reprocess sends `{ imageId, processingVersion }` with asynchronous invocation. A `202` response confirms delivery acceptance. A delivery failure returns `503 IMAGE_PROCESSOR_UNAVAILABLE` and leaves the pending generation available for retry through the same endpoint. Monitor failed events and retry if automatic delivery is exhausted.
- Retain source files in a private media bucket to support review. Restrict direct bucket/CDN access to pending/rejected files. Previously issued signed URLs remain usable until expiry, so short URL lifetimes and storage access configuration matter when removing access.
- Approve/reprocess checks source existence and supported metadata. Legacy rejected images already deleted from S3 need a new upload. Reject records a decision without deleting the source. Owners can still explicitly delete their images.
- Tests exercise PostgreSQL state/audit transactions, authorization, duplicate and stale jobs, concurrent automatic/manual moderation, and public visibility with mocked S3, Rekognition, and Lambda delivery. Real AWS verification remains pending.

### Account profile updates

`PATCH /me` updates `displayName` and/or `email` for a verified account. Changing `email` sets `email_verified_at` to null, increments `token_version`, revokes all refresh tokens, and queues a verification email to the new address in one transaction; the client clears the session and the user must verify and log in again. `PATCH /me/password` verifies `currentPassword`, updates the hash, increments `token_version`, revokes all refresh tokens, and returns `204`.

### Email and account completion

The browser triggers email delivery through the public `POST /emails/send` route with `{ email, purpose }`, routed by API Gateway to `public_lambda` so the private backend never has to call the public worker. The public worker invokes the backend `email.prepare` IAM operation, which validates account/pending state, enforces the 3-per-hour non-failed limit, generates the verification or reset token, stores only its SHA-256 hash in `pending_registrations`/`one_time_tokens`, inserts the `email_jobs` row, and returns `{ job: { jobId, to, subject, text, html } }` server-to-server. The public worker sends through Gmail SMTP using `GMAIL_USER` and `GMAIL_APP_PASSWORD` and reports `{ operation: "email.complete", jobId, status, error }` back to the private Lambda to update job state. Email links target `{SITE_URL}/verify-email?token=...` and `{SITE_URL}/reset-password?token=...`. Raw tokens are never stored in `email_jobs` or returned to the browser.

### Next steps

1. Import curated location data and connect the location autocomplete UI.
2. Verify the image upload, S3 → Lambda → Rekognition → RDS workflow, and image visibility in the deployed AWS environment.
3. Verify Admin image moderation and asynchronous reprocessing delivery.
4. Run load, restore-drill, and accessibility checks in Learner Lab and capture report evidence.

## Supporting backend behavior

### HTTP pipeline and error envelope

1. Request ID middleware sets `req.id` from `x-request-id` or `crypto.randomUUID()` and echoes `x-request-id`.
2. CORS uses `WEB_ORIGIN` (default `http://localhost:3000`); allowed methods are `GET, POST, PATCH, DELETE, OPTIONS`; allowed headers are `Authorization, Content-Type`; `OPTIONS` returns `204`.
3. JSON bodies are parsed with a 1 MB limit.
4. `/health` and `/v1/health` return `200 { "status": "ok" }`. Auth and listing routers are mounted at both `/` and `/v1`.
5. Unknown routes return `404` with `{ error: { code: 'NOT_FOUND', message: 'Route not found.', details: null, requestId } }`.
6. `AppError` responses keep their status/code/message/details; other `status === 400` errors become `400 VALIDATION_FAILED`; all other errors become `500 INTERNAL_ERROR` with a generic message and a logged stack.
7. The Lambda adapter strips a non-`$default` API Gateway stage prefix from `rawPath` (payload v2) or `path` (v1) before invoking the Express app.

### Configuration

`getConfig()` reads environment variables on each call.

| Variable | Default / behavior |
| --- | --- |
| `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Used directly by the `pg` pool |
| `DB_PORT` | `5432` |
| `DB_SSL` | `true`/`1` enable; `false` disable; otherwise auto-enable for `*.rds.amazonaws.com` |
| `AUTH_JWT_SECRET` | Required when signing/verifying tokens |
| `AUTH_JWT_ISSUER` | `real-estate-api` |
| `AUTH_JWT_AUDIENCE` | `real-estate-web` |
| `AUTH_JWT_KID` | `2026-12` |
| `ACCESS_TOKEN_TTL_SECONDS` | `900` |
| `REFRESH_TOKEN_TTL_DAYS` | `30` |
| `PASSWORD_MIN_LENGTH` | `12` (max length fixed at `128`) |
| `LOGIN_MAX_ATTEMPTS` | `5` |
| `LOGIN_LOCK_MINUTES` | `15` |
| `WEB_ORIGIN` | `http://localhost:3000` |
| `NODE_ENV` | `development` |
| `PORT` | `3001` (local server) |
| `REGION` | `us-east-1` (media/S3 client); public worker also reads `AWS_REGION`/`AWS_DEFAULT_REGION` for Rekognition |
| `MEDIA_BUCKET` | Required private bucket for image upload, review, and processing |
| `IMAGE_INGESTER_FUNCTION_NAME` | Optional legacy queue target for standalone local Express |
| `MEDIA_PUBLIC_BASE_URL` | Optional public/CDN base URL for media; otherwise presigned GET URLs are generated |
| `MEDIA_UPLOAD_TTL_SECONDS` | `300` |
| `MAX_IMAGE_BYTES` | `5242880` (5 MiB hard maximum, configurable lower) |
| `MAX_IMAGES_PER_LISTING` | `30` |
| `REKOGNITION_MIN_CONFIDENCE` | `75` |
| `MODERATION_MIN_CONFIDENCE` | `60` |
| `MODERATION_BLOCK_THRESHOLD` | `80` |
| `SITE_URL` | Public site origin for email links (defaults to `WEB_ORIGIN`) |
| `GMAIL_USER` | Gmail SMTP sender account (public Lambda) |
| `GMAIL_APP_PASSWORD` | Gmail SMTP app password (public Lambda) |
| `DATABASE_FUNCTION_NAME` | Backend Lambda function name invoked by the public worker |
| `AWS_LAMBDA_FUNCTION_NAME` | Public worker function name used for self-invocation |
| `ADMIN_PASSWORD` | Initial Admin password used by the Migrate Lambda `init-admin` action |

The database pool uses its configured `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD`. `DB_SSL` controls TLS and enables it automatically for `*.rds.amazonaws.com` hosts. The browser uploads to the private media bucket with a presigned PUT URL generated by `public_lambda`. `public_lambda` is the only function that interacts with S3 and Rekognition, invokes the backend for authentication, authorization, and database work, sends email jobs through Gmail SMTP via `POST /emails/send`, and handles S3 `ObjectCreated` events under `listings/`.

### Database migrations

- `src/db/migrate.js` loads `database/schema.sql` as `0000_schema.sql` then sorted `database/migrations/NNNN_description.sql` files and stores SHA-256 checksums in `schema_migrations`.
- `runMigrations()` holds `pg_advisory_lock(4921)`, adopts an existing schema baseline when applicable, and executes pending files in a transaction unless the file manages its own transaction or starts with `-- migrate:no-transaction`.
- `npm run db:migrate` / `npm run db:init` apply migrations; `npm run db:status` reports `applied`, `pending`, or `modified`.
- `migrate.js` at the backend root is the Lambda handler; it accepts `migrate` (default; `up`/`init` map to it) or `status`, returns `{ ok, action, results|migrations }` or `{ ok: false, error }`, and closes the pool in `finally`.

## Local development

- `npm run dev` in `backend/` runs `node --watch app.js`; `npm start` runs `node app.js` on `PORT` (default `3001`).
- `npm run build` runs cross-platform syntax checks on the entry points, `src/`, and scripts.
- `npm test` runs `node --test` against `test/`.
- With Docker running, `npm run test:integration` starts a disposable PostgreSQL 16/PostGIS container, enables all database suites, runs the tests, and removes the container and its volumes afterward. AWS calls are mocked. The image is downloaded if needed.
- For an existing disposable PostgreSQL/PostGIS database, set `RUN_ADMIN_DB_TESTS=1`, `RUN_LOCATION_DB_TESTS=1`, and `RUN_LISTING_DB_TESTS=1`. Point both `PG*` (test setup) and `DB_*` (application pool) at that database, with `DB_SSL=false` for local Docker. Suites create and remove isolated schemas and require extension access. The backend CI job supplies PostGIS and enables all three flags.
- `npm run db:migrate`, `db:init`, and `db:status` use `src/db/migrate.js`.
- Docker Compose starts PostgreSQL/PostGIS, mounts `database/schema.sql`, and runs `npm run db:migrate` before starting the dev server.
