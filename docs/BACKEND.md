# Backend

The current backend is a CommonJS Node.js service built with Express. It serves the health endpoint, authentication API, listing CRUD/public-browsing APIs, and listing-image APIs locally and through a Lambda adapter (`serverless-http`). It also contains an S3-event image ingester Lambda and a SQL migration runner/Lambda handler.

The location autocomplete, admin role/moderation endpoints, frontend listing pages, and full AWS deployment wiring remain planned. See [API.md](API.md), [DATABASE.md](DATABASE.md), and [PLANS.md](PLANS.md) for those planned contracts.

## Actors

The application has four actors:

| Actor | Definition |
| --- | --- |
| **Guest** | Unauthenticated visitor. Can browse public content and start authentication flows. |
| **User** | Authenticated account with `role = user`. Can manage their own session/profile; cannot create listings until promoted. |
| **Agent** | Authenticated account with `role = agent`. Can do all user actions plus create, edit, publish, archive, and manage their own listings and images. |
| **Admin** | Authenticated account with `role = admin`. Can do agent actions plus manage user roles/accounts, moderate content, and unarchive listings. |

## Directory structure (current)

```
backend/
├── app.js                    # Express app: request ID, CORS, JSON parsing, health route,
│                             # mounts auth and listing routers at / and /v1, 404 + error envelope
├── lambda.js                 # Lambda entry: serverless-http wrapper, strips API Gateway stage prefix
├── ingester.js               # Lambda entry: S3 ObjectCreated image ingester (Rekognition)
├── migrate.js                # Lambda entry: migration handler ({ok, action, results|migrations})
├── package.json              # Scripts and dependencies (express, jose, pg, serverless-http, AWS SDK v3)
├── src/
│   ├── db/
│   │   └── migrate.js        # Migration loader, runner, status, advisory lock, CLI
│   ├── lib/
│   │   ├── config.js         # Environment parsing (db, jwt, password, login, media, rekognition)
│   │   ├── db.js             # Lazy pg Pool (max 1) connecting directly to RDS, withTransaction, closePool
│   │   ├── errors.js         # AppError + validation/invalid-credentials/forbidden/not-found/conflict helpers
│   │   ├── jwt.js            # HS256 access token sign/verify with jose
│   │   ├── password.js       # scrypt hash/verify + dummy verification
│   │   ├── rekognition.js    # DetectLabels / DetectModerationLabels wrappers and moderation decision
│   │   ├── s3.js             # Presigned PUT/GET URLs, HeadObject/GetObject, DeleteObject, media URL helper
│   │   └── tokens.js         # randomToken, sha256Hex, uuidv7
│   ├── middleware/
│   │   └── auth.js           # requireAuth, optionalAuth, requireRole, user load, status/token_version checks
│   └── modules/
│       ├── auth/
│       │   └── routes.js     # /auth/register, login, refresh, logout, forgot-password,
│       │                     # reset-password, verify-email, and GET /me
│       └── listings/
│           ├── routes.js     # Listing CRUD, publish/archive, public list/detail, /me/listings, images
│           ├── service.js    # SQL queries, state transitions, image processing, serialization
│           └── validation.js # Strict body/query validation, filters, cursor codec, upload/reorder rules
└── test/
    ├── auth-utils.test.js       # password, JWT, and token helper tests
    ├── health.test.js           # Lambda handler health tests (direct and stage-prefixed paths)
    ├── listings-routes.test.js  # listing route error/validation and ingester key tests
    ├── listings-validation.test.js # listing validation, query parsing, cursor, image rules tests
    └── migrate.test.js          # migration loader/executor/handler tests
```

Notes:
- There is no `src/db/schema/`, `src/modules/locations`, `src/modules/admin`, or Hono app in the current tree.
- `src/modules/auth/routes.js` contains route handlers directly; listings are split into `routes.js`, `service.js`, and `validation.js`.
- `lambda.js` is the API Lambda entry, `ingester.js` the S3-event ingester Lambda entry, and `migrate.js` the migration Lambda entry.
- The database connection is a module-scoped `pg.Pool` (max 1) connecting directly to the private RDS PostgreSQL/PostGIS endpoint using env credentials; no RDS Proxy is used.

## Feature specifications

