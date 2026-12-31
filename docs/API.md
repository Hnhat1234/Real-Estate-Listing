# API Design

REST API served by API Gateway (HTTP API) in front of the backend and public worker Lambdas. All routes are under `/v1`.

Base URL: `https://{api-id}.execute-api.{region}.amazonaws.com/v1`

## Conventions

- JSON request/response bodies; `Content-Type: application/json`.
- Field names are `camelCase`.
- Timestamps are ISO-8601 UTC strings (`2026-12-10T09:30:00Z`).
- IDs are UUIDv7 strings.
- Money: `priceAmount` is a positive JSON number with up to 2 decimals and a maximum of `999999999999.99`, matching PostgreSQL `numeric(14,2)`. Invalid prices return `400 VALIDATION_FAILED` on create and update. `currency` is an ISO-4217 code. Sorting and filtering are on `priceAmount`.
- Unknown request fields are rejected (strict validation).
- List endpoints use opaque cursor pagination, never offset. Timestamp cursors retain PostgreSQL microseconds so records within the same millisecond are not skipped. Clients must pass cursors back unchanged.
- Protected routes require `Authorization: Bearer <access-token>`. The backend verifies the token signature, `iss`, `aud`, and `exp`, and checks that the account is active and the token version matches.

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

- `sub` is `users.id`; `sid` identifies the session/family; `ver` is `users.token_version`.
- Refresh tokens rotate on every use. Reusing an already-rotated token revokes the whole family and returns `401 TOKEN_REVOKED`.
- `POST /auth/logout` revokes the presented refresh token. `POST /auth/reset-password` bumps `token_version` and revokes all sessions for the user.
- Accounts must verify their email before logging in, refreshing a session, or calling protected routes. Unverified login/refresh and protected requests return `403 EMAIL_NOT_VERIFIED`. Changing the email through `PATCH /me` clears `email_verified_at`, bumps `token_version`, revokes refresh tokens, and the client requests a new verification email through `POST /emails/send`.
- Passwords are hashed with scrypt; a login failure does not reveal whether the email exists.
- Five failed logins within 15 minutes lock the account for 15 minutes (`429 ACCOUNT_LOCKED`).

## Endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | none | Liveness probe |
| `POST` | `/auth/register` | none | Create a pending registration |
| `POST` | `/auth/login` | none | Exchange email + password for tokens |
| `POST` | `/auth/refresh` | none | Rotate a refresh token and issue a new access token |
| `POST` | `/auth/logout` | bearer | Revoke the current refresh token |
| `POST` | `/auth/reset-password` | none | Set a new password with a reset token |
| `POST` | `/auth/verify-email` | none | Confirm an email address with a token |
| `POST` | `/emails/send` | none | Trigger a verification or password-reset email |
| `GET` | `/listings` | none | Search published listings |
| `GET` | `/listings/{id}` | none | Listing detail with images + labels |
| `GET` | `/locations/suggest` | none | Location autocomplete |
| `POST` | `/listings` | agent | Create a draft listing |
| `PATCH` | `/listings/{id}` | owner | Update a listing |
| `DELETE` | `/listings/{id}` | owner | Soft-delete a listing |
| `POST` | `/listings/{id}/publish` | owner | Transition `draft` → `published` |
| `POST` | `/listings/{id}/archive` | owner | Transition `published` → `archived` |
| `POST` | `/listings/{id}/images` | owner | Get a presigned upload URL |
| `POST` | `/listings/{id}/images/upload` | owner | Upload image bytes directly (30-image / 5 MiB / JPEG-PNG rules) |
| `POST` | `/listings/{id}/images/{imageId}/complete` | owner | Mark upload finished (fallback if the S3 event lags) |
| `DELETE` | `/listings/{id}/images/{imageId}` | owner | Remove an image |
| `PATCH` | `/listings/{id}/images/order` | owner | Reorder images |
| `GET` | `/me` | bearer | Current user profile |
| `GET` | `/me/listings` | agent | Listings owned by the caller |

