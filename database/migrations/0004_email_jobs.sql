CREATE TABLE email_jobs (
  id              uuid PRIMARY KEY,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose         one_time_token_purpose NOT NULL,
  recipient_email text NOT NULL,
  status          text NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued', 'sent', 'failed')),
  error           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  sent_at         timestamptz
);

CREATE INDEX email_jobs_user_purpose_idx ON email_jobs (user_id, purpose, created_at DESC);
CREATE INDEX email_jobs_queued_idx ON email_jobs (status) WHERE status = 'queued';
