CREATE SCHEMA IF NOT EXISTS iolx;
REVOKE ALL ON SCHEMA iolx FROM PUBLIC;

CREATE TABLE IF NOT EXISTS iolx.people (
  id text PRIMARY KEY, name text NOT NULL, email text UNIQUE NOT NULL,
  salt text NOT NULL, hash text NOT NULL, portfolio text
);
CREATE TABLE IF NOT EXISTS iolx.credentials (
  digest text PRIMARY KEY, person text NOT NULL REFERENCES iolx.people ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('session','mcp')), expires bigint NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_mcp_key ON iolx.credentials(person) WHERE kind = 'mcp';
CREATE INDEX IF NOT EXISTS credentials_expiry ON iolx.credentials(expires);

CREATE TABLE IF NOT EXISTS iolx.folders (
  id text PRIMARY KEY, data text NOT NULL,
  ordinal bigint GENERATED ALWAYS AS IDENTITY UNIQUE
);
CREATE TABLE IF NOT EXISTS iolx.folder_valuations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  folder_id text NOT NULL REFERENCES iolx.folders ON DELETE CASCADE,
  investment_id text NOT NULL, recorded_at text NOT NULL, value text
);
CREATE INDEX IF NOT EXISTS valuation_by_investment ON iolx.folder_valuations(folder_id,investment_id,recorded_at,id);
CREATE INDEX IF NOT EXISTS valuation_by_date ON iolx.folder_valuations(folder_id,recorded_at,id);

CREATE TABLE IF NOT EXISTS iolx.passkeys (
  id text PRIMARY KEY, owner text NOT NULL REFERENCES iolx.people ON DELETE CASCADE,
  public_key bytea NOT NULL, counter bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS passkeys_by_owner ON iolx.passkeys(owner);
CREATE TABLE IF NOT EXISTS iolx.passkey_challenges (
  ticket text PRIMARY KEY, challenge text NOT NULL, intent text NOT NULL, actor text,
  person text NOT NULL, name text NOT NULL, invite text NOT NULL, expires bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS challenges_expiry ON iolx.passkey_challenges(expires);
CREATE TABLE IF NOT EXISTS iolx.mcp_grants (
  owner text PRIMARY KEY REFERENCES iolx.people ON DELETE CASCADE,
  generation text NOT NULL, revision text NOT NULL, sealed bytea NOT NULL
);
CREATE TABLE IF NOT EXISTS iolx.oauth_sessions (
  digest text PRIMARY KEY, owner text REFERENCES iolx.people ON DELETE CASCADE,
  expires bigint NOT NULL, revision text NOT NULL, sealed bytea NOT NULL
);
CREATE INDEX IF NOT EXISTS oauth_expiry ON iolx.oauth_sessions(expires);
CREATE INDEX IF NOT EXISTS oauth_owner ON iolx.oauth_sessions(owner);

CREATE TABLE IF NOT EXISTS iolx.import_tokens (
  digest text PRIMARY KEY REFERENCES iolx.credentials ON DELETE CASCADE,
  sealed bytea NOT NULL, revision text NOT NULL
);
CREATE TABLE IF NOT EXISTS iolx.conversations (
  session_hash text PRIMARY KEY, person text NOT NULL REFERENCES iolx.people ON DELETE CASCADE,
  thread text NOT NULL, messages text NOT NULL, context text, updated bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS conversation_expiry ON iolx.conversations(updated);
CREATE TABLE IF NOT EXISTS iolx.chat_limits (
  person text PRIMARY KEY REFERENCES iolx.people ON DELETE CASCADE, window_ends bigint NOT NULL,
  requests integer NOT NULL, lease text, lease_expires bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_limits_expiry ON iolx.chat_limits(window_ends);

-- Supabase API roles must never access another profile through the Data API.
REVOKE ALL ON ALL TABLES IN SCHEMA iolx FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA iolx FROM PUBLIC;
DO $block$
DECLARE api_role text;
BEGIN
  FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') LOOP
    EXECUTE format('REVOKE ALL ON SCHEMA iolx FROM %I', api_role);
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA iolx FROM %I', api_role);
    EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA iolx FROM %I', api_role);
  END LOOP;
END
$block$;