Admin endpoints are documented below. `owner` means a valid bearer token whose `sub` owns the listing; `agent` means a valid bearer token with role `agent` or `admin`; `bearer` means any active verified account.

## Admin account management

Available at `/admin/users` and `/v1/admin/users`; requires an active `admin` account.

| Method | Path | Purpose | Success |
| --- | --- | --- | --- |
| `GET` | `/admin/users` | Search and paginate accounts | `200` |
| `GET` | `/admin/users/{id}` | Read one account | `200` |
| `PATCH` | `/admin/users/{id}/role` | Change role with an administrative reason | `200` |
| `PATCH` | `/admin/users/{id}/status` | Disable or reactivate an account with a reason | `200` |

Account responses contain `id`, `email`, `displayName`, `role`, `status`, `emailVerified`, `createdAt`, and `updatedAt`. Password hashes, token versions, and session tokens are excluded.

`GET /admin/users` accepts optional `q` (case-insensitive literal substring of email/display name, at most 200 characters), `role` (`user`, `agent`, `admin`), `status` (`active`, `disabled`), `limit` (1-100, default 20), and `cursor`. Parameters must occur once and unknown parameters are rejected. Results are ordered by UUID descending and returned as `{ data: [account], nextCursor }`. Preserve the filters when following `nextCursor`. An empty or final page has `nextCursor: null`.

Role changes accept `{ "role": "agent", "reason": "Approved to post listings" }`. Status changes accept `{ "status": "disabled", "reason": "Account under review" }` or status `active`. A trimmed reason of 1-1000 characters is required. Unknown fields and invalid values return `400 VALIDATION_FAILED`. Malformed user IDs return `400`; missing users return `404 USER_NOT_FOUND`.

A changed value signs the target out: it increments `token_version` and revokes every refresh token, including after reactivation. Retrying a change to the current value returns the profile without further revocation. Demoting or disabling the last active Admin returns `409 LAST_ACTIVE_ADMIN`; self-demotion and self-disabling are allowed when another active Admin exists. Every route returns `401` for an invalid session, `403` for an authenticated caller without Admin access, and `403 ACCOUNT_DISABLED` for a disabled account.

Account role changes preserve listing ownership rules. Creating a new listing and calling `/me/listings` require Agent/Admin access. Existing owner mutation routes check ownership, so a demoted owner can still modify their existing listings while their account is active.

## Admin listing management

Available at `/admin/listings` and `/v1/admin/listings`; requires an active Admin.

| Method | Path | Purpose | Success |
| --- | --- | --- | --- |
| `GET` | `/admin/listings` | Search listings across all owners and live states | `200` |
| `POST` | `/admin/listings/{id}/archive` | Take a published listing out of public view | `200` |
| `POST` | `/admin/listings/{id}/unarchive` | Return an archived listing to draft | `200` |

The list accepts optional `q` (literal case-insensitive substring of title, description, address line, or city, up to 200 characters), `ownerId` (UUID), `status` (`draft`, `published`, `archived`), `limit` (1–100, default 20), and `cursor`. Unknown, repeated, or invalid query parameters return `400 VALIDATION_FAILED`. Results exclude soft-deleted listings and are ordered by UUID descending. Responses are `{ data: [listing], nextCursor }`. Keep the same filters when following the cursor.

Administrative listing summaries contain `id`, `ownerId`, `title`, `description`, `propertyType`, `status`, `priceAmount`, `currency`, `areaSqm`, `city`, `country`, `createdAt`, `updatedAt`, and `publishedAt`. For full details, `GET /listings/{id}` allows an Admin to view a live listing in any state.

