# API Design

REST API served by API Gateway (HTTP API) in front of Lambda functions. All routes are under `/v1`. The private backend Lambda handles authentication, listing/search/admin APIs, and database reads and writes. The public image Lambda is the only function that interacts with S3 and Rekognition: it handles image upload/object and processing routes and invokes the private backend for authorization and database persistence.

Base URL: `https://{api-id}.execute-api.{region}.amazonaws.com/v1` (behind CloudFront at `https://api.{domain}/v1` in prod).

## Conventions

- JSON request/response bodies; `Content-Type: application/json`.
- Field names are `camelCase`.
- Timestamps are ISO-8601 UTC strings (`2026-12-10T09:30:00Z`).
- IDs are UUIDv7 strings.
- Money: `priceAmount` is a positive JSON number with up to 2 decimals and a maximum of `999999999999.99`, matching PostgreSQL `numeric(14,2)`. Invalid prices return `400 VALIDATION_FAILED` on create and update. `currency` is an ISO-4217 code. Sorting and filtering are on `priceAmount`.
- Unknown request fields are rejected (strict validation).
- List endpoints use opaque cursor pagination, never offset. Timestamp cursors retain PostgreSQL microseconds so records within the same millisecond are not skipped. Clients must pass cursors back unchanged.
- Protected routes require `Authorization: Bearer <access-token>`. A Lambda authorizer validates the token signature, `iss`, `aud`, and `exp`; handlers additionally check that the account is active and the token version matches.

## Authentication model

| Token | Format | Lifetime | Storage |
| --- | --- | --- | --- |
| Access token | JWT, HS256, `kid` header | 15 minutes | Client memory |
| Refresh token | Opaque 32-byte random, base64url | 30 days | `sessionStorage`; only the SHA-256 hash is stored server-side |

Access token claims:

```json
{
  "iss": "real-estate-api",
  "aud": "real-estate-web",
  "sub": "0192f3a4-5b6c-7d8e-9f01-23456789abcd",
  "sid": "0192f3a4-5b6c-7d8e-9f01-23456789abcf",
  "role": "agent",
  "ver": 3,
  "iat": 1765355400,
  "exp": 1765356300
}
```

- `sub` is the `users.id`; `sid` identifies the session/family; `ver` is `users.token_version`.
- Refresh tokens are rotated on every use. Reusing a already-rotated token revokes the whole family and returns `401 TOKEN_REVOKED`.
- `POST /auth/logout` revokes the presented refresh token. `POST /auth/reset-password` bumps `token_version` and revokes all sessions for the user.
- Accounts must verify their email before logging in, refreshing a session, or calling protected routes. Unverified login/refresh and protected requests return `403 EMAIL_NOT_VERIFIED`. Changing the email through `PATCH /me` clears `email_verified_at`, bumps `token_version`, revokes refresh tokens, and sends a new verification email.
- Passwords are hashed with scrypt; a login failure does not reveal whether the email exists.
- Five failed logins within 15 minutes lock the account for 15 minutes (`429 ACCOUNT_LOCKED`).

## Compute routing

API Gateway routes image upload/object and processing endpoints to the public image Lambda outside the VPC:

- `POST /listings/{id}/images`
- `POST /listings/{id}/images/upload`
- `POST /listings/{id}/images/{imageId}/complete`
- `DELETE /listings/{id}/images/{imageId}`
- `GET /admin/images/{imageId}`
- `PATCH /admin/images/{imageId}/moderation`
- `POST /admin/images/{imageId}/reprocess`

All other routes use the private backend Lambda inside the VPC. The public image Lambda is the only function that interacts with S3 and Rekognition: it creates presigned upload URLs, stores bytes from direct uploads, checks/reads/deletes media objects, and calls Rekognition. It invokes the private backend through IAM to authenticate/authorize callers and to read or write the database. The backend performs only database work for these routes; it needs no S3 or Rekognition permissions and no S3 Gateway Endpoint or NAT.

## Endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | none | Liveness probe |
| `POST` | `/auth/register` | none | Create a pending registration and send a verification email |
| `POST` | `/auth/login` | none | Exchange email + password for tokens |
| `POST` | `/auth/refresh` | none | Rotate a refresh token and issue a new access token |
| `POST` | `/auth/logout` | bearer | Revoke the current refresh token |
| `POST` | `/auth/forgot-password` | none | Request a password-reset token |
| `POST` | `/auth/reset-password` | none | Set a new password with a reset token |
| `POST` | `/auth/verify-email` | none | Confirm an email address with a token |
| `POST` | `/auth/resend-verification` | none | Request another verification email |
| `GET` | `/listings` | none | Search published listings |
| `GET` | `/listings/{id}` | none | Listing detail with images + labels |
| `GET` | `/locations/suggest` | none | Location autocomplete |
| `POST` | `/listings` | agent | Create a draft listing |
| `PATCH` | `/listings/{id}` | owner | Update a listing |
| `DELETE` | `/listings/{id}` | owner | Soft-delete a listing |
| `POST` | `/listings/{id}/publish` | owner | Transition `draft` → `published` |
| `POST` | `/listings/{id}/archive` | owner | Transition `published` → `archived` |
| `POST` | `/listings/{id}/images` | owner | Get a presigned upload URL |
| `POST` | `/listings/{id}/images/upload` | owner | Upload image bytes directly (same 30-image / 5 MiB / JPEG-PNG rules) |
| `POST` | `/listings/{id}/images/{imageId}/complete` | owner | Mark upload finished (fallback if the S3 event lags) |
| `DELETE` | `/listings/{id}/images/{imageId}` | owner | Remove an image |
| `PATCH` | `/listings/{id}/images/order` | owner | Reorder images |
| `GET` | `/me` | bearer | Current user profile |
| `GET` | `/me/listings` | agent | Listings owned by the caller |