Current implementation status: `FE_01`–`FE_08` are implemented by the backend/frontend (with `FE_07` available via the API client and no dedicated page). Backend APIs for `FE_09`–`FE_11` (public listing feed/search/detail), `FE_13`–`FE_20` (listing CRUD, publish/archive, image upload/management), and `FE_21` (`/me/listings`) are implemented; `FE_19` also includes the S3-event ingester handler, pending AWS event-notification wiring. `FE_12` (location autocomplete), `FE_22`–`FE_23` (admin user/moderation), and the frontend listing pages/dashboard listing tools remain planned; the current dashboard is an account shell.

### FE_01 — Account registration

- **Feature_id:** FE_01
- **Name:** Account registration
- **Role:** Guest
- **Depend on:** None (creates the account in `users`; issues email-verification token)
- **Flow:**
  1. Guest opens `/register` and submits `email`, `password`, and `displayName`.
  2. Client validates the fields and calls `POST /auth/register`.
  3. Server normalizes email, checks password rules (12–128 chars, not equal to email/display name), hashes the password with scrypt, and creates a user with `role = user`, `status = active`, `token_version = 1`.
  4. Server creates a 24-hour `email_verification` one-time token, creates a refresh-token family, and signs a 15-minute access token.
  5. Server returns `201` with `{ user, accessToken, refreshToken, tokenType, expiresIn }`; client stores the session and redirects to `/dashboard`.
- **Exception Flow:**
  - Invalid/missing/unknown fields, invalid email, bad password length, or password equal to email/display name → `400 VALIDATION_FAILED` with field details.
  - Duplicate email → `409 EMAIL_ALREADY_REGISTERED`.
  - Verification email delivery is not configured yet; in non-production the token is logged for development. Missing SES configuration does not fail registration.
  - Database or token-signing failure → `500 INTERNAL_ERROR`.

### FE_02 — Login

- **Feature_id:** FE_02
- **Name:** Login
- **Role:** Guest
- **Depend on:** FE_01 (existing account), refresh-token store, JWT signing
- **Flow:**
  1. Guest opens `/login` and submits email and password.
  2. Client calls `POST /auth/login`; server looks up the user by `lower(email)`.
  3. Server verifies the password with scrypt and checks account lock/disabled state.
  4. Server resets failed-login counters, creates a new refresh-token family/session, and signs an access token.
  5. Server returns `200` with the auth payload; client stores the session and redirects to `returnTo` or `/dashboard`.
- **Exception Flow:**
  - Unknown email or wrong password → `401 INVALID_CREDENTIALS` (unknown email still runs a dummy scrypt verification so timing does not reveal account existence).
  - Five failed logins within 15 minutes → account is locked for 15 minutes; while locked → `429 ACCOUNT_LOCKED`. The attempt that triggers the lock still returns `401 INVALID_CREDENTIALS`.
  - Disabled account → `403 ACCOUNT_DISABLED` after password verification.
  - Invalid body fields → `400 VALIDATION_FAILED`.
  - Database failure → `500 INTERNAL_ERROR`.

### FE_03 — Refresh session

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
  - Disabled user → `403 ACCOUNT_DISABLED`.
  - Missing/invalid body → `400 VALIDATION_FAILED`.
  - Network/server failure → client clears tokens in the refresh helper and treats the user as anonymous.

### FE_04 — Logout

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

### FE_05 — Forgot password request

- **Feature_id:** FE_05
- **Name:** Password-reset request
- **Role:** Guest
- **Depend on:** FE_01 (account existence), `one_time_tokens` table
- **Flow:**
  1. Guest opens `/forgot-password` and submits email.
  2. Client calls `POST /auth/forgot-password` with the normalized email.
  3. If the account exists and has fewer than 3 `password_reset` tokens created in the last hour, server creates a 1-hour single-use reset token (SHA-256 hash stored).
  4. Server always returns `202` with a generic message; UI shows "If the account exists, a reset link has been sent."
- **Exception Flow:**
  - Invalid email/body → `400 VALIDATION_FAILED`.
  - Unknown email or rate limit reached (3 per hour) → no token is created but response is still `202` to prevent account enumeration.
  - Email delivery is not configured yet; in non-production the reset token is logged for development.
  - Database failure → `500 INTERNAL_ERROR`.

### FE_06 — Reset password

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