Both mutations accept `{ "reason": "Listing requires review" }`, with a trimmed reason of 1–1000 characters and no extra fields. Archive requires `published` and transitions to `archived`. Unarchive requires `archived` and transitions to `draft`, allowing the owner to review the property and use the regular publish API. Both return the updated administrative listing summary. Ownership, images, and the original publication timestamp are preserved.

Malformed IDs or input return `400`; missing or soft-deleted listings return `404 LISTING_NOT_FOUND`. An invalid transition, including repeating a completed transition, returns `409 INVALID_STATE_TRANSITION`. Invalid sessions return `401`; authenticated callers without Admin access return `403`.

Concurrent identical archive requests produce one successful transition and one `409`. Returning a listing to draft keeps it outside public search until its owner publishes it again.

## Admin image moderation

Available at `/admin/images` and `/v1/admin/images`; requires an active Admin.

| Method | Path | Purpose | Success |
| --- | --- | --- | --- |
| `GET` | `/admin/images` | List images by optional status/listing with cursor pagination | `200` |
| `GET` | `/admin/images/{imageId}` | View labels, moderation fields and a short-lived source URL | `200` |
| `POST` | `/admin/images/{imageId}/reprocess` | Request another Rekognition analysis | `202` |
| `PATCH` | `/admin/images/{imageId}/moderation` | Manually approve or reject an image | `200` |

List query fields are `status` (`pending`, `ready`, `rejected`), `listingId` (UUID), `limit` (1-100, default 20), and `cursor`. Unknown/repeated fields are rejected. Soft-deleted listings are excluded. The response is `{ data: [image], nextCursor }`, ordered by UUID descending. List items contain image/listing IDs, status, type/size/dimensions, generation, and moderation timestamps, actor, and reason. Detail additionally loads labels and returns `sourceAvailable` plus `url` (private signed GET, 300 seconds, or null when missing).

Manual moderation accepts `{ "decision": "approve", "reason": "Reviewed by administrator" }` with decision `approve` or `reject`. Reprocess accepts `{ "reason": "Analyze again" }`. Reasons are trimmed, required, and limited to 1000 characters. Both return `{ imageId, status, processingVersion }`. Approve sets `ready`, reject sets `rejected`, and reprocess sets `pending` and clears the previous manual decision and labels.

Approval and reprocessing require a source object on S3 and supported JPEG/PNG metadata within the 5 MiB limit. Missing sources return `409 IMAGE_SOURCE_MISSING`; unsupported sources return `409 INVALID_IMAGE_SOURCE`. Manual rejection remains available for a missing source. Invalid IDs/payloads return `400`, inaccessible or missing image records return `404 IMAGE_NOT_FOUND`, invalid sessions return `401`, and non-Admin callers return `403`.

