CREATE TABLE account_admin_audit (
  id bigserial PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES users(id),
  user_id uuid NOT NULL REFERENCES users(id),
  field text NOT NULL CHECK (field IN ('role', 'status')),
  previous_value text NOT NULL,
  new_value text NOT NULL,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 1000),
  request_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX account_admin_audit_user_created_idx
  ON account_admin_audit (user_id, created_at DESC);