- **Feature_id:** FE_07
- **Name:** Email verification
- **Role:** Guest (with a verification token)
- **Depend on:** FE_01 (verification token issued at registration), `one_time_tokens`/`users` tables
- **Flow:**
  1. Guest follows the verification link carrying a token and the client calls `POST /auth/verify-email` with `{ token }`.
  2. Server looks up the matching `email_verification` token by hash.
  3. If unused and unexpired, server marks the token used and sets `users.email_verified_at` (preserving an existing value).
  4. Server returns `204`; profile displays `emailVerified: true`.
- **Exception Flow:**
  - Missing/invalid token → `400 VALIDATION_FAILED` (`Invalid verification token.`).
  - Expired token → `400 VALIDATION_FAILED` (`Verification token has expired.`).
  - Already-used token → `204` (idempotent).
  - Database failure → `500 INTERNAL_ERROR`.

### FE_08 — View own profile

- **Feature_id:** FE_08
- **Name:** Current user profile and account overview
- **Role:** User, Agent, Admin
- **Depend on:** FE_02/FE_03 (authenticated session)
- **Flow:**
  1. Authenticated actor opens `/dashboard`; the auth context exposes the signed-in user and refreshes the session if needed.
  2. Client calls `GET /me` with the bearer access token.
  3. Server validates the token, loads the user, checks account status and `token_version`, and returns `{ id, email, displayName, role, emailVerified, createdAt }`.
  4. Dashboard displays the account details and role; listing tools are shown only for `agent`/`admin`. A `user` sees a note to ask an admin for promotion.
- **Exception Flow:**
  - Missing/invalid token → `401 UNAUTHORIZED` or `401 TOKEN_INVALID`.
  - Expired token → client refreshes once and retries; if refresh fails → redirect to login.
  - Revoked token (`token_version` mismatch) → `401 TOKEN_REVOKED`; client clears session and redirects.
  - Disabled account → `403 ACCOUNT_DISABLED`.
  - Database failure → `500 INTERNAL_ERROR`.

### FE_09 — View estate listings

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
  - Draft, archived, soft-deleted, and unapproved listings are excluded from the public feed.
  - Public viewing does not require a bearer token; an expired local session does not block the feed.
  - Current implementation note: backend `GET /listings` supports the public feed (for example with `sort=newest`); landing-page UI rendering is still planned.

### FE_10 — Search listings

- **Feature_id:** FE_10
- **Name:** Listing search
- **Role:** Guest, User, Agent, Admin
- **Depend on:** FE_09 (public listing data), `listings` (PostGIS + full-text index), `listing_images`/`image_labels` for cover/labels
- **Flow:**
  1. Actor opens `/search` and provides filters in the URL: `q`, `lat`/`lng`/`radiusKm` or `bbox`, price range + `currency`, bedrooms, bathrooms, area range, property types, `sort`, `cursor`, `limit`.
  2. Client calls `GET /listings` with the validated query parameters.
  3. Server builds one parameterized SQL query combining full-text search, PostGIS radius/bbox, filters, sort, and keyset cursor pagination (limit up to 100).
  4. Server returns published, non-deleted listing summaries with cover image, top labels, `nextCursor`, and optional `total`; client renders results and map markers.
- **Exception Flow:**
  - Invalid filter combinations (e.g. `lat`/`lng` without `radiusKm`, `bbox` with `radiusKm`, `sort=distance` without coordinates, price filter without currency) or invalid values → `400 VALIDATION_FAILED`.
  - Invalid/expired cursor is rejected as a validation error rather than interpreted as SQL.
  - Database failure → `500 INTERNAL_ERROR`.

### FE_11 — View listing detail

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

- **Feature_id:** FE_12
- **Name:** Location autocomplete
- **Role:** Guest, User, Agent, Admin
- **Depend on:** `locations` lookup table
- **Flow:**
  1. Actor types in a location field (`?q=...&limit=...`); client calls `GET /locations/suggest`.
  2. Server validates `q`/`limit` and queries the curated `locations` table.
  3. Matches are ranked by prefix then population and returned as `{ data: [{ city, state, country, lat, lng }] }`.
  4. Client shows suggestions for selection in search and listing forms.
- **Exception Flow:**
  - Missing/invalid query or limit → `400 VALIDATION_FAILED`.
  - No matches → empty `data` list.
  - Database failure → `500 INTERNAL_ERROR`.
  - Current status: the location autocomplete endpoint is not implemented yet.

