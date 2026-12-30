# Database

`database/schema.sql` is the initial schema for PostgreSQL 16 with PostGIS and `pg_trgm`. Terraform provisions RDS PostgreSQL 16, the backend Lambda connects directly from private subnets, and the migration runner and Migrate Lambda are implemented. Forward migrations live in `database/migrations/`.

## Entity relationship

```mermaid
erDiagram
  users ||--o{ listings : owns
  users ||--o{ refresh_tokens : has
  users ||--o{ one_time_tokens : has
  listings ||--o{ listing_images : has
  listing_images ||--o{ image_labels : labeled_with
  locations }o--|| listings : "city lookup (loose)"

  users {
    uuid id PK
    text email UK
    text password_hash
    text display_name
    text role
    text status
    int token_version
    timestamptz email_verified_at
    timestamptz locked_until
  }

  refresh_tokens {
    uuid id PK
    uuid user_id FK
    uuid family_id
    char token_hash UK
    timestamptz expires_at
    timestamptz revoked_at
  }

  one_time_tokens {
    uuid id PK
    uuid user_id FK
    text purpose
    char token_hash UK
    timestamptz expires_at
    timestamptz used_at
  }

  listings {
    uuid id PK
    uuid owner_id FK
    text title
    text description
    text property_type
    text listing_type
    text status
    numeric price_amount
    char currency
    smallint bedrooms
    numeric bathrooms
    numeric area_sqm
    text city
    text state
    char country
    geography location
    tsvector search_doc
    timestamptz published_at
    timestamptz deleted_at
  }

  listing_images {
    uuid id PK
    uuid listing_id FK
    text s3_key UK
    smallint position
    text status
    int width
    int height
    bigint size_bytes
    text content_type
    timestamptz created_at
  }

  image_labels {
    bigserial id PK
    uuid image_id FK
    text name
    numeric confidence
    text parent_name
    smallint taxonomy_level
  }
```

## Enums

```sql
CREATE TYPE property_type AS ENUM ('apartment', 'house', 'land', 'office');
CREATE TYPE listing_status AS ENUM ('draft', 'published', 'archived');
CREATE TYPE image_status   AS ENUM ('pending', 'ready', 'rejected');
CREATE TYPE user_role      AS ENUM ('user', 'agent', 'admin');
CREATE TYPE user_status    AS ENUM ('active', 'disabled');
CREATE TYPE one_time_token_purpose AS ENUM ('password_reset', 'email_verification');
CREATE TYPE listing_type   AS ENUM ('for_rent', 'for_sale', 'transfer'); -- migration 0006
```

## Tables

### `users`

The source of truth for identities, credentials, and roles. Created by promoting a verified `pending_registrations` row during `POST /auth/verify-email`, or by the Migrate Lambda `init-admin` action.

```sql
CREATE TABLE users (
  id                 uuid PRIMARY KEY,
  email              text NOT NULL,
  password_hash      text NOT NULL,
  display_name       text,
  role               user_role NOT NULL DEFAULT 'user',
  status             user_status NOT NULL DEFAULT 'active',
  email_verified_at  timestamptz,
  token_version      integer NOT NULL DEFAULT 1,
  failed_login_count smallint NOT NULL DEFAULT 0,
  locked_until       timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_idx ON users (lower(email));
```

- `password_hash` uses the `scrypt$N$r$p$salt$key` format (see [BACKEND.md](BACKEND.md)). Plaintext passwords are never stored or logged.
- `token_version` is bumped on password reset and on an explicit "log out everywhere"; every access token carries it as `ver`.
- `failed_login_count` and `locked_until` implement the login lockout. They are reset on a successful login.
- `role` is application-managed (no external identity provider); promote with the admin API or the seed script.
- `status='disabled'` blocks login and protected routes without deleting the account or its listings.
- `email_verified_at` gates login, token refresh, and protected routes; unverified accounts receive `403 EMAIL_NOT_VERIFIED`. Changing the email through `PATCH /me` clears this value, increments `token_version`, and revokes refresh tokens.

### `refresh_tokens`

One row per issued refresh token, grouped by `family_id` (the session).

