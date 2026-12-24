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

CREATE INDEX pending_registrations_expires_at_idx ON pending_registrations (expires_at);

ALTER TABLE email_jobs ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE email_jobs
  ADD COLUMN pending_registration_id uuid REFERENCES pending_registrations(id) ON DELETE CASCADE;
ALTER TABLE email_jobs
  ADD CONSTRAINT email_jobs_owner_present
  CHECK (user_id IS NOT NULL OR pending_registration_id IS NOT NULL);

CREATE INDEX email_jobs_recipient_purpose_idx
  ON email_jobs (recipient_email, purpose, created_at DESC);
