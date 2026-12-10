# API Design

REST API served by API Gateway (HTTP API) in front of a single Lambda handler. All routes are under `/v1`.

Base URL: `https://{api-id}.execute-api.{region}.amazonaws.com/v1` (behind CloudFront at `https://api.{domain}/v1` in prod).

## Conventions

- JSON request/response bodies; `Content-Type: application/json`.
- Field names are `camelCase`.
- Timestamps are ISO-8601 UTC strings (`2026-12-10T09:30:00Z`).
- IDs are UUIDv7 strings.
- Money: `priceAmount` is a JSON number with up to 2 decimals, `currency` is an ISO-4217 code. Sorting and filtering are on `priceAmount`.
- Unknown request fields are rejected (strict validation).
- List endpoints use opaque cursor pagination, never offset.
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
- Passwords are hashed with scrypt; a login failure does not reveal whether the email exists.
- Five failed logins within 15 minutes lock the account for 15 minutes (`429 ACCOUNT_LOCKED`).

## Endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | none | Liveness probe |
| `POST` | `/auth/register` | none | Create an account and start a session |
| `POST` | `/auth/login` | none | Exchange email + password for tokens |
| `POST` | `/auth/refresh` | none | Rotate a refresh token and issue a new access token |
| `POST` | `/auth/logout` | bearer | Revoke the current refresh token |
| `POST` | `/auth/forgot-password` | none | Request a password-reset token |
| `POST` | `/auth/reset-password` | none | Set a new password with a reset token |
| `POST` | `/auth/verify-email` | none | Confirm an email address with a token |
| `GET` | `/listings` | none | Search published listings |
| `GET` | `/listings/{id}` | none | Listing detail with images + labels |
| `GET` | `/locations/suggest` | none | Location autocomplete |
| `POST` | `/listings` | agent | Create a draft listing |
| `PATCH` | `/listings/{id}` | owner | Update a listing |
| `DELETE` | `/listings/{id}` | owner | Soft-delete a listing |
| `POST` | `/listings/{id}/publish` | owner | Transition `draft` → `published` |
| `POST` | `/listings/{id}/archive` | owner | Transition `published` → `archived` |
| `POST` | `/listings/{id}/images` | owner | Get a presigned upload URL |
| `POST` | `/listings/{id}/images/{imageId}/complete` | owner | Mark upload finished (fallback if the S3 event lags) |
| `DELETE` | `/listings/{id}/images/{imageId}` | owner | Remove an image |
| `PATCH` | `/listings/{id}/images/order` | owner | Reorder images |
| `GET` | `/me` | bearer | Current user profile |
| `GET` | `/me/listings` | agent | Listings owned by the caller |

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
| 403 | `FORBIDDEN`, `NOT_OWNER`, `IMAGE_LIMIT_REACHED`, `ACCOUNT_DISABLED` | Authenticated but not allowed |
| 404 | `LISTING_NOT_FOUND`, `IMAGE_NOT_FOUND` | Resource does not exist or is not visible |
| 409 | `INVALID_STATE_TRANSITION`, `ALREADY_PUBLISHED`, `EMAIL_ALREADY_REGISTERED` | Conflict with current state |
| 413 | `PAYLOAD_TOO_LARGE` | Upload larger than the presigned policy allows |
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

- Email is normalized to lowercase and must be unique (`409 EMAIL_ALREADY_REGISTERED`).
- Password: 12–128 characters; rejected if it equals the email or display name.
- Creates a `user` with `role: "user"`. Promote to `agent` via the admin API or a seed script.
- Sends a verification email (24-hour token) when SES is configured. Verification is not required to log in in the MVP; `emailVerified` is informational.
- Returns `201` with the auth response.

### `POST /auth/login`

```json
{ "email": "agent@example.com", "password": "correct horse battery staple" }
```

- Returns `200` with the auth response.
- Unknown email and wrong password both return `401 INVALID_CREDENTIALS` after the same scrypt work.
- A new refresh-token family (`sid`) is created per login.
- `403 ACCOUNT_DISABLED` when `users.status = 'disabled'`.
- `429 ACCOUNT_LOCKED` while `locked_until` is in the future.

### `POST /auth/refresh`

```json
{ "refreshToken": "8Kd3mQ9v2Xr..." }
```

- Returns `200` with a new access token and a new refresh token; the presented token is revoked in the same transaction.
- If the presented token is already revoked, revoke every token in its family and return `401 TOKEN_REVOKED`.
- `401 TOKEN_EXPIRED` when past `expires_at`; `401 TOKEN_INVALID` when the hash is unknown.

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

Generates a single-use token (1-hour expiry, SHA-256 hashed at rest) and emails it as `{SITE_URL}/reset-password?token=...`. Rate limit: 3 requests per email per hour.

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

Sets `email_verified_at`, consumes the token, returns `204`. Re-verifying an already-used token returns `204` (idempotent).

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

Returns the full listing including `images` (ordered by `position`), each with `id`, `url`, `status` (`pending`/`ready`/`rejected`), `width`, `height`, and `labels` (`[{ name, confidence }]`). Drafts are visible only to their owner and admins; otherwise 404.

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

1. `POST /listings/{id}/images`

```json
{ "contentType": "image/jpeg", "sizeBytes": 3482112 }
```

```json
{
  "imageId": "0192f3a4-5b6c-7d8e-9f01-23456789abce",
  "uploadUrl": "https://media-bucket.s3.ap-southeast-1.amazonaws.com/listings/...?X-Amz-Signature=...",
  "method": "PUT",
  "headers": { "Content-Type": "image/jpeg" },
  "expiresAt": "2026-12-10T09:35:00Z"
}
```

2. Browser `PUT`s the file to `uploadUrl` with the returned headers. No auth header (the signature is the auth).
3. S3 event triggers the ingester; the image moves `pending` → `ready` or `rejected`.
4. If the S3 event has not arrived within 60 seconds, the client calls `POST .../images/{imageId}/complete`, which checks S3 `HeadObject` and processes synchronously.

Limits: 30 images per listing, 15 MB per image, `image/jpeg|png|webp`. Exceeding limits returns `403 IMAGE_LIMIT_REACHED` or `400 VALIDATION_FAILED`.

## `GET /locations/suggest`

`?q=dist&limit=10` → up to 10 matches from a `locations` lookup table (city/state/country), ranked by prefix match then population. Returns `{ "data": [{ "city", "state", "country", "lat", "lng" }] }`.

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

## CORS

Allowed origin: the site origin from CDK context. Allowed methods: `GET, POST, PATCH, DELETE, OPTIONS`. Allowed headers: `Authorization, Content-Type`. No credentials (bearer tokens, not cookies).

## Versioning

The path carries the major version (`/v1`). Additive changes (new optional fields, new endpoints) do not bump it. Breaking changes ship as `/v2` with both versions running during a migration window.