```sql
CREATE TABLE refresh_tokens (
  id             uuid PRIMARY KEY,
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id      uuid NOT NULL,
  token_hash     char(64) NOT NULL UNIQUE,
  expires_at     timestamptz NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  revoked_at     timestamptz,
  replaced_by_id uuid REFERENCES refresh_tokens(id) ON DELETE SET NULL
);
```

- Only `sha256(token)` (hex) is stored; the plaintext token exists only in the response to the client.
- Rotation inserts a new row in the same family and sets `revoked_at` / `replaced_by_id` on the old row in one transaction.
- Presenting a revoked token means reuse: revoke the whole family. A family is also revoked on password reset and logout-all.

### `one_time_tokens`

Single-use tokens for password reset and email verification.

```sql
CREATE TABLE one_time_tokens (
  id         uuid PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose    one_time_token_purpose NOT NULL,
  token_hash char(64) NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
```

- Reset tokens expire in 1 hour; verification tokens in 24 hours.
- Consumption is `UPDATE … SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING user_id`, so concurrent use is safe.

### `pending_registrations`

Short-lived signup records created by `POST /auth/register` before email verification; promoted into `users` only when `POST /auth/verify-email` succeeds.

```sql
CREATE TABLE pending_registrations (
  id            uuid PRIMARY KEY,
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  display_name  text,
  token_hash    char(64) NOT NULL UNIQUE,
  expires_at    timestamptz NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
```

- Re-registering a pending email replaces the password hash, display name, token hash, and expiry instead of conflicting.
- Resending updates `token_hash`/`expires_at`, invalidating the previous link.
- Verification inserts a new `users` row with `email_verified_at = now()`, copies the used token into `one_time_tokens` for idempotent re-verification, relinks `email_jobs`, and deletes the pending row in one transaction.

### `email_jobs`

Queued email delivery records written by the private Lambda and completed by the public Lambda. Migration `0005_pending_registrations.sql` makes `user_id` nullable and adds `pending_registration_id` so registration emails can precede the `users` row; the constraint requires at least one of them.

```sql
CREATE TABLE email_jobs (
  id                      uuid PRIMARY KEY,
  user_id                 uuid REFERENCES users(id) ON DELETE CASCADE,
  pending_registration_id uuid REFERENCES pending_registrations(id) ON DELETE CASCADE,
  purpose                 one_time_token_purpose NOT NULL,
  recipient_email         text NOT NULL,
  status                  text NOT NULL DEFAULT 'queued'
                          CHECK (status IN ('queued', 'sent', 'failed')),
  error                   text,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  sent_at                 timestamptz,
  CHECK (user_id IS NOT NULL OR pending_registration_id IS NOT NULL)
);
```

- Jobs store metadata only; raw tokens are passed in the asynchronous Lambda invocation payload and only their SHA-256 hashes live in `pending_registrations`/`one_time_tokens`.
- The public Lambda sends through Gmail SMTP and reports `sent` or `failed` back through the `email.complete` IAM operation; `sent` rows are not overwritten.
- Indexes support rate-limit/history queries by user, `(recipient_email, purpose, created_at DESC)`, and pending work on `status = 'queued'`.
- The per-email reset rate limit (3/hour) is enforced by counting rows for that user with `purpose = 'password_reset'` and `created_at > now() - interval '1 hour'` — no separate counter table.

### `listings`

```sql
CREATE TABLE listings (
  id            uuid PRIMARY KEY,
  owner_id      uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title         text NOT NULL CHECK (char_length(title) BETWEEN 5 AND 200),
  description   text CHECK (char_length(description) <= 5000),
  property_type property_type NOT NULL,
  listing_type  listing_type NOT NULL DEFAULT 'for_sale',
  status        listing_status NOT NULL DEFAULT 'draft',
  price_amount  numeric(14,2) NOT NULL CHECK (price_amount > 0),
  currency      char(3) NOT NULL,
  bedrooms      smallint CHECK (bedrooms BETWEEN 0 AND 50),
  bathrooms     numeric(3,1) CHECK (bathrooms BETWEEN 0 AND 20),
  area_sqm      numeric(10,2) CHECK (area_sqm > 0),
  address_line1 text,
  city          text NOT NULL,
  state         text,
  postal_code   text,
  country       char(2) NOT NULL,
  location      geography(Point, 4326) NOT NULL,
  search_doc    tsvector GENERATED ALWAYS AS (
                  setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
                  setweight(to_tsvector('simple', coalesce(description, '')), 'B') ||
                  setweight(to_tsvector('simple',
                    coalesce(address_line1, '') || ' ' || coalesce(city, '') || ' ' ||
                    coalesce(state, '') || ' ' || coalesce(country, '')), 'C')
                ) STORED,
  published_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);
```