## Admin account management

The following endpoints are implemented under `/admin/users` and `/v1/admin/users`. They use the existing Express authentication middleware and require an active `admin` account. The role is read from the database. Apply `database/migrations/0001_account_admin_audit.sql` before using mutations.

| Method | Path | Purpose | Success |
| --- | --- | --- | --- |
| `GET` | `/admin/users` | Search and paginate accounts | `200` |
| `GET` | `/admin/users/{id}` | Read one account | `200` |
| `PATCH` | `/admin/users/{id}/role` | Change role with an administrative reason | `200` |
| `PATCH` | `/admin/users/{id}/status` | Disable or reactivate an account with a reason | `200` |

Account responses contain `id`, `email`, `displayName`, `role`, `status`, `emailVerified`, `createdAt`, and `updatedAt`. Password hashes, token versions, and session tokens are excluded.

`GET /admin/users` accepts optional `q` (case-insensitive literal substring of email/display name, at most 200 characters), `role` (`user`, `agent`, `admin`), `status` (`active`, `disabled`), `limit` (1-100, default 20), and `cursor`. Parameters must occur once and unknown parameters are rejected. Results are ordered by UUID descending and returned as `{ data: [account], nextCursor }`. Preserve the filters when following `nextCursor`. An empty or final page has `nextCursor: null`.

Role changes accept `{ "role": "agent", "reason": "Approved to post listings" }`. Status changes accept `{ "status": "disabled", "reason": "Account under review" }` or status `active`. A trimmed reason of 1-1000 characters is required. Unknown fields and invalid values return `400 VALIDATION_FAILED`. Malformed user IDs return `400`; missing users return `404 USER_NOT_FOUND`.

A changed value increments `token_version`, revokes every refresh token for the target, and writes an `account_admin_audit` row in one transaction. Existing sessions must sign in again, including after reactivation. Retrying a change to the current value returns the profile without further revocation or audit entries. Bootstrap the first Admin through database administration tooling.

Mutations serialize with transaction advisory lock `4922` and recheck the acting Admin under lock. Demoting or disabling the last active Admin returns `409 LAST_ACTIVE_ADMIN`. Self-demotion and self-disabling are allowed when another active Admin exists. Every route returns `401` for an invalid session and `403` for an authenticated caller without Admin access. A disabled account returns `403 ACCOUNT_DISABLED`.

Account role changes preserve the existing listing ownership rules. Creating a new listing and calling `/me/listings` require Agent/Admin access. Existing owner mutation routes currently check ownership, so a demoted owner can still modify their existing listings while their account is active.

## Admin listing management

These APIs require an active Admin and are available at `/admin/listings` and `/v1/admin/listings`. Apply migration `0002_listing_admin_audit.sql` before invoking state changes.

| Method | Path | Purpose | Success |
| --- | --- | --- | --- |
| `GET` | `/admin/listings` | Search listings across all owners and live states | `200` |
| `POST` | `/admin/listings/{id}/archive` | Take a published listing out of public view | `200` |
| `POST` | `/admin/listings/{id}/unarchive` | Return an archived listing to draft | `200` |

The list accepts optional `q` (literal case-insensitive substring of title, description, address line, or city, up to 200 characters), `ownerId` (UUID), `status` (`draft`, `published`, `archived`), `limit` (1–100, default 20), and `cursor`. Unknown, repeated, or invalid query parameters return `400 VALIDATION_FAILED`. Results exclude soft-deleted listings and are ordered by UUID descending. Responses are `{ data: [listing], nextCursor }`. Keep the same filters when following the cursor.

Administrative listing summaries contain `id`, `ownerId`, `title`, `description`, `propertyType`, `status`, `priceAmount`, `currency`, `areaSqm`, `city`, `country`, `createdAt`, `updatedAt`, and `publishedAt`. For full details, the existing `GET /listings/{id}` allows an Admin to view a live listing in any state.

Both mutations accept `{ "reason": "Listing requires review" }`, with a trimmed reason of 1–1000 characters and no extra fields. Archive requires `published` and transitions to `archived`. Unarchive requires `archived` and transitions to `draft`, allowing the owner to review the property and use the regular publish API. Both return the updated administrative listing summary. Ownership, images, and the original publication timestamp are preserved.

Malformed IDs or input return `400`; missing or soft-deleted listings return `404 LISTING_NOT_FOUND`. An invalid transition, including repeating a completed transition, returns `409 INVALID_STATE_TRANSITION`. Invalid sessions return `401`; authenticated callers without Admin access return `403`.

Mutations recheck and hold the acting Admin's account access under a database row lock, then lock the listing. The status update and `listing_admin_audit` insertion commit in one transaction. The audit contains actor, listing, previous/new status, reason, request ID, and timestamp. Concurrent identical archive requests produce one successful transition and one `409`, with one audit entry. Returning a listing to draft keeps it outside public search until its owner publishes it again.

## Admin image moderation

Apply migration `0003_image_moderation.sql`. These routes require an active Admin and are mounted at both `/admin/images` and `/v1/admin/images`.

| Method | Path | Purpose | Success |
| --- | --- | --- | --- |
| `GET` | `/admin/images` | List images by optional status/listing with cursor pagination | `200` |
| `GET` | `/admin/images/{imageId}` | View labels, moderation fields and a short-lived source URL | `200` |
| `POST` | `/admin/images/{imageId}/reprocess` | Request another Rekognition analysis | `202` |
| `PATCH` | `/admin/images/{imageId}/moderation` | Manually approve or reject an image | `200` |

