CREATE TABLE listing_admin_audit (
  id bigserial PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES users(id),
  listing_id uuid NOT NULL REFERENCES listings(id),
  previous_status listing_status NOT NULL,
  new_status listing_status NOT NULL,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 1000),
  request_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((previous_status = 'published' AND new_status = 'archived') OR
         (previous_status = 'archived' AND new_status = 'draft'))
);

CREATE INDEX listing_admin_audit_listing_created_idx
  ON listing_admin_audit (listing_id, created_at DESC);