### FE_13 — Create listing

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
  - Non-owner caller → `403 NOT_OWNER`; role `user` → `403 FORBIDDEN`.
  - Missing listing → `404 LISTING_NOT_FOUND`.
  - Disallowed state change → `409 INVALID_STATE_TRANSITION`.
  - Missing/invalid token → `401`.

### FE_15 — Delete listing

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

- **Feature_id:** FE_18
- **Name:** Request image upload
- **Role:** Agent, Admin (listing owner)
- **Depend on:** FE_13 (existing listing), S3 media bucket
- **Flow:**
  1. Owner selects an image in `/dashboard/listings/{id}/edit`; client checks type (`jpeg`/`png`/`webp`) and size (≤ 15 MB) before upload.
  2. Client calls `POST /listings/{id}/images` with `{ contentType, sizeBytes }` and the bearer token.
  3. Server verifies ownership, checks the 30-image listing limit, inserts a `pending` `listing_images` row, and generates a presigned `PUT` URL for key `listings/{listingId}/{imageId}.{ext}`.
  4. Server returns `201` with `{ imageId, uploadUrl, method, headers, expiresAt }`.
  5. Client uploads the file directly to S3 using the presigned URL (no bearer header) and begins polling image status.
- **Exception Flow:**
  - Invalid content type, size, or body fields → `400 VALIDATION_FAILED`.
  - Listing already has 30 images → `403 IMAGE_LIMIT_REACHED`.
  - Non-owner → `403 NOT_OWNER`; missing listing → `404 LISTING_NOT_FOUND`; missing/invalid token → `401`.
  - Upload exceeds the presigned policy → `413 PAYLOAD_TOO_LARGE`.

### FE_19 — Image labeling and moderation

- **Feature_id:** FE_19
- **Name:** Automatic image labeling and moderation
- **Role:** Agent, Admin (listing owner; processing is automatic)
- **Depend on:** FE_18 (uploaded object and `pending` image row), S3 event notification, Rekognition
- **Flow:**
  1. S3 sends an `ObjectCreated` event for keys under `listings/` to the ingester Lambda.
  2. Ingester decodes/validates the key, reads the object metadata, and calls Rekognition `DetectLabels` and `DetectModerationLabels`.
  3. If moderation confidence meets the block threshold, ingester deletes the S3 object, marks the image `rejected`, and stores a generic rejection reason.
  4. Otherwise, in one transaction it stores labels in `image_labels`, marks the image `ready`, and records dimensions/processing timestamp.
  5. Owner sees image status and label chips after the frontend polls `GET /listings/{id}` (or calls the complete endpoint after 60 seconds).
- **Exception Flow:**
  - Duplicate S3 events are idempotent: if the image is already `ready`/`rejected`, the handler returns immediately.
  - S3 delete failure on a rejected image leaves the row `pending` for retry.
  - Async invocation retries twice; persistent failures go to the dead-letter queue.
  - Rekognition errors cause retries; rejected images are still shown to the owner with a generic reason.
  - Frontend polling stops after 60 seconds and falls back to `POST /listings/{id}/images/{imageId}/complete`.

### FE_20 — Manage listing images

- **Feature_id:** FE_20
- **Name:** Complete, reorder, and remove listing images
- **Role:** Agent, Admin (listing owner)
- **Depend on:** FE_18, FE_19 (image records and processing state)
- **Flow:**
  1. **Complete upload (fallback):** after 60 seconds without an S3 event, client calls `POST /listings/{id}/images/{imageId}/complete`; server checks S3 `HeadObject` and processes the image synchronously, returning `200`.
  2. **Reorder:** owner drags images; client calls `PATCH /listings/{id}/images/order` with `{ imageIds }`; server checks the IDs belong to the listing and rewrites positions in one transaction, returning `200`.
  3. **Delete:** owner removes an image; client calls `DELETE /listings/{id}/images/{imageId}`; server verifies ownership, deletes the image record, and removes the S3 object, returning `204`.
- **Exception Flow:**
  - Invalid IDs, duplicates, or more than 30 IDs in reorder → `400 VALIDATION_FAILED`.
  - Non-owner → `403 NOT_OWNER`; missing listing/image → `404 LISTING_NOT_FOUND` or `404 IMAGE_NOT_FOUND`.
  - Missing/invalid token → `401`.
  - Database or S3 failure → `500 INTERNAL_ERROR`.

