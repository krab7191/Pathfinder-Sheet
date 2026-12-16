-- Characters (docs/DECISIONS.md D26, RTM DATA-2, SEC-12, SEC-14..16).
--
-- The sheet itself is one JSON document (`data`), so imports keep every field
-- and homebrew needs no schema change. Ownership, name and revision are real
-- columns so they can be indexed, constrained and policed.

CREATE TABLE characters (
    -- Random, so ids can't be guessed or enumerated (SEC-15).
    id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    -- Set by the server from the session, never from the request (SEC-12).
    owner_id   BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    data       JSONB       NOT NULL CHECK (jsonb_typeof(data) = 'object'),
    -- Derived from the sheet, so it can never disagree with it.
    name       TEXT        GENERATED ALWAYS AS (
                   coalesce(nullif(left(btrim(data ->> 'name'), 100), ''), 'Unnamed character')
               ) STORED,
    -- Bumped on every save; a save must name the revision it edited, so two
    -- tabs can't silently overwrite each other.
    revision   INTEGER     NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX characters_owner_updated_idx ON characters (owner_id, updated_at DESC);

-- Second wall (SEC-16): row-level security. Character queries run as this
-- role, which has no special privileges, so the policy applies even when the
-- login role is a superuser (local Docker) or may bypass RLS (hosted Postgres).
-- Created idempotently: roles are shared by every database in the cluster, and
-- parallel test databases migrate at the same time.
DO $$
BEGIN
    CREATE ROLE charsheet_owner_scoped NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
END $$;

DO $$
BEGIN
    EXECUTE format('GRANT charsheet_owner_scoped TO %I', current_user);
EXCEPTION WHEN unique_violation THEN NULL;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON characters TO charsheet_owner_scoped;

ALTER TABLE characters ENABLE ROW LEVEL SECURITY;
-- Also applies to the table owner (unless it's a superuser), so a query that
-- skips the scoped role sees nothing rather than everything.
ALTER TABLE characters FORCE ROW LEVEL SECURITY;

-- Only the rows of the user named in the transaction's `charsheet.user_id`.
-- Unset means nobody: NULL never equals an owner id.
CREATE POLICY characters_owner_only ON characters
    USING (owner_id = nullif(current_setting('charsheet.user_id', true), '')::BIGINT)
    WITH CHECK (owner_id = nullif(current_setting('charsheet.user_id', true), '')::BIGINT);
