BEGIN;

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TYPE property_type AS ENUM ('apartment', 'house', 'land', 'office');
CREATE TYPE listing_status AS ENUM ('draft', 'published', 'archived');
CREATE TYPE image_status AS ENUM ('pending', 'ready', 'rejected');
CREATE TYPE user_role AS ENUM ('user', 'agent', 'admin');
CREATE TYPE user_status AS ENUM ('active', 'disabled');
CREATE TYPE one_time_token_purpose AS ENUM ('password_reset', 'email_verification');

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
CREATE INDEX users_email_trgm_idx ON users USING GIN (email gin_trgm_ops);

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

CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);
CREATE INDEX refresh_tokens_active_expiry_idx ON refresh_tokens (expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE one_time_tokens (
  id         uuid PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose    one_time_token_purpose NOT NULL,
  token_hash char(64) NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX one_time_tokens_active_idx ON one_time_tokens (user_id, purpose)
  WHERE used_at IS NULL;

CREATE TABLE listings (
  id            uuid PRIMARY KEY,
  owner_id      uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title         text NOT NULL CHECK (char_length(title) BETWEEN 5 AND 200),
  description   text CHECK (char_length(description) <= 5000),
  property_type property_type NOT NULL,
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

CREATE INDEX listings_location_gix ON listings USING GIST (location);
CREATE INDEX listings_search_doc_gin ON listings USING GIN (search_doc);
CREATE INDEX listings_published_idx ON listings (published_at DESC)
  WHERE status = 'published' AND deleted_at IS NULL;
CREATE INDEX listings_owner_idx ON listings (owner_id, created_at DESC);
CREATE INDEX listings_price_idx ON listings (price_amount)
  WHERE status = 'published' AND deleted_at IS NULL;
CREATE INDEX listings_type_idx ON listings (property_type)
  WHERE status = 'published' AND deleted_at IS NULL;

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

CREATE INDEX listing_images_listing_idx ON listing_images (listing_id, position);

CREATE TABLE image_labels (
  id             bigserial PRIMARY KEY,
  image_id       uuid NOT NULL REFERENCES listing_images(id) ON DELETE CASCADE,
  name           text NOT NULL,
  confidence     numeric(5,2) NOT NULL CHECK (confidence BETWEEN 0 AND 100),
  parent_name    text,
  taxonomy_level smallint,
  UNIQUE (image_id, name)
);

CREATE INDEX image_labels_image_idx ON image_labels (image_id);
CREATE INDEX image_labels_name_idx ON image_labels (name);

CREATE TABLE locations (
  id         bigserial PRIMARY KEY,
  city       text NOT NULL,
  state      text,
  country    char(2) NOT NULL,
  location   geography(Point, 4326) NOT NULL,
  population int,
  UNIQUE (city, state, country)
);

COMMIT;