### FE_21 — Seller dashboard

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
  - Current implementation note: backend `GET /me/listings` is implemented; the dashboard UI still shows account info and a listing-tools placeholder.

### FE_22 — Admin user and role management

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
  - Current status: the promotion/disable admin API is planned; promotion is currently done by seed script or direct DB update.

### FE_23 — Admin moderation and recovery

- **Feature_id:** FE_23
- **Name:** Content moderation and listing recovery
- **Role:** Admin
- **Depend on:** FE_11 (listing detail), FE_17 (archive state), FE_19 (image moderation)
- **Flow:**
  1. Admin opens a listing or moderation view and can view drafts and rejected images.
  2. Admin reviews a rejected image and either keeps the rejection or overrides/re-processes it.
  3. Admin can restore an archived listing through the admin-only unarchive transition (`archived` → previous public state).
  4. Server checks the caller has role `admin`, updates the listing/image state, and returns the updated resource.
  5. Owner sees the restored listing/image on their next refresh.
- **Exception Flow:**
  - Non-admin caller → `403 FORBIDDEN` (or `403 NOT_OWNER` on owner-scoped routes).
  - Missing listing/image → `404 LISTING_NOT_FOUND` or `404 IMAGE_NOT_FOUND`.
  - Unarchive from a non-archived state → `409 INVALID_STATE_TRANSITION`.
  - Database/S3 failure → `500 INTERNAL_ERROR`.
  - Current status: admin moderation and unarchive endpoints are planned; the operational runbook describes manual override/re-run steps.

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
| `AWS_REGION` / `AWS_DEFAULT_REGION` | `us-east-1` (S3 and Rekognition clients) |
| `MEDIA_BUCKET` | Required for image upload, presigning, and image processing |
| `MEDIA_PUBLIC_BASE_URL` | Optional public/CDN base URL for media; otherwise presigned GET URLs are generated |
| `MEDIA_UPLOAD_TTL_SECONDS` | `300` |
| `MAX_IMAGE_BYTES` | `15728640` (15 MiB) |
| `MAX_IMAGES_PER_LISTING` | `30` |
| `REKOGNITION_MIN_CONFIDENCE` | `75` |
| `MODERATION_MIN_CONFIDENCE` | `60` |
| `MODERATION_BLOCK_THRESHOLD` | `80` |
| `SES_FROM_EMAIL` | Presence suppresses dev token logging |

The database pool connects directly to the configured RDS PostgreSQL/PostGIS endpoint with `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD`. No RDS Proxy is used; `DB_SSL` controls TLS and enables it automatically for `*.rds.amazonaws.com` hosts. Media uploads use presigned PUT URLs generated by the API Lambda; the browser uploads directly to the private S3 media bucket, and the S3 event invokes `ingester.js` to call Rekognition and update RDS.

### Database migrations

- `src/db/migrate.js` loads `database/schema.sql` as `0000_schema.sql` then sorted `database/migrations/NNNN_description.sql` files and stores SHA-256 checksums in `schema_migrations`.
- `runMigrations()` holds `pg_advisory_lock(4921)`, adopts an existing schema baseline when applicable, and executes pending files in a transaction unless the file manages its own transaction or starts with `-- migrate:no-transaction`.
- `npm run db:migrate` / `npm run db:init` apply migrations; `npm run db:status` reports `applied`, `pending`, or `modified`.
- `migrate.js` at the backend root is the Lambda handler; it accepts `migrate` (default; `up`/`init` map to it) or `status`, returns `{ ok, action, results|migrations }` or `{ ok: false, error }`, and closes the pool in `finally`.

## Local development

- `npm run dev` in `backend/` runs `node --watch app.js`; `npm start` runs `node app.js` on `PORT` (default `3001`).
- `npm run build` runs `node --check` on the entry points and every `src/**/*.js` file.
- `npm test` runs `node --test` against `test/`.
- `npm run db:migrate`, `db:init`, and `db:status` use `src/db/migrate.js`.
- Docker Compose starts PostgreSQL/PostGIS, mounts `database/schema.sql`, and runs `npm run db:migrate` before starting the dev server.