List query fields are `status` (`pending`, `ready`, `rejected`), `listingId` (UUID), `limit` (1-100, default 20), and `cursor`. Unknown/repeated fields are rejected. Soft-deleted listings are excluded. The response is `{ data: [image], nextCursor }`, ordered by UUID descending. List items contain image/listing IDs, status, type/size/dimensions, generation, and moderation timestamps, actor, and reason. Detail additionally loads labels and returns `sourceAvailable` plus `url` (private signed GET, 300 seconds, or null when missing).

Manual moderation accepts `{ "decision": "approve", "reason": "Reviewed by administrator" }` with decision `approve` or `reject`. Reprocess accepts `{ "reason": "Analyze again" }`. Reasons are trimmed, required, and limited to 1000 characters. Both return `{ imageId, status, processingVersion }`. Approve sets `ready`, reject sets `rejected`, and reprocess sets `pending` and clears the previous manual decision and labels.

Approval and reprocessing require a source object on S3 and supported JPEG/PNG metadata within the 5 MiB limit. Missing sources return `409 IMAGE_SOURCE_MISSING`; unsupported sources return `409 INVALID_IMAGE_SOURCE`. Manual rejection remains available for a missing source. Invalid IDs/payloads return `400`, inaccessible or missing image records return `404 IMAGE_NOT_FOUND`, invalid sessions return `401`, and non-Admin callers return `403`.

The public image Lambda invokes the private backend to authorize the Admin, validate the S3 source, and commit the reprocess request and audit row. It then queues `{ imageId, processingVersion }` through asynchronous self-invocation. A delivery/configuration failure returns `503 IMAGE_PROCESSOR_UNAVAILABLE`. The pending generation and audit remain durable, and retrying the same endpoint resends the same generation without another audit entry. `202` confirms delivery acceptance, with completion observed through image detail. Configure Lambda retries and a failed-event destination for processing failures.

Image mutations and audit insertion commit together. Row locks and generation checks ensure that a delayed or duplicate worker cannot overwrite a manual decision. Sources rejected by the current worker or Admin are retained privately for review. Existing sources deleted by older code require another upload. Public listing details contain only ready images. Owner responses can show other statuses and reasons with null URLs. Review URLs are issued by the Admin detail endpoint through the public image Lambda. Previously issued signed URLs remain valid until expiration.

S3 and Rekognition calls in the public image Lambda run outside database transactions. Before saving labels and status, the backend locks the current image and checks that it is still pending with the same generation and no manual decision. Admin decisions and new reprocessing requests can complete during analysis; superseded results are discarded. Concurrent workers may repeat AWS analysis, but only the first valid result updates the database.

## Error response

Every non-2xx response:

```json
{
  "error": {
    "code": "LISTING_NOT_FOUND",
    "message": "Listing not found.",
    "details": null,
    "requestId": "b1e6c0f2-7a4f-4d1e-9f0a-2c3d4e5f6a7b"
  }
}
```

| HTTP | `code` examples | Meaning |
| --- | --- | --- |
| 400 | `VALIDATION_FAILED`, `INVALID_RESET_TOKEN` | Invalid body/query or a consumed/expired reset token |
| 401 | `UNAUTHORIZED`, `INVALID_CREDENTIALS`, `TOKEN_EXPIRED`, `TOKEN_INVALID`, `TOKEN_REVOKED` | Missing/invalid credentials or token |
| 403 | `FORBIDDEN`, `NOT_OWNER`, `IMAGE_LIMIT_REACHED`, `ACCOUNT_DISABLED`, `EMAIL_NOT_VERIFIED` | Authenticated but not allowed |
| 404 | `LISTING_NOT_FOUND`, `IMAGE_NOT_FOUND` | Resource does not exist or is not visible |
| 409 | `INVALID_STATE_TRANSITION`, `ALREADY_PUBLISHED`, `EMAIL_ALREADY_REGISTERED` | Conflict with current state |
| 413 | `PAYLOAD_TOO_LARGE` | JSON request body exceeds 1 MiB or raw image upload exceeds the image limit; S3 upload failures are separate |
| 429 | `RATE_LIMITED`, `ACCOUNT_LOCKED` | Throttled or temporarily locked after failed logins |
| 500 | `INTERNAL_ERROR` | Unhandled; `requestId` correlates with logs |

## Authentication endpoints

All auth endpoints return the standard error envelope on failure. Auth responses use one shared shape:

```json
{
  "user": {
    "id": "0192f3a4-5b6c-7d8e-9f01-23456789abcd",
    "email": "agent@example.com",
    "displayName": "Nguyen A",
    "role": "agent",
    "emailVerified": true,
    "createdAt": "2026-11-20T10:00:00Z"
  },
  "accessToken": "eyJhbGciOiJIUzI1NiIsImtpZCI6IjIwMjYtMTIiLCJ0eXAiOiJKV1QifQ...",
  "refreshToken": "8Kd3mQ9v2Xr...",
  "tokenType": "Bearer",
  "expiresIn": 900
}
```

### `POST /auth/register`

```json
{
  "email": "agent@example.com",
  "password": "correct horse battery staple",
  "displayName": "Nguyen A"
}
```

- Email is normalized to lowercase and must be unique among verified accounts (`409 EMAIL_ALREADY_REGISTERED`).
- Password: 12–128 characters; rejected if it equals the email or display name.
- Creates or replaces a `pending_registrations` row (email, password hash, display name, token hash, 24-hour expiry) and an `email_jobs` row; no `users` row is created yet. Retrying registration for an email that is still pending replaces the pending credentials and token instead of returning `409`.
- Queues a verification email (24-hour token) for the public Lambda, which sends it through Gmail SMTP. When `EMAIL_SENDER_FUNCTION_NAME` is not configured, non-production environments log the token instead.
- Does not create a session or account. The account exists only after `POST /auth/verify-email` succeeds.
- Returns `202` with `{ "message": "Check your email to verify your account." }`.

