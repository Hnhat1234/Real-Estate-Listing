ALTER TABLE listing_images
  ADD COLUMN processing_version uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN reprocess_requested_at timestamptz,
  ADD COLUMN moderation_decision text CHECK (moderation_decision IN ('approve', 'reject')),
  ADD COLUMN moderation_reason text,
  ADD COLUMN moderated_by uuid REFERENCES users(id),
  ADD COLUMN moderated_at timestamptz;

CREATE TABLE image_admin_audit (
  id bigserial PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES users(id),
  image_id uuid NOT NULL,
  listing_id uuid NOT NULL REFERENCES listings(id),
  action text NOT NULL CHECK (action IN ('approve', 'reject', 'reprocess')),
  previous_status image_status NOT NULL,
  new_status image_status NOT NULL,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 1000),
  processing_version uuid NOT NULL,
  request_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX image_admin_audit_image_created_idx ON image_admin_audit (image_id, created_at DESC);
