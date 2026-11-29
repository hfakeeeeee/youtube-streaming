-- Server-only storage. No browser Data API grants or anonymous RLS policies.
CREATE SCHEMA IF NOT EXISTS syncbox_private;
REVOKE ALL ON SCHEMA syncbox_private FROM PUBLIC;
CREATE TABLE IF NOT EXISTS syncbox_private.documents (
  path text PRIMARY KEY,
  data jsonb NOT NULL,
  version bigint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS syncbox_private.imports (
  checksum text PRIMARY KEY,
  source_project text NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  document_count integer NOT NULL
);
CREATE TABLE IF NOT EXISTS syncbox_private.sessions (
  token_hash text PRIMARY KEY,
  uid text NOT NULL,
  source text NOT NULL CHECK (source IN ('guest', 'firebase')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON syncbox_private.sessions(expires_at);
CREATE TABLE IF NOT EXISTS syncbox_private.rate_limits (
  fingerprint text NOT NULL,
  window_id bigint NOT NULL,
  requests integer NOT NULL,
  PRIMARY KEY (fingerprint, window_id)
);
ALTER TABLE syncbox_private.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE syncbox_private.imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE syncbox_private.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE syncbox_private.rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA syncbox_private FROM PUBLIC;