### `POST /auth/login`

```json
{ "email": "agent@example.com", "password": "correct horse battery staple" }
```

- Returns `200` with the auth response.
- Unknown email and wrong password both return `401 INVALID_CREDENTIALS` after the same scrypt work.
- A new refresh-token family (`sid`) is created per login.
- `403 ACCOUNT_DISABLED` when `users.status = 'disabled'`.
- `403 EMAIL_NOT_VERIFIED` for an existing unverified account (for example after an email change); pending registrations have no `users` row and return `401 INVALID_CREDENTIALS`.
- `429 ACCOUNT_LOCKED` while `locked_until` is in the future.

### `POST /auth/refresh`

```json
{ "refreshToken": "8Kd3mQ9v2Xr..." }
```

- Returns `200` with a new access token and a new refresh token; the presented token is revoked in the same transaction.
- If the presented token is already revoked, revoke every token in its family and return `401 TOKEN_REVOKED`.
- `401 TOKEN_EXPIRED` when past `expires_at`; `401 TOKEN_INVALID` when the hash is unknown.
- `403 ACCOUNT_DISABLED` or `403 EMAIL_NOT_VERIFIED` when the account is disabled or unverified.

### `POST /auth/logout`

Requires a valid access token. Body:

```json
{ "refreshToken": "8Kd3mQ9v2Xr..." }
```

Revokes that refresh token (and marks the session ended). Returns `204` even if the token was already revoked, so retries are safe.

### `POST /auth/forgot-password`

```json
{ "email": "agent@example.com" }
```

Always returns `202` with a generic message, whether or not the email exists, to prevent account enumeration:

```json
{ "message": "If the account exists, a reset link has been sent." }
```

Generates a single-use token (1-hour expiry, SHA-256 hashed at rest), stores an `email_jobs` row, and emails it as `{SITE_URL}/reset-password?token=...` through the public Lambda (Gmail SMTP). When `EMAIL_SENDER_FUNCTION_NAME` is not configured, non-production environments log the token instead. Rate limit: 3 requests per email per hour.

### `POST /auth/reset-password`

```json
{ "token": "r3set...", "newPassword": "a different long password" }
```

- `400 INVALID_RESET_TOKEN` for unknown, used, or expired tokens.
- On success: replaces `password_hash`, marks the token used, increments `users.token_version`, and revokes all refresh tokens. Returns `204`.

### `POST /auth/verify-email`

```json
{ "token": "v3rify..." }
```

Creates the `users` row with `email_verified_at = now()` from the matching `pending_registrations` row, deletes the pending row, copies the consumed token into `one_time_tokens` for idempotent re-verification, and links the pending email jobs to the new user. Returns `204`. Existing unverified accounts (such as after an email change) verify against a `one_time_tokens` row instead. Re-verifying an already-used token returns `204` (idempotent). The verification email links to `{SITE_URL}/verify-email?token=...`.

### `POST /auth/resend-verification`

```json
{ "email": "agent@example.com" }
```

Always returns `202` with a generic message, whether or not the email exists, to prevent account enumeration:

```json
{ "message": "If the account exists, a verification email has been sent." }
```

If the account exists and is unverified, or a pending registration exists for the email, creates a fresh verification token and an `email_jobs` row and sends `{SITE_URL}/verify-email?token=...`. Pending registrations replace their previous token; rate limit is 3 verification emails per pending registration or existing unverified account per hour, and exceeding it returns the same `202` without creating a token.

## `GET /listings`

Query parameters:

| Name | Type | Notes |
| --- | --- | --- |
| `q` | string | Full-text over title, description, address, city; max 200 chars |
| `lat`, `lng` | number | Center point; requires `radiusKm` |
| `radiusKm` | number | 0.5–100; requires `lat`/`lng` |
| `bbox` | string | `minLng,minLat,maxLng,maxLat`; mutually exclusive with `radiusKm` |
| `minPrice`, `maxPrice` | number | Inclusive |
| `currency` | string | Filter by currency; required if price filters are used |
| `bedrooms` | integer | Minimum bedrooms |
| `bathrooms` | number | Minimum bathrooms |
| `minArea`, `maxArea` | number | Square meters, inclusive |
| `propertyType` | string[] | Repeated or comma-separated: `apartment`, `house`, `land`, `office` |
| `sort` | enum | `relevance` (default), `newest`, `price_asc`, `price_desc`, `distance` (requires `lat`/`lng`) |
| `cursor` | string | Opaque, from `nextCursor` |
| `limit` | integer | 1–100, default 20 |

Response:

```json
{
  "data": [
    {
      "id": "0192f3a4-5b6c-7d8e-9f01-23456789abcd",
      "title": "2-bedroom apartment near the river",
      "propertyType": "apartment",
      "status": "published",
      "priceAmount": 250000,
      "currency": "USD",
      "bedrooms": 2,
      "bathrooms": 1.5,
      "areaSqm": 78,
      "address": { "city": "District 2", "state": "Ho Chi Minh City", "country": "VN" },
      "location": { "lat": 10.7876, "lng": 106.7342 },
      "coverImageUrl": "https://media.example.com/...",
      "labels": ["Apartment", "Balcony", "Wood Flooring"],
      "publishedAt": "2026-12-01T08:00:00Z"
    }
  ],
  "nextCursor": "eyJ2IjoxLCJjIjoxNzY1MDAwMDAwLCJpIjoiMDE5MiJ9",
  "total": null
}
```