`geography(Point,4326)` is chosen over `geometry` so `ST_DWithin` takes meters directly. The generated `search_doc` keeps full-text in sync without triggers; `'simple'` avoids language-specific stemming for mixed-language content. `listing_type` is added by migration `0006_listing_type.sql`.

### `listing_images`

```sql
CREATE TABLE listing_images (
  id            uuid PRIMARY KEY,
  listing_id    uuid NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  s3_key        text NOT NULL UNIQUE,
  position      smallint NOT NULL DEFAULT 0,
  status        image_status NOT NULL DEFAULT 'pending',
  width         int,
  height        int,
  size_bytes    bigint CHECK (size_bytes > 0),
  content_type  text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  processed_at  timestamptz
);
```

Migration `0003_image_moderation.sql` additionally adds `processing_version`, `reprocess_requested_at`, `moderation_decision`, `moderation_reason`, `moderated_by`, and `moderated_at` to existing and new databases. It also creates `image_admin_audit`.

### `image_labels`

```sql
CREATE TABLE image_labels (
  id             bigserial PRIMARY KEY,
  image_id       uuid NOT NULL REFERENCES listing_images(id) ON DELETE CASCADE,
  name           text NOT NULL,
  confidence     numeric(5,2) NOT NULL CHECK (confidence BETWEEN 0 AND 100),
  parent_name    text,
  taxonomy_level smallint,
  UNIQUE (image_id, name)
);
```

Keep labels in a table (not JSONB) so search can join on `name` and so per-label analytics is cheap.

### `locations`

A curated lookup for the implemented public `GET /locations/suggest` endpoint, separate from user-generated listings. The baseline schema already creates this table, so the endpoint requires no new migration. A curated dataset and import script are not included yet; the table must be populated before real location suggestions are available. Store points as WGS84 longitude/latitude; the API projects them to numeric `lat` and `lng` fields.

```sql
CREATE TABLE locations (
  id         bigserial PRIMARY KEY,
  city       text NOT NULL,
  state      text,
  country    char(2) NOT NULL,
  location   geography(Point, 4326) NOT NULL,
  population int,
  UNIQUE (city, state, country)
);
```

## Indexes

```sql
-- Geo and text
CREATE INDEX listings_location_gix ON listings USING GIST (location);
CREATE INDEX listings_search_doc_gin ON listings USING GIN (search_doc);
CREATE INDEX users_email_trgm_idx ON users USING GIN (email gin_trgm_ops);

-- Auth lookups
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);
CREATE INDEX refresh_tokens_active_expiry_idx ON refresh_tokens (expires_at)
  WHERE revoked_at IS NULL;
CREATE INDEX one_time_tokens_active_idx ON one_time_tokens (user_id, purpose)
  WHERE used_at IS NULL;

-- Feed and ownership
CREATE INDEX listings_published_idx ON listings (published_at DESC)
  WHERE status = 'published' AND deleted_at IS NULL;
CREATE INDEX listings_owner_idx ON listings (owner_id, created_at DESC);

-- Filters
CREATE INDEX listings_price_idx ON listings (price_amount)
  WHERE status = 'published' AND deleted_at IS NULL;
CREATE INDEX listings_type_idx ON listings (property_type)
  WHERE status = 'published' AND deleted_at IS NULL;

-- Children
CREATE INDEX listing_images_listing_idx ON listing_images (listing_id, position);
CREATE INDEX image_labels_image_idx ON image_labels (image_id);
CREATE INDEX image_labels_name_idx ON image_labels (name);
```

Do not add indexes speculatively; each one is a write cost. Measure with `pg_stat_statements` before adding more.

## Query patterns

### Radius search

```sql
SELECT id, title, price_amount, currency,
       ST_Distance(location, $point) AS distance_m
FROM listings
WHERE status = 'published'
  AND deleted_at IS NULL
  AND ST_DWithin(location, $point, $radius_m)
  AND ($min_price IS NULL OR price_amount >= $min_price)
  AND ($max_price IS NULL OR price_amount <= $max_price)
ORDER BY distance_m
LIMIT $limit;
```

