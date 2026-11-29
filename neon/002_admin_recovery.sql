-- Explicit administrator recovery for an imported identity after browser data loss.
ALTER TABLE syncbox_private.sessions DROP CONSTRAINT sessions_source_check;
ALTER TABLE syncbox_private.sessions ADD CONSTRAINT sessions_source_check
  CHECK (source IN ('guest', 'firebase', 'admin_recovery'));
CREATE TABLE syncbox_private.recovery_grants (
  token_hash text PRIMARY KEY,
  uid text NOT NULL,
  room_id text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE syncbox_private.recovery_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON syncbox_private.recovery_grants FROM PUBLIC;