- `total` is `null` for cursor pages (computing it is expensive at scale); it is returned only when no cursor is present and the result set is under 1,000.
- `labels` are the top 5 labels of the cover image, deduplicated and lowercased for matching.
- Distance sort adds `distanceMeters` to each item.

Example:

```
GET /v1/listings?lat=10.78&lng=106.70&radiusKm=5&minPrice=100000&maxPrice=400000&currency=USD&bedrooms=2&sort=price_asc&limit=20
```

## `GET /listings/{id}`

Returns the full listing including `images` (ordered by `position`), each with `id`, `url`, `status` (`pending`/`ready`/`rejected`), `width`, `height`, and `labels` (`[{ name, confidence }]`). Drafts are visible only to their owner and admins; otherwise 404. Public callers receive only ready images; owner/Admin details can include other image statuses with null URLs.

## `POST /listings`

```json
{
  "title": "2-bedroom apartment near the river",
  "description": "Bright corner unit with balcony.",
  "propertyType": "apartment",
  "priceAmount": 250000,
  "currency": "USD",
  "bedrooms": 2,
  "bathrooms": 1.5,
  "areaSqm": 78,
  "address": {
    "line1": "12 Nguyen Van Huong",
    "city": "District 2",
    "state": "Ho Chi Minh City",
    "postalCode": "700000",
    "country": "VN"
  },
  "lat": 10.7876,
  "lng": 106.7342
}
```

- Required: `title`, `propertyType`, `priceAmount`, `currency`, `address.city`, `address.country`, `lat`, `lng`.
- Created with `status: "draft"`. `priceAmount` must be > 0. `areaSqm` > 0 when provided.
- Returns `201` with the created listing.

## `PATCH /listings/{id}`

Partial update; only fields present are changed. `status` cannot be set directly (use publish/archive). Returns `200` with the updated listing. Editing a published listing bumps `updatedAt` but does not change `publishedAt`.

## Image upload flow

There are two upload paths. Both enforce the same limits: 30 images per listing, 5 MiB per image, `image/jpeg|png`; exceeding them returns `403 IMAGE_LIMIT_REACHED` or `400 VALIDATION_FAILED`.

### Direct upload

`POST /listings/{id}/images/upload` (routed to the public image Lambda) accepts the raw image bytes as the request body with `Content-Type: image/jpeg` or `image/png` and the bearer token. Typically the client `POST`s the file directly to the API; no presigned URL round-trip is needed.

- The public image Lambda validates the content type and that the body is 1 byte to the configured maximum (5 MiB by default), forwards `x-upload-content-type` and `x-upload-size-bytes` to the private backend with no body, and the backend validates the same metadata via `validateImageUpload`.
- The backend verifies ownership and the image limit, inserts a `pending` `listing_images` row, and stores the bytes to `listings/{listingId}/{imageId}.{ext}` (the public image Lambda performs the S3 `PutObject`).
- Returns `201` with `{ "imageId": "0192f3a4-5b6c-7d8e-9f01-23456789abce", "status": "pending" }`. The image starts `pending`; process it via the S3 event or `POST .../images/{imageId}/complete`.

Errors: `400 VALIDATION_FAILED` for unsupported type/oversized payload, `401`, `403 NOT_OWNER`, `403 IMAGE_LIMIT_REACHED`, `404 LISTING_NOT_FOUND`, and `413 PAYLOAD_TOO_LARGE` when the raw body exceeds the limit.

### Presigned upload

1. `POST /listings/{id}/images` (routed to the public image Lambda)

```json
{ "contentType": "image/jpeg", "sizeBytes": 3482112 }
```

The public image Lambda invokes the private backend to authenticate the caller, verify ownership and the 30-image limit, insert a `pending` `listing_images` row, and compute the S3 key. The public image Lambda then uses its S3 access to return a presigned upload URL:

```json
{
  "imageId": "0192f3a4-5b6c-7d8e-9f01-23456789abce",
  "uploadUrl": "https://media-bucket.s3.us-east-1.amazonaws.com/listings/...?X-Amz-Signature=...",
  "method": "PUT",
  "headers": { "Content-Type": "image/jpeg" },
  "expiresAt": "2026-12-10T09:35:00Z"
}
```

2. Browser `PUT`s the file to `uploadUrl` with the returned headers. No auth header (the signature is the auth).
3. The S3 `ObjectCreated` event triggers the public image Lambda. It asks the private backend for pending work, reads the object, calls Rekognition, and invokes the private backend to persist labels and status. The image moves from `pending` to `ready` or `rejected`.
4. If the S3 event has not arrived within 60 seconds, the client calls `POST .../images/{imageId}/complete`, also routed to the public image Lambda. It invokes the private backend for ownership and state checks, checks S3 `HeadObject`, runs Rekognition, and has the backend persist the result synchronously.

## `GET /locations/suggest`

Public endpoint, also available at `/v1/locations/suggest`. Example: `?q=dist&limit=10`.

| Query | Rules |
| --- | --- |
| `q` | Required string, trimmed, 1-200 characters. |
| `limit` | Optional integer from 1 to 20; defaults to 10. |

Search matches literal text within city, state, or country code, ignoring case. Prefix matches come first, followed by population descending (nulls last). Ties are ordered by city, state, country, and row ID. Accents are not normalized; `%` and `_` are literal characters.

Returns `200` with `{ data: [{ city, state, country, lat, lng }] }`. Coordinates are numeric WGS84 latitude and longitude; `state` can be null. No matches, including an empty lookup table, returns `{ "data": [] }`. Invalid, unknown, or repeated query parameters return `400 VALIDATION_FAILED` using the standard error envelope.