Reprocessing is asynchronous: `202` confirms the request was accepted and completion is observed through image detail. A delivery or configuration failure returns `503 IMAGE_PROCESSOR_UNAVAILABLE`; retrying the endpoint reuses the same generation. Concurrent or delayed workers cannot overwrite a manual decision. Public listing details contain only ready images; owner responses can show other statuses with null URLs. Review URLs expire after 300 seconds; previously issued signed URLs remain valid until expiration.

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
| 404 | `LISTING_NOT_FOUND`, `IMAGE_NOT_FOUND`, `USER_NOT_FOUND` | Resource does not exist or is not visible |
| 409 | `INVALID_STATE_TRANSITION`, `ALREADY_PUBLISHED`, `EMAIL_ALREADY_REGISTERED`, `LAST_ACTIVE_ADMIN`, `IMAGE_SOURCE_MISSING` | Conflict with current state |
| 413 | `PAYLOAD_TOO_LARGE` | JSON request body exceeds 1 MiB or raw image upload exceeds the image limit; S3 upload failures are separate |
| 429 | `RATE_LIMITED`, `ACCOUNT_LOCKED` | Throttled or temporarily locked after failed logins |
| 500 | `INTERNAL_ERROR` | Unhandled; `requestId` correlates with logs |
| 503 | `IMAGE_PROCESSOR_UNAVAILABLE` | Image reprocess could not be queued; the request can be retried |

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
{ "email": "agent@example.com", "password": "correct horse battery staple", "displayName": "Nguyen A" }
```

- Email is normalized to lowercase and must be unique among verified accounts (`409 EMAIL_ALREADY_REGISTERED`).
- Password: 12–128 characters; rejected if it equals the email or display name.
- Creates or replaces a `pending_registrations` row (24-hour expiry); no `users` row is created yet. Retrying registration for a still-pending email replaces the pending credentials.
- The client then calls `POST /emails/send` with `purpose: "email_verification"`, which generates the verification token and sends `{SITE_URL}/verify-email?token=...`.
- Does not create a session or account. The account exists only after `POST /auth/verify-email` succeeds.
- Returns `202` with `{ "message": "Check your email to verify your account." }`.

### `POST /auth/login`

```json
{ "email": "agent@example.com", "password": "correct horse battery staple" }
```

- Returns `200` with the auth response.
- Unknown email and wrong password both return `401 INVALID_CREDENTIALS` after the same scrypt work.
- A new refresh-token family (`sid`) is created per login.
- `403 ACCOUNT_DISABLED` when `users.status = 'disabled'`; `403 EMAIL_NOT_VERIFIED` for an existing unverified account; `429 ACCOUNT_LOCKED` while locked.

### `POST /auth/refresh`

```json
{ "refreshToken": "8Kd3mQ9v2Xr..." }
```

- Returns `200` with a new access token and refresh token; the presented token is revoked in the same transaction.
- If the presented token is already revoked, revoke every token in its family and return `401 TOKEN_REVOKED`.
- `401 TOKEN_EXPIRED` when past `expires_at`; `401 TOKEN_INVALID` when the hash is unknown.
- `403 ACCOUNT_DISABLED` or `403 EMAIL_NOT_VERIFIED` when the account is disabled or unverified.

### `POST /auth/logout`

Requires a valid access token. Body: `{ "refreshToken": "8Kd3mQ9v2Xr..." }`. Revokes that refresh token and returns `204` even if it was already revoked.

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

Creates the `users` row with `email_verified_at = now()` from the matching `pending_registrations` row, deletes the pending row, copies the consumed token into `one_time_tokens`, and links pending email jobs to the new user. Existing unverified accounts verify against a `one_time_tokens` row. Re-verifying an already-used token returns `204`. Returns `204` or `400 VALIDATION_FAILED` for an invalid/expired token.

### `POST /emails/send`

```json
{ "email": "agent@example.com", "purpose": "email_verification" }
```

`purpose` is `email_verification` or `password_reset`. The public worker validates the request, prepares the single-use token (SHA-256 hashed at rest) and `email_jobs` row through the backend, sends the message through Gmail SMTP, and reports completion.

- Pending registrations and unverified accounts receive a 24-hour verification token at `{SITE_URL}/verify-email?token=...`.
- Existing accounts receive a 1-hour password-reset token at `{SITE_URL}/reset-password?token=...`.
- Disabled accounts, already-verified accounts for verification, and unknown emails are skipped.
- Rate limit is 3 non-failed emails per hour per account or pending registration.
- Always returns `202` with a generic message to prevent account enumeration:

```json
{ "message": "If the account exists, an email has been sent." }
```

## `GET /listings`

Query parameters:

| Name | Type | Notes |
| --- | --- | --- |
| `q` | string | Full-text over title, description, address, city; max 200 chars |
| `lat`, `lng` | number | Center point; requires `radiusKm` |
| `radiusKm` | number | 0.5–100; requires `lat`/`lng` |
| `bbox` | string | `minLng,minLat,maxLng,maxLat`; mutually exclusive with `radiusKm` |
| `minPrice`, `maxPrice` | number | Inclusive; require `currency` |
| `currency` | string | Filter by currency |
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
      "listingType": "for_sale",
      "status": "published",
      "priceAmount": 250000,
      "currency": "USD",
      "bedrooms": 2,
      "bathrooms": 1.5,
      "areaSqm": 78,
      "address": { "city": "District 2", "state": "Ho Chi Minh City", "country": "VN" },
      "location": { "lat": 10.7876, "lng": 106.7342 },
      "coverImageUrl": "https://media.example.com/...",
      "labels": { "Property": ["Balcony"], "Room": ["Apartment"] },
      "publishedAt": "2026-12-01T08:00:00Z"
    }
  ],
  "nextCursor": "eyJ2IjoxLCJjIjoxNzY1MDAwMDAwLCJpIjoiMDE5MiJ9",
  "total": null
}
```