`$point` is `ST_SetSRID(ST_MakePoint($lng, $lat), 4326)::geography`. `ST_DWithin` uses the GIST index; `ST_Distance` in the select list does not cost an extra scan.

### Bounding box

```sql
WHERE location && ST_MakeEnvelope($minLng, $minLat, $maxLng, $maxLat, 4326)::geography
```

`&&` is the index-using overlap operator. Always pair it with `ST_Intersects` if exactness is required.

### Full-text

```sql
WHERE search_doc @@ plainto_tsquery('simple', $q)
ORDER BY ts_rank(search_doc, plainto_tsquery('simple', $q)) DESC
```

### Refresh token rotation

```sql
BEGIN;
SELECT id, user_id, family_id, expires_at, revoked_at
FROM refresh_tokens
WHERE token_hash = $1
FOR UPDATE;

-- revoked_at IS NOT NULL  -> revoke family, ROLLBACK, return 401
-- expires_at < now()      -> ROLLBACK, return 401

INSERT INTO refresh_tokens (id, user_id, family_id, token_hash, expires_at)
VALUES ($new_id, $user_id, $family_id, $new_hash, $new_expiry);

UPDATE refresh_tokens
SET revoked_at = now(), replaced_by_id = $new_id
WHERE id = $1;
COMMIT;
```

The `FOR UPDATE` lock makes concurrent refreshes resolve deterministically: one wins, the other is treated as reuse and revokes the family. Clients send refreshes single-flight.

### Keyset pagination

Use `(sort_value, id)` tuples, never `OFFSET`:

```sql
WHERE (published_at, id) < ($cursor_ts, $cursor_id)
ORDER BY published_at DESC, id DESC
LIMIT $limit;
```

For `distance` sort, the cursor carries `distance_m` rounded to 3 decimals plus `id`.

## Migrations