The implementation reads the existing `locations` table. A curated dataset and import script are still pending; the endpoint does not call an external geocoding service.

## `GET /me`

```json
{
  "id": "0192f3a4-...",
  "email": "agent@example.com",
  "displayName": "Nguyen A",
  "role": "agent",
  "emailVerified": true,
  "createdAt": "2026-11-20T10:00:00Z"
}
```

### Account profile updates

`PATCH /me` (bearer, verified account) accepts `displayName` and/or `email` with no unknown fields. Changing `email` clears `email_verified_at`, increments `token_version`, revokes all refresh tokens, and queues a verification email to the new address; the user must verify the new address and log in again. `PATCH /me/password` accepts `currentPassword` and `newPassword`, verifies the current password, bumps `token_version`, and revokes all refresh tokens. Both return the updated profile or `204` respectively.

## API Gateway integration

Every route uses a Lambda proxy integration (`AWS_PROXY`, payload format `2.0`). API Gateway performs no request validation, mapping templates, or response models; the handler validates input and serializes output. The integration blocks are therefore shared, and only the method request, route target, and success status differ per route.

### Method request

`owner` means a valid bearer token whose `sub` owns the listing; `agent` means a valid bearer token with role `agent` or `admin`. Missing or invalid tokens are rejected by the authorizer (`401`); role and ownership checks happen in the handler (`403`).