- `total` is `null` for cursor pages; it is returned only when no cursor is present and the result set is under 1,000.
- Labels are grouped into `Property` and `Room` buckets from the cover image.
- Distance sort adds `distanceMeters` to each item.

Example:

```
GET /v1/listings?lat=10.78&lng=106.70&radiusKm=5&minPrice=100000&maxPrice=400000&currency=USD&bedrooms=2&sort=price_asc&limit=20
```

## `GET /listings/{id}`

Returns the full listing including `ownerId`, `description`, `listingType`, `labels` (`{ Property, Room }`), `images` (ordered by `position`), `createdAt`, `updatedAt`, and `agent` (`{ id, displayName, email }`). Each image has `id`, `url`, `status` (`pending`/`ready`/`rejected`), `width`, `height`, `labels` (`[{ name, confidence }]`), and `moderationReason`. Drafts are visible only to their owner and admins; otherwise `404 LISTING_NOT_FOUND`. Public callers receive only ready images; owner/Admin details can include other statuses with null URLs.

## `POST /listings`

```json
{
  "title": "2-bedroom apartment near the river",
  "description": "Bright corner unit with balcony.",
  "propertyType": "apartment",
  "listingType": "for_sale",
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

- Required: `title` (5–200 chars), `propertyType`, `priceAmount`, `currency`, `address.city`, `address.country`, `lat`, `lng`.
- Optional: `description` (max 5000), `listingType` (`for_rent`, `for_sale`, `transfer`; default `for_sale`), `bedrooms`, `bathrooms`, `areaSqm` (> 0), `address.line1/state/postalCode`.
- Created with `status: "draft"`. Returns `201` with the created listing.

## `PATCH /listings/{id}`

Partial update; only fields present are changed. `status` cannot be set directly (use publish/archive). An empty body or unknown fields return `400 VALIDATION_FAILED`; `lat` and `lng` must be supplied together. Returns `200` with the updated listing. Editing a published listing bumps `updatedAt` but does not change `publishedAt`.

## Listing state changes, deletion, and owned listings

- `POST /listings/{id}/publish` requires `draft` and at least one `ready` image. Missing fields/images return `409 INVALID_STATE_TRANSITION` with `details.missing`; already-published listings return `409 ALREADY_PUBLISHED`. Sets `publishedAt` on first publish and returns `200` with the updated listing.
- `POST /listings/{id}/archive` requires `published`, transitions to `archived`, and returns `200`.
- `DELETE /listings/{id}` soft-deletes the listing and returns `204`; it disappears from search.
- `GET /me/listings` returns the caller's listings including drafts/archived with `cursor` and `limit` (`{ data, nextCursor }`). Requires role `agent` or `admin`.
- Owner routes verify ownership and return `403 NOT_OWNER` for other accounts; missing or soft-deleted listings return `404 LISTING_NOT_FOUND`.

## Image upload flow

Both upload paths enforce the same limits: 30 images per listing, 5 MiB per image, `image/jpeg|png`. Exceeding them returns `403 IMAGE_LIMIT_REACHED` or `400 VALIDATION_FAILED`.

### Direct upload

`POST /listings/{id}/images/upload` accepts raw image bytes with `Content-Type: image/jpeg` or `image/png` and the bearer token. Returns `201` with `{ "imageId": "...", "status": "pending" }`. The image starts `pending`; process it via the S3 event or `POST .../images/{imageId}/complete`. Errors: `400 VALIDATION_FAILED`, `401`, `403 NOT_OWNER`, `403 IMAGE_LIMIT_REACHED`, `404 LISTING_NOT_FOUND`, `413 PAYLOAD_TOO_LARGE`.

### Presigned upload

1. `POST /listings/{id}/images` with `{ "contentType": "image/jpeg", "sizeBytes": 3482112 }` returns:

```json
{
  "imageId": "0192f3a4-5b6c-7d8e-9f01-23456789abce",
  "uploadUrl": "https://media-bucket.s3.us-east-1.amazonaws.com/listings/...?X-Amz-Signature=...",
  "method": "PUT",
  "headers": { "Content-Type": "image/jpeg" },
  "expiresAt": "2026-12-10T09:35:00Z"
}
```

2. Browser `PUT`s the file to `uploadUrl` with the returned headers (no auth header).
3. The S3 `ObjectCreated` event triggers image processing; the image moves from `pending` to `ready` or `rejected`.
4. If the S3 event has not arrived within 60 seconds, call `POST .../images/{imageId}/complete`. Returns `200` with the processed image.

### Complete, reorder, and delete

- `POST /listings/{id}/images/{imageId}/complete` checks the S3 object, runs analysis, and returns `200` with the image.
- `PATCH /listings/{id}/images/order` accepts `{ "imageIds": [uuid, ...] }` (1–30 unique UUIDs belonging to the listing) and returns `200` with `{ "imageIds": [...] }`.
- `DELETE /listings/{id}/images/{imageId}` removes the image record and S3 object, returning `204`.
- Errors: `400 VALIDATION_FAILED`, `401`, `403 NOT_OWNER`, `404 LISTING_NOT_FOUND` or `404 IMAGE_NOT_FOUND`.

## `GET /locations/suggest`

Public endpoint. `?q=dist&limit=10`.

| Query | Rules |
| --- | --- |
| `q` | Required string, trimmed, 1-200 characters. |
| `limit` | Optional integer from 1 to 20; defaults to 10. |

Search matches literal text within city, state, or country code, ignoring case. Prefix matches come first, followed by population descending (nulls last). Ties are ordered by city, state, country, and row ID. Accents are not normalized; `%` and `_` are literal characters.

Returns `200` with `{ data: [{ city, state, country, lat, lng }] }`. Coordinates are numeric WGS84 latitude and longitude; `state` can be null. No matches return `{ "data": [] }`. Invalid, unknown, or repeated query parameters return `400 VALIDATION_FAILED`.

The endpoint reads the existing `locations` table; a curated dataset and import script are not included yet.

## `GET /me` and profile updates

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

`PATCH /me` (bearer, verified account) accepts `displayName` and/or `email` with no unknown fields. Changing `email` clears `email_verified_at`, increments `token_version`, revokes all refresh tokens, and queues a verification email; the user must verify the new address and log in again. Returns the updated profile.

`PATCH /me/password` accepts `currentPassword` and `newPassword`, verifies the current password, bumps `token_version`, revokes all refresh tokens, and returns `204`. Wrong current password returns `401 INVALID_CREDENTIALS`.

## CORS

Allowed origin: the configured site origin (`SiteOrigin`, or the CloudFront domain when empty). Allowed methods: `GET, POST, PATCH, DELETE, OPTIONS`. Allowed headers: `Authorization, Content-Type`. No credentials (bearer tokens, not cookies).

## Versioning

The path carries the major version (`/v1`). Additive changes (new optional fields, new endpoints) do not bump it. Breaking changes ship as `/v2` with both versions running during a migration window.
