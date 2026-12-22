-- Applied once, by the owner role. The API connects as "app", which owns nothing and
-- cannot bypass row-level security, so a forgotten WHERE clause returns no rows
-- instead of someone else's documents.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  last_served_at timestamptz, -- when the upload queue last took a file of theirs
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Only a hash of the token is stored: a leaked database does not leak sessions.
CREATE TABLE sessions (
  token_hash bytea PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE documents (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  name               text NOT NULL,
  -- The newest upload, whatever its state. Only this version can ever be searched,
  -- and only once it is ready.
  current_version_id uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);

CREATE TABLE versions (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL,
  document_id        uuid NOT NULL,
  number             int  NOT NULL,
  name               text NOT NULL,
  kind               text NOT NULL CHECK (kind IN ('pdf', 'docx', 'text')),
  status             text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'ready', 'failed')),
  failure            text,
  page_count         int,
  pages_without_text int[] NOT NULL DEFAULT '{}',
  sha256             bytea NOT NULL,
  bytes              bytea NOT NULL,
  locked_until       timestamptz,
  attempts           int NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),
  UNIQUE (id, document_id),
  UNIQUE (document_id, number),
  FOREIGN KEY (document_id, user_id) REFERENCES documents (id, user_id) ON DELETE CASCADE
);
CREATE INDEX versions_pending ON versions (created_at) WHERE status = 'processing';

-- A document can only point at one of its own versions.
ALTER TABLE documents ADD FOREIGN KEY (current_version_id, id)
  REFERENCES versions (id, document_id) DEFERRABLE INITIALLY DEFERRED;

-- No vector index on purpose: one person's library is small enough to scan exactly,
-- and approximate indexes lose results when combined with a per-user filter.
CREATE TABLE chunks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL,
  version_id  uuid NOT NULL,
  ordinal     int  NOT NULL,
  page_start  int  NOT NULL,
  page_end    int  NOT NULL,
  heading     text,
  kind        text NOT NULL,
  content     text NOT NULL,
  lines       jsonb NOT NULL,
  ai_directed boolean NOT NULL,
  embedding   vector(384) NOT NULL,
  -- 'english' finds word forms; 'simple' keeps codes, names and other languages intact.
  search      tsvector NOT NULL GENERATED ALWAYS AS (
    to_tsvector('english', coalesce(heading, '') || ' ' || content) ||
    to_tsvector('simple',  coalesce(heading, '') || ' ' || content)) STORED,
  UNIQUE (version_id, ordinal),
  FOREIGN KEY (version_id, user_id) REFERENCES versions (id, user_id) ON DELETE CASCADE
);
CREATE INDEX chunks_search ON chunks USING gin (search);

CREATE TABLE conversations (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  title      text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);

CREATE TABLE messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq             bigint GENERATED ALWAYS AS IDENTITY,
  user_id         uuid NOT NULL,
  conversation_id uuid NOT NULL,
  role            text NOT NULL CHECK (role IN ('user', 'assistant')),
  text            text,
  answer          jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK ((role = 'user') = (text IS NOT NULL)),
  CHECK ((role = 'assistant') = (answer IS NOT NULL)),
  UNIQUE (id, user_id),
  FOREIGN KEY (conversation_id, user_id) REFERENCES conversations (id, user_id) ON DELETE CASCADE
);
CREATE INDEX messages_by_conversation ON messages (conversation_id, seq);

-- Which documents a stored answer took content from ('used') or had to leave out ('excluded').
-- version_id is not a foreign key: it must outlive a replaced version so we can tell the answer is outdated.
CREATE TABLE message_sources (
  user_id     uuid NOT NULL,
  message_id  uuid NOT NULL,
  document_id uuid NOT NULL,
  version_id  uuid NOT NULL,
  role        text NOT NULL CHECK (role IN ('used', 'excluded')),
  PRIMARY KEY (message_id, document_id, version_id, role),
  FOREIGN KEY (message_id, user_id)  REFERENCES messages (id, user_id)  ON DELETE CASCADE,
  FOREIGN KEY (document_id, user_id) REFERENCES documents (id, user_id) ON DELETE CASCADE
);
CREATE INDEX message_sources_by_document ON message_sources (document_id);

-- Deleting a document erases every answer that took content from it. This is a trigger
-- so that no code path can delete a document and forget.
CREATE FUNCTION erase_answers_from_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE messages m
     SET answer = '{"status":"source_deleted","claims":[],"related":[],"withheldCount":0}'
   WHERE m.id IN (SELECT s.message_id FROM message_sources s
                   WHERE s.document_id = OLD.id AND s.role = 'used');
  RETURN OLD;
END $$;
CREATE TRIGGER erase_answers BEFORE DELETE ON documents
  FOR EACH ROW EXECUTE FUNCTION erase_answers_from_document();

-- Row-level security: with no user set, current_setting is empty and nothing matches.
CREATE FUNCTION current_app_user() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['documents', 'versions', 'chunks', 'conversations', 'messages', 'message_sources'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY own_rows ON %I USING (user_id = current_app_user()) WITH CHECK (user_id = current_app_user())', t);
  END LOOP;
END $$;

-- The background worker has to find work before it knows whose it is. This is the only
-- cross-user query in the system, and it returns ids, never content.
CREATE FUNCTION claim_next_version(lease interval)
RETURNS TABLE (version_id uuid, owner_id uuid, attempt int)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH next AS (
    -- Take turns between people, so one person's big batch does not hold up everyone else.
    SELECT p.id, p.user_id FROM versions p JOIN users u ON u.id = p.user_id
     WHERE p.status = 'processing' AND (p.locked_until IS NULL OR p.locked_until < now())
     ORDER BY u.last_served_at NULLS FIRST, p.created_at LIMIT 1 FOR UPDATE OF p SKIP LOCKED
  ), served AS (
    UPDATE users SET last_served_at = clock_timestamp() WHERE id = (SELECT user_id FROM next)
  )
  UPDATE versions v SET locked_until = now() + lease, attempts = v.attempts + 1
   WHERE v.id = (SELECT id FROM next)
  RETURNING v.id, v.user_id, v.attempts;
$$;
REVOKE ALL ON FUNCTION claim_next_version(interval) FROM PUBLIC;

-- At start-up nobody is working on anything, so whatever a crash left claimed is free again.
CREATE FUNCTION release_claims() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE versions SET locked_until = NULL WHERE status = 'processing' AND locked_until IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION release_claims() FROM PUBLIC;

GRANT USAGE ON SCHEMA public TO app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app;
GRANT EXECUTE ON FUNCTION claim_next_version(interval), release_claims() TO app;