| Method | Path | Auth | Path parameters | Query parameters | Body |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/health` | none | — | — | — |
| `POST` | `/auth/register` | none | — | — | `{ email, password, displayName }` |
| `POST` | `/auth/login` | none | — | — | `{ email, password }` |
| `POST` | `/auth/refresh` | none | — | — | `{ refreshToken }` |
| `POST` | `/auth/logout` | bearer | — | — | `{ refreshToken }` |
| `POST` | `/auth/forgot-password` | none | — | — | `{ email }` |
| `POST` | `/auth/reset-password` | none | — | — | `{ token, newPassword }` |
| `POST` | `/auth/verify-email` | none | — | — | `{ token }` |
| `POST` | `/auth/resend-verification` | none | — | — | `{ email }` |
| `GET` | `/listings` | none | — | filters, `sort`, `cursor`, `limit` | — |
| `GET` | `/listings/{id}` | none | `id` | — | — |
| `GET` | `/locations/suggest` | none | — | `q`, `limit` | — |
| `POST` | `/listings` | agent | — | — | listing fields |
| `PATCH` | `/listings/{id}` | owner | `id` | — | partial listing fields |
| `DELETE` | `/listings/{id}` | owner | `id` | — | — |
| `POST` | `/listings/{id}/publish` | owner | `id` | — | — |
| `POST` | `/listings/{id}/archive` | owner | `id` | — | — |
| `POST` | `/listings/{id}/images` | owner | `id` | — | `{ contentType, sizeBytes }` |
| `POST` | `/listings/{id}/images/upload` | owner | `id` | — | raw image bytes (`Content-Type: image/jpeg` or `image/png`) |
| `POST` | `/listings/{id}/images/{imageId}/complete` | owner | `id`, `imageId` | — | — |
| `DELETE` | `/listings/{id}/images/{imageId}` | owner | `id`, `imageId` | — | — |
| `PATCH` | `/listings/{id}/images/order` | owner | `id` | — | `{ imageIds }` |
| `GET` | `/me` | bearer | — | — | — |
| `GET` | `/me/listings` | agent | — | `cursor`, `limit` | — |

Protected routes add a `REQUEST` Lambda authorizer with `identitySource: ["$request.header.Authorization"]`. It receives the same path, query, and headers as the integration request, and returns `{ "isAuthorized": true, "context": { "userId", "role", "sid", "ver" } }` or `{ "isAuthorized": false }`. A denial returns `401` and the handler is not invoked. The routes listed under [Compute routing](#compute-routing) use the public image Lambda integration; all other routes use the private backend Lambda. For its protected routes, the public image Lambda invokes the private backend to check the active account, ownership, or Admin access and to read or write the database.

### Integration request

The handler receives the payload-format-2.0 event for every route:

```json
{
  "version": "2.0",
  "routeKey": "PATCH /listings/{id}",
  "rawPath": "/v1/listings/0192f3a4-5b6c-7d8e-9f01-23456789abcd",
  "rawQueryString": "",
  "headers": {
    "authorization": "Bearer eyJhbGciOiJIUzI1NiIs...",
    "content-type": "application/json"
  },
  "pathParameters": { "id": "0192f3a4-5b6c-7d8e-9f01-23456789abcd" },
  "requestContext": {
    "http": { "method": "PATCH", "path": "/v1/listings/0192f3a4-5b6c-7d8e-9f01-23456789abcd" },
    "authorizer": {
      "lambda": { "userId": "0192f3a4-...", "role": "agent", "sid": "0192f3a4-...", "ver": 3 }
    },
    "requestId": "b1e6c0f2-7a4f-4d1e-9f0a-2c3d4e5f6a7b"
  },
  "body": "{\"title\":\"Updated title\"}",
  "isBase64Encoded": false
}
```

- `pathParameters` carries `id` and, where applicable, `imageId`.
- `queryStringParameters` carries list filters; repeated `propertyType` values arrive comma-joined.
- `body` is a raw JSON string. `requestContext.authorizer.lambda` is absent on public routes.

### Integration response

The handler returns a proxy response; there are no mapping templates:

```json
{
  "statusCode": 200,
  "headers": {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "https://<site-origin>"
  },
  "body": "{\"id\":\"0192f3a4-5b6c-7d8e-9f01-23456789abcd\"}",
  "isBase64Encoded": false
}
```

`body` is always a JSON string. `202` and `204` responses omit it. Errors use the [error envelope](#error-response). Preflight `OPTIONS` is handled by the HTTP API CORS configuration and never invokes the handler.

### Method response

| Method | Path | Success | Errors |
| --- | --- | --- | --- |
| `GET` | `/health` | `200` | — |
| `POST` | `/auth/register` | `202` | `400`, `409` |
| `POST` | `/auth/login` | `200` | `400`, `401`, `403` |
| `POST` | `/auth/refresh` | `200` | `400`, `401`, `403` |
| `POST` | `/auth/logout` | `204` | `401` |
| `POST` | `/auth/forgot-password` | `202` | `400` |
| `POST` | `/auth/reset-password` | `204` | `400` |
| `POST` | `/auth/verify-email` | `204` | `400` |
| `POST` | `/auth/resend-verification` | `202` | `400` |
| `GET` | `/listings` | `200` | `400` |
| `GET` | `/listings/{id}` | `200` | `404` |
| `GET` | `/locations/suggest` | `200` | `400` |
| `POST` | `/listings` | `201` | `400`, `401`, `403` |
| `PATCH` | `/listings/{id}` | `200` | `400`, `401`, `403`, `404`, `409` |
| `DELETE` | `/listings/{id}` | `204` | `401`, `403`, `404` |
| `POST` | `/listings/{id}/publish` | `200` | `401`, `403`, `404`, `409` |
| `POST` | `/listings/{id}/archive` | `200` | `401`, `403`, `404`, `409` |
| `POST` | `/listings/{id}/images` | `201` | `400`, `401`, `403`, `404` |
| `POST` | `/listings/{id}/images/upload` | `201` | `400`, `401`, `403`, `404`, `413` |
| `POST` | `/listings/{id}/images/{imageId}/complete` | `200` | `401`, `403`, `404` |
| `DELETE` | `/listings/{id}/images/{imageId}` | `204` | `401`, `403`, `404` |
| `PATCH` | `/listings/{id}/images/order` | `200` | `400`, `401`, `403`, `404` |
| `GET` | `/me` | `200` | `401`, `403` |
| `GET` | `/me/listings` | `200` | `401`, `403` |

All routes can also return `429 RATE_LIMITED` and `500 INTERNAL_ERROR`. The handler's `statusCode` and headers pass through unchanged; no method response models are configured.

## Request body models

JSON Schema draft-04 (the format used by API Gateway REST API models), one self-contained schema per model. All models reject unknown fields, matching the strict-validation rule. HTTP APIs do not attach models at the gateway, so the handler validates against these schemas; attach them to method requests only if the API is REST.

| Endpoint | Model |
| --- | --- |
| `POST /auth/register` | `RegisterRequest` |
| `POST /auth/login` | `LoginRequest` |
| `POST /auth/refresh` | `RefreshRequest` |
| `POST /auth/logout` | `LogoutRequest` |
| `POST /auth/forgot-password` | `ForgotPasswordRequest` |
| `POST /auth/reset-password` | `ResetPasswordRequest` |
| `POST /auth/verify-email` | `VerifyEmailRequest` |
| `POST /auth/resend-verification` | `ResendVerificationRequest` |
| `POST /listings` | `CreateListingRequest` |
| `PATCH /listings/{id}` | `UpdateListingRequest` |
| `POST /listings/{id}/images` | `CreateImageUploadRequest` |
| `PATCH /listings/{id}/images/order` | `ReorderImagesRequest` |

`POST /listings/{id}/images/upload` has no JSON model; its request body is the raw image bytes.

### RegisterRequest

```json
{
  "$schema": "http://json-schema.org/draft-04/schema#",
  "title": "RegisterRequest",
  "type": "object",
  "additionalProperties": false,
  "required": ["email", "password", "displayName"],
  "properties": {
    "email": { "type": "string", "format": "email", "maxLength": 254 },
    "password": { "type": "string", "minLength": 12, "maxLength": 128 },
    "displayName": { "type": "string", "minLength": 1 }
  }
}
```

### LoginRequest

```json
{
  "$schema": "http://json-schema.org/draft-04/schema#",
  "title": "LoginRequest",
  "type": "object",
  "additionalProperties": false,
  "required": ["email", "password"],
  "properties": {
    "email": { "type": "string", "format": "email", "maxLength": 254 },
    "password": { "type": "string", "minLength": 1 }
  }
}
```

### RefreshRequest

```json
{
  "$schema": "http://json-schema.org/draft-04/schema#",
  "title": "RefreshRequest",
  "type": "object",
  "additionalProperties": false,
  "required": ["refreshToken"],
  "properties": {
    "refreshToken": { "type": "string", "minLength": 1 }
  }
}
```

### LogoutRequest

```json
{
  "$schema": "http://json-schema.org/draft-04/schema#",
  "title": "LogoutRequest",
  "type": "object",
  "additionalProperties": false,
  "required": ["refreshToken"],
  "properties": {
    "refreshToken": { "type": "string", "minLength": 1 }
  }
}
```

### ForgotPasswordRequest

```json
{
  "$schema": "http://json-schema.org/draft-04/schema#",
  "title": "ForgotPasswordRequest",
  "type": "object",
  "additionalProperties": false,
  "required": ["email"],
  "properties": {
    "email": { "type": "string", "format": "email", "maxLength": 254 }
  }
}
```

### ResetPasswordRequest

```json
{
  "$schema": "http://json-schema.org/draft-04/schema#",
  "title": "ResetPasswordRequest",
  "type": "object",
  "additionalProperties": false,
  "required": ["token", "newPassword"],
  "properties": {
    "token": { "type": "string", "minLength": 1 },
    "newPassword": { "type": "string", "minLength": 12, "maxLength": 128 }
  }
}
```

### VerifyEmailRequest

```json
{
  "$schema": "http://json-schema.org/draft-04/schema#",
  "title": "VerifyEmailRequest",
  "type": "object",
  "additionalProperties": false,
  "required": ["token"],
  "properties": {
    "token": { "type": "string", "minLength": 1 }
  }
}
```

### ResendVerificationRequest

```json
{
  "$schema": "http://json-schema.org/draft-04/schema#",
  "title": "ResendVerificationRequest",
  "type": "object",
  "additionalProperties": false,
  "required": ["email"],
  "properties": {
    "email": { "type": "string", "format": "email", "maxLength": 254 }
  }
}
```

### CreateListingRequest

```json
{
  "$schema": "http://json-schema.org/draft-04/schema#",
  "title": "CreateListingRequest",
  "type": "object",
  "additionalProperties": false,
  "required": ["title", "propertyType", "priceAmount", "currency", "address", "lat", "lng"],
  "properties": {
    "title": { "type": "string", "minLength": 1 },
    "description": { "type": "string" },
    "propertyType": { "type": "string", "enum": ["apartment", "house", "land", "office"] },
    "priceAmount": { "type": "number", "minimum": 0, "exclusiveMinimum": true, "maximum": 999999999999.99, "multipleOf": 0.01 },
    "currency": { "type": "string", "pattern": "^[A-Z]{3}$" },
    "bedrooms": { "type": "integer", "minimum": 0 },
    "bathrooms": { "type": "number", "minimum": 0 },
    "areaSqm": { "type": "number", "minimum": 0, "exclusiveMinimum": true },
    "address": {
      "type": "object",
      "additionalProperties": false,
      "required": ["city", "country"],
      "properties": {
        "line1": { "type": "string", "minLength": 1 },
        "city": { "type": "string", "minLength": 1 },
        "state": { "type": "string", "minLength": 1 },
        "postalCode": { "type": "string", "minLength": 1 },
        "country": { "type": "string", "pattern": "^[A-Z]{2}$" }
      }
    },
    "lat": { "type": "number", "minimum": -90, "maximum": 90 },
    "lng": { "type": "number", "minimum": -180, "maximum": 180 }
  }
}
```

### UpdateListingRequest

```json
{
  "$schema": "http://json-schema.org/draft-04/schema#",
  "title": "UpdateListingRequest",
  "type": "object",
  "additionalProperties": false,
  "minProperties": 1,
  "properties": {
    "title": { "type": "string", "minLength": 1 },
    "description": { "type": "string" },
    "propertyType": { "type": "string", "enum": ["apartment", "house", "land", "office"] },
    "priceAmount": { "type": "number", "minimum": 0, "exclusiveMinimum": true, "maximum": 999999999999.99, "multipleOf": 0.01 },
    "currency": { "type": "string", "pattern": "^[A-Z]{3}$" },
    "bedrooms": { "type": "integer", "minimum": 0 },
    "bathrooms": { "type": "number", "minimum": 0 },
    "areaSqm": { "type": "number", "minimum": 0, "exclusiveMinimum": true },
    "address": {
      "type": "object",
      "additionalProperties": false,
      "required": ["city", "country"],
      "properties": {
        "line1": { "type": "string", "minLength": 1 },
        "city": { "type": "string", "minLength": 1 },
        "state": { "type": "string", "minLength": 1 },
        "postalCode": { "type": "string", "minLength": 1 },
        "country": { "type": "string", "pattern": "^[A-Z]{2}$" }
      }
    },
    "lat": { "type": "number", "minimum": -90, "maximum": 90 },
    "lng": { "type": "number", "minimum": -180, "maximum": 180 }
  }
}
```

### CreateImageUploadRequest

```json
{
  "$schema": "http://json-schema.org/draft-04/schema#",
  "title": "CreateImageUploadRequest",
  "type": "object",
  "additionalProperties": false,
  "required": ["contentType", "sizeBytes"],
  "properties": {
    "contentType": { "type": "string", "enum": ["image/jpeg", "image/png"] },
    "sizeBytes": { "type": "integer", "minimum": 1, "maximum": 5242880 }
  }
}
```

### ReorderImagesRequest

```json
{
  "$schema": "http://json-schema.org/draft-04/schema#",
  "title": "ReorderImagesRequest",
  "type": "object",
  "additionalProperties": false,
  "required": ["imageIds"],
  "properties": {
    "imageIds": {
      "type": "array",
      "minItems": 1,
      "maxItems": 30,
      "uniqueItems": true,
      "items": {
        "type": "string",
        "pattern": "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-7[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$"
      }
    }
  }
}
```

Rules the handler enforces that JSON Schema cannot express:

- `POST /auth/register` rejects a password equal to `email` or `displayName`.
- `PATCH /listings/{id}` rejects `status`; publish and archive are separate routes.
- `PATCH /listings/{id}/images/order` must reference only that listing's images.
- A listing may have at most 30 images; `sizeBytes` is capped at 5 MiB (`5242880`).
- Ownership and role checks run after schema validation.

## CORS

Allowed origin: the site origin from CDK context. Allowed methods: `GET, POST, PATCH, DELETE, OPTIONS`. Allowed headers: `Authorization, Content-Type`. No credentials (bearer tokens, not cookies).

## Versioning

The path carries the major version (`/v1`). Additive changes (new optional fields, new endpoints) do not bump it. Breaking changes ship as `/v2` with both versions running during a migration window . 