- Baseline: `database/schema.sql` is the initial schema. The backend runner records it in `schema_migrations` as `0000_schema.sql`.
- Forward migrations live in `database/migrations/` as `NNNN_description.sql` and run in filename order. Current migrations: `0001_account_admin_audit.sql`, `0002_listing_admin_audit.sql`, `0003_image_moderation.sql`, `0004_email_jobs.sql`, `0005_pending_registrations.sql`, `0006_listing_type.sql`. Never edit `schema.sql` or an applied migration; the runner checks SHA-256 checksums and fails on a mismatch. Add a new file instead.
- Runner: `backend/src/db/migrate.js` (plain Node + `pg`, no extra dependencies). It takes `pg_advisory_lock(4921)`, runs each file in a transaction, and stores name, checksum, and `applied_at` in `schema_migrations`. Files that manage their own `BEGIN`/`COMMIT`, or start with `-- migrate:no-transaction` (for `CREATE INDEX CONCURRENTLY`), run without the wrapper transaction.
- Commands from `backend/`:
  - `npm run db:migrate` or `npm run db:init` — apply the baseline and any pending migrations; safe to re-run. If a database already has the schema (for example initialized by Docker's `schema.sql` mount), the baseline is adopted instead of re-run.
  - `npm run db:status` — show applied, pending, and modified migrations.
- **Forward-only in shared environments.** No down migrations in `staging`/`prod`; fix forward.
- Use expand/contract for breaking changes: add nullable column → backfill → switch reads → drop old column in a later release.
- Applied by a dedicated MigrateLambda (`backend/migrate.js`, handler `migrate.handler`) invoked from CI after deploy via `aws lambda invoke`; it calls the same runner, so it shares the `pg_advisory_lock(4921)` guard. The backend workflow deploys and invokes it automatically.
- Local: `npm run db:migrate` runs the same SQL against the Docker Postgres; Docker Compose runs it before starting the backend.
- Every migration must be reviewed for lock duration; `CREATE INDEX CONCURRENTLY` for large tables (run outside a transaction with a file marked `-- migrate:no-transaction`).

## Connection handling

- Lambda functions connect directly to the private RDS instance endpoint with credentials from Lambda environment variables.
- The connection pool is a module-scoped `pg.Pool` with `max: 1` per execution environment and a 5-second connection timeout. Keep Lambda concurrency sized so connections stay within the RDS limit.
- `DB_SSL` enables TLS explicitly or automatically when `DB_HOST` matches `*.rds.amazonaws.com`; the Terraform parameter group sets `rds.force_ssl = 1`.
- RDS connections use default prepared statements; no pooling layer requires unnamed statements.

## Retention and cleanup

- Soft-deleted listings (`deleted_at`) are intended to be purged after 30 days by a scheduled job that also deletes S3 objects for cascaded images. This job is not implemented yet.
- `refresh_tokens` and `one_time_tokens` cleanup is planned (30 days after expiry / 24 hours after expiry respectively); no scheduled sweeper is configured yet.
- `pending_registrations` expire after 24 hours. Expired rows remain until replaced by a new registration/resend or removed administratively.
- RDS automated backups default to 7 days (`RDS_backup_retention_period`); Multi-AZ is configurable (`RDS_multi_az`).
- `pg_stat_statements` is enabled in the RDS parameter group for slow-query review.

## Account administration audit

Migration `database/migrations/0001_account_admin_audit.sql` adds `account_admin_audit` to existing and fresh databases. Run the migration runner after schema initialization. Rows record `actor_id`, `user_id`, `field` (`role` or `status`), `previous_value`, `new_value`, `reason`, `request_id`, and `created_at`. Account IDs reference `users`. An index on `(user_id, created_at DESC)` supports account history lookup.

Admin account mutations hold transaction advisory lock `4922`, then lock and revalidate the acting Admin and target user. Role/status changes, token-version increments, refresh-token revocation, and audit insertion commit together. Requests that leave the value unchanged return without another audit record. The last active Admin cannot be demoted or disabled through these APIs.

## Listing administration audit

Migration `0002_listing_admin_audit.sql` adds `listing_admin_audit`. It records `actor_id`, `listing_id`, `previous_status`, `new_status`, `reason`, `request_id`, and `created_at`. The actor and listing reference their existing tables. A check constraint permits the administrative transitions `published` to `archived` and `archived` to `draft`. An index on `(listing_id, created_at DESC)` supports listing history lookup.

Administrative transitions hold a shared row lock on the acting Admin account and an update lock on the listing. Access is rechecked inside the transaction. State and audit commit together or roll back together. Archive/unarchive never clears `deleted_at`, changes ownership, or deletes images. Soft-deleted listings return `404`. The existing baseline remains unchanged, and the migration runner applies the new table to existing databases.

## Image moderation state and audit

Migration `0003_image_moderation.sql` extends `listing_images` with `processing_version` (UUID generated for existing and new rows), `reprocess_requested_at`, `moderation_decision`, `moderation_reason`, `moderated_by`, and `moderated_at`. Manual decisions are `approve` or `reject`; automatic processing retains the three existing image states. Reprocessing resets the image to pending with a new generation and clears the manual decision and labels. Retrying a pending reprocess request reuses its generation.

`image_admin_audit` records actor, image ID, listing ID, action, previous/new image status, reason, generation, request ID, and time. The image ID is retained without a foreign key so that deleting an image preserves its audit trail. The listing and actor reference their existing tables. An index on image ID and timestamp supports history lookup.

Workers and Admin mutations lock the listing before the image and update state transactionally. Workers skip completed images, manual decisions, and stale generations. An Admin holds its account row under a shared lock while applying a decision. Rejected sources are retained in private S3 storage for review. Explicit image deletion still removes the source and image row.

## Email jobs and pending registrations

Migration `0004_email_jobs.sql` adds `email_jobs`. Migration `0005_pending_registrations.sql` adds `pending_registrations` and extends `email_jobs` with `pending_registration_id` (with `user_id` nullable and a check that at least one is set). The private Lambda creates the row in the same transaction as the pending registration or `one_time_tokens` row; after commit it invokes the public Lambda asynchronously. The public Lambda sends via Gmail SMTP and calls the private Lambda's `email.complete` operation to set `status`, `sent_at`, and `error`. Failed dispatches are recorded as `failed` with a bounded error message; a later successful completion may update them to `sent`. Verification moves pending email jobs to the new `user_id` and clears `pending_registration_id` in the same transaction that creates the account.
