# Backend

The current Express service serves `GET /health` locally and through its Lambda adapter. The REST API, authentication, database access, and image-ingestion pipeline below are planned. See [deployment status](DEPLOYMENT.md#current-status) for the prior AWS runs.

## Planned layout

```
backend/
  src/
    handler.ts            # Lambda entry: api handler
    authorizer.ts         # Lambda entry: JWT authorizer
    ingester.ts           # Lambda entry: S3 event handler
    router.ts             # Route table (Hono app)
    middleware/
      auth.ts             # Authorizer context → UserContext + token_version check
      error.ts            # AppError → response envelope
      logging.ts          # requestId, structured logs
      validate.ts         # zod parsing
    modules/
      auth/               # register, login, refresh, logout, password reset, verify
      listings/           # routes, service, repository, schemas
      images/             # presign, complete, reorder, delete
      search/             # query builder, cursor codec
      locations/          # autocomplete
      users/              # /me, admin role changes
    db/
      client.ts           # module-scoped pg Pool for proxy or private RDS
      schema/             # drizzle tables (mirrors database/schema)
    lib/
      errors.ts           # AppError subclasses + codes
      logger.ts           # pino JSON logger
      config.ts           # env parsing (zod), cached
      jwt.ts              # sign/verify access tokens (jose)
      password.ts         # scrypt hash/verify
      tokens.ts           # refresh + one-time token generation/hashing
      s3.ts               # presign helpers
      rekognition.ts      # label/moderation wrappers
  tests/
    unit/ integration/
  local.ts                # `node --watch` local server
  package.json
  tsconfig.json
```

## HTTP framework

Use **Hono** with its AWS Lambda adapter. Reasons: small, typed middleware, first-class Lambda event handling, and the same app runs under `@hono/node-server` locally. *(assumption — a hand-rolled router is also acceptable)*

Routing table mirrors [API.md](API.md). All routes are mounted under `/v1`.

## Request lifecycle

1. **API Gateway** calls the **authorizer Lambda** with the `Authorization` header. It verifies the JWT signature, `iss`, `aud`, and `exp`, then returns `{ isAuthorized: true, context: { userId, role, sid, ver } }`. Invalid tokens never reach the API handler.
2. **logging middleware** reads/generates `requestId` (from `event.requestContext.requestId`), attaches a child logger, and echoes `x-request-id`.
3. **auth middleware** loads the `users` row by `userId`. It rejects with `401 TOKEN_REVOKED` when `users.token_version !== ver` and with `403 ACCOUNT_DISABLED` when `status = 'disabled'`. The loaded user is cached per invocation.
4. **validate middleware** parses params/query/body with zod. Unknown fields are rejected. Failures → `400 VALIDATION_FAILED` with field details.
5. **handler** calls the module service.
6. **error middleware** maps `AppError` to the envelope; unexpected errors are logged with the stack and returned as `500 INTERNAL_ERROR`.
7. Response is JSON with `x-request-id`.

## Data access

- `pg.Pool` created once at module scope, max 1 connection, reused across invocations.
- Use **RDS Proxy** with **IAM auth** (`@aws-sdk/rds-signer`) when Learner Lab supports it. If the lab cannot provision the proxy, connect to the private RDS instance endpoint and read the database username and password from Secrets Manager at runtime.
- Drizzle for typed queries. `prepare: false` when the proxy runs in transaction-pooling mode.
- Every query is parameterized; no string interpolation of identifiers.
- Repositories return domain objects, never raw rows. Services own transactions (`db.transaction`).

## Authentication implementation

Self-managed auth. No managed identity provider; the API owns credentials, tokens, and sessions.

### Password hashing

- `lib/password.ts` uses Node's built-in `crypto.scrypt` with `N=16384`, `r=8`, `p=1`, a 16-byte random salt, and a 64-byte key (`maxmem` raised to 64 MB).
- Stored format: `scrypt$16384$8$1$<salt-base64url>$<key-base64url>`.
- Verify with `crypto.timingSafeEqual`. Never compare with `===`.
- Login for an unknown email still runs scrypt against a fixed dummy hash, so response time does not reveal account existence.
- Password rules: 12–128 characters, not equal to the email or display name. No composition rules (length beats symbols).

### Access tokens

- JWT signed with **HS256** via `jose`, including a `kid` header.
- Claims: `iss`, `aud`, `sub` (user id), `sid` (session/family id), `role`, `ver` (token version), `iat`, `exp`.
- TTL `ACCESS_TOKEN_TTL_SECONDS` (default 900). No refresh token is embedded in the JWT.
- The signing key is read from Secrets Manager (`AUTH_JWT_SECRET_ARN`) at cold start and cached. During rotation, two keys are published (`kid` selects); remove the old key after `ACCESS_TOKEN_TTL_SECONDS + 60`.
- The authorizer verifies with `jose.jwtVerify`, restricting `algorithms: ['HS256']` and `issuer`/`audience`. Never accept `alg: none` or a client-supplied key.

### Refresh tokens

- 32 random bytes from `crypto.randomBytes`, base64url-encoded. Returned to the client once.
- Server stores only `sha256(token)` in `refresh_tokens.token_hash`; a database leak does not expose usable tokens.
- TTL `REFRESH_TOKEN_TTL_DAYS` (default 30). One row per issued token, grouped by `family_id` (= `sid`).
- **Rotation**: `POST /auth/refresh` runs in a transaction:
  1. `SELECT … FOR UPDATE` the row by `token_hash`.
  2. If `revoked_at` is set → revoke the entire `family_id` and return `401 TOKEN_REVOKED` (reuse detection).
  3. If `expires_at < now()` → `401 TOKEN_EXPIRED`.
  4. Insert the replacement token in the same family, set the old row's `revoked_at` and `replaced_by_id`, commit.
- Clients must send refreshes **single-flight**; two parallel refreshes make the second look like reuse.

### Register, login, logout, reset

- `POST /auth/register`: normalize email, insert `users` (unique violation → `409 EMAIL_ALREADY_REGISTERED`), issue a family, send a verification token if SES is configured.
- `POST /auth/login`: lookup by `lower(email)`; if `locked_until > now()` → `429 ACCOUNT_LOCKED`; verify scrypt; on failure increment `failed_login_count` and set `locked_until` after `LOGIN_MAX_ATTEMPTS` (5) within 15 minutes; on success reset the counter and issue a new family.
- `POST /auth/logout`: revoke the presented refresh token's row; idempotent `204`.
- `POST /auth/forgot-password`: always `202`. Create a `password_reset` one-time token (SHA-256 hash stored, 1-hour expiry) and email it. Rate limit 3/hour per email, enforced in the DB.
- `POST /auth/reset-password`: consume the token atomically (`UPDATE … WHERE used_at IS NULL`), update `password_hash`, `token_version = token_version + 1`, revoke all refresh tokens for the user.
- `POST /auth/verify-email`: consume an `email_verification` token and set `email_verified_at`.

### Authorizer

- Separate Lambda (`authorizer.ts`), payload format 2.0 (simple), identity source `$request.header.Authorization`.
- Returns `{ isAuthorized, context }`; API Gateway caches the result for 300 seconds per token.
- The authorizer does **not** query the database. Revocation is enforced in the API handler through `token_version` and `status`, so a cached authorization cannot outlive a password reset or disable.
- Static routes (`/health`, `/auth/*`, `GET /listings*`, `/locations/*`) use no authorizer; protected routes attach it per route.

### Security rules

- Never log passwords, password hashes, tokens, or the `Authorization` header; the logger redacts those keys.
- Reset/verification tokens are single-use, hashed at rest, and scoped by purpose.
- All auth writes use parameterized SQL; email lookups use `lower(email)` with a unique index.
- Auth routes are rate-limited at API Gateway (per-route) and by the account lockout in the DB.

## Error model

```ts
class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) { super(message); }
}
```

| Class | Status | Codes |
| --- | --- | --- |
| `ValidationError` | 400 | `VALIDATION_FAILED`, `INVALID_RESET_TOKEN` |
| `UnauthorizedError` | 401 | `UNAUTHORIZED`, `INVALID_CREDENTIALS`, `TOKEN_EXPIRED`, `TOKEN_INVALID`, `TOKEN_REVOKED` |
| `ForbiddenError` | 403 | `FORBIDDEN`, `NOT_OWNER`, `IMAGE_LIMIT_REACHED`, `ACCOUNT_DISABLED` |
| `NotFoundError` | 404 | `LISTING_NOT_FOUND`, `IMAGE_NOT_FOUND` |
| `ConflictError` | 409 | `INVALID_STATE_TRANSITION`, `ALREADY_PUBLISHED`, `EMAIL_ALREADY_REGISTERED` |
| `RateLimitError` | 429 | `RATE_LIMITED`, `ACCOUNT_LOCKED` |
| `InternalError` | 500 | `INTERNAL_ERROR` |

Unhandled exceptions are never serialized to the client; only the code, a generic message, and `requestId` are returned.

## Listing state machine

```
draft ──publish──▶ published ──archive──▶ archived
  ▲                    │                     │
  └────────────────────┴─────unarchive────────┘  (admin only)
```

- `POST /listings` always creates `draft`.
- `publish` requires ≥ 1 `ready` image and all required fields; otherwise `409 INVALID_STATE_TRANSITION` with `details.missing`.
- Publishing sets `published_at` once; re-publishing an archived listing keeps the original date.
- `DELETE` soft-deletes (`deleted_at`), hides the listing from search immediately.

## Image ingestion pipeline

```mermaid
sequenceDiagram
  participant B as Browser
  participant API as API Lambda
  participant S3 as S3 media
  participant ING as Ingester Lambda
  participant RK as Rekognition
  participant DB as Postgres

  B->>API: POST /listings/{id}/images
  API->>DB: insert listing_images (pending)
  API-->>B: presigned PUT
  B->>S3: PUT image
  S3->>ING: ObjectCreated on listings/ prefix
  ING->>S3: GetObject (validate size/type)
  ING->>RK: DetectLabels + DetectModerationLabels (parallel)
  alt moderation >= threshold
    ING->>S3: DeleteObject
    ING->>DB: status=rejected
  else accepted
    ING->>DB: insert image_labels, status=ready
  end
```

Details:

- **Idempotency**: the handler keys on `imageId`; if the row is already `ready`/`rejected`, it returns immediately. S3 can deliver an event more than once.
- **Event filter**: configure `s3:ObjectCreated:*` with the `listings/` object key prefix on the media bucket. Decode the URL-encoded `s3.object.key` and validate it matches `listings/{uuid}/{uuid}.{ext}`.
- **Rekognition calls** use `MaxLabels: 20`, `MinConfidence` from `REKOGNITION_MIN_CONFIDENCE` (default 75); moderation uses `MinConfidence: 60`.
- **Transaction**: labels and status update happen in one DB transaction; the S3 delete happens before the commit for rejections (if the delete fails, the row stays `pending` and the DLQ retries).
- **Failure handling**: retries via Lambda's async invocation (2 retries). After retries, the event goes to an SQS dead-letter queue. A `rejected` image still shows to its owner with `status: "rejected"` and a generic reason.
- **Ordering**: `position` defaults to `max(position)+1` per listing; reordering rewrites positions in one transaction.
- **Cover image**: the lowest-position `ready` image is the cover. If none is ready, listings use a placeholder.

## Search implementation

`modules/search` builds a single SQL statement from validated filters:

- Text: `search_doc @@ websearch_to_tsquery('simple', $q)`, ranked with `ts_rank`.
- Geo: `ST_DWithin` for radius, `&&` for bbox.
- Filters: price, currency, bedrooms, bathrooms, area, property type — all indexed or cheap.
- Sort: relevance, newest, price asc/desc, distance.
- Cursor: base64url JSON `{ v, sortValue, id }`; decoded and validated, never interpreted as SQL.
- `limit` clamped to 100.

The query returns listing summaries plus a `nextCursor`. See [DATABASE.md](DATABASE.md) for the SQL patterns.

## Configuration

`config.ts` parses `process.env` once at cold start with zod and throws on missing required values (fail fast).

| Variable | Required | Default |
| --- | --- | --- |
| `DB_HOST`, `DB_NAME` | yes | — |
| `DB_USER` | local or RDS Proxy | — |
| `MEDIA_BUCKET` | yes | — |
| `AUTH_JWT_SECRET_ARN` | prod | — |
| `AUTH_JWT_SECRET` | local only | — |
| `AUTH_JWT_ISSUER` | yes | `real-estate-api` |
| `AUTH_JWT_AUDIENCE` | yes | `real-estate-web` |
| `ACCESS_TOKEN_TTL_SECONDS` | no | `900` |
| `REFRESH_TOKEN_TTL_DAYS` | no | `30` |
| `PASSWORD_MIN_LENGTH` | no | `12` |
| `LOGIN_MAX_ATTEMPTS` | no | `5` |
| `LOGIN_LOCK_MINUTES` | no | `15` |
| `WEB_ORIGIN` | yes | — |
| `REKOGNITION_MIN_CONFIDENCE` | no | `75` |
| `MODERATION_BLOCK_THRESHOLD` | no | `80` |
| `LOG_LEVEL` | no | `info` |
| `MAX_IMAGES_PER_LISTING` | no | `30` |
| `MAX_IMAGE_BYTES` | no | `15728640` |

Deployed Lambdas use IAM authentication through RDS Proxy or read credentials from Secrets Manager for direct private RDS. Load the JWT signing key from Secrets Manager through its ARN. AWS session credentials are for local tooling, including Docker Compose. See [Learner Lab setup](DEPLOYMENT.md#aws-learner-lab).

## Logging and tracing

- `pino` JSON to stdout, one line per request. Fields: `level`, `time`, `requestId`, `route`, `status`, `durationMs`, `userId` (no email), `listingId` when present.
- Redact `authorization`, `password`, `passwordHash`, `accessToken`, `refreshToken`, `token`.
- Never log presigned URLs or full addresses.
- X-Ray active tracing; subsegments around DB, S3, Rekognition, and token signing.
- Custom CloudWatch metrics: `AuthLoginSuccess`, `AuthLoginFailure`, `AuthTokenRefreshReuse`, `ListingPublished`, `ImageRejected`, `SearchLatency`.

## Performance

- Bundle: esbuild, ESM, single file; AWS SDK v3 marked external (provided by the Node 22 runtime). `jose` is bundled.
- Memory 512 MB (API) / 1024 MB (ingester); more memory also buys CPU for scrypt and Rekognition response parsing.
- Scrypt is intentionally slow and runs only on auth routes, so no other route pays that cost.
- Keep cold starts low: minimal module-scope work, reuse the connection pool, and cache the signing key.
- Reserve concurrency per environment and tune it against API Gateway throttling.

## Local development

The current `npm run dev` in `backend/` serves the Express health endpoint on `:3001`. Docker Compose also starts PostgreSQL with PostGIS and initializes the schema. For a local database, run `npm run db:migrate` from `backend/` to apply `database/schema.sql` and pending files in `database/migrations/` (`npm run db:status` shows the state); Docker Compose runs this before starting the server.

The planned `local.ts` entry point will serve the Hono app and wire the same modules as the Lambda handler. The design uses Docker PostgreSQL, a local S3 adapter or LocalStack, and a local `AUTH_JWT_SECRET`.

## Testing hooks

- Repositories accept a `Db` interface so tests can inject a transaction-bound instance.
- `s3.ts` and `rekognition.ts` are thin interfaces with real and fake implementations.
- `lib/password.ts` and `lib/jwt.ts` are pure and unit-tested directly.
- Handlers are tested by invoking the exported Hono app with synthetic API Gateway events.
