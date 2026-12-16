-- SportAssist AI: Additive Workflow, Embeddings, Auth Session, and RLS Migration
-- Preserves all 14 existing tables and data from 001_initial_schema.

-- 1. Knowledge processing status tracking
ALTER TABLE knowledge_items
    ADD COLUMN IF NOT EXISTS processing_status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED'
        CHECK (processing_status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')),
    ADD COLUMN IF NOT EXISTS processing_error TEXT;

-- 2. Semantic embeddings on store-specific lessons (matching VECTOR(768))
ALTER TABLE lessons
    ADD COLUMN IF NOT EXISTS embedding VECTOR(768);

CREATE INDEX IF NOT EXISTS lessons_embedding_idx
ON lessons USING hnsw (embedding vector_cosine_ops);

-- 3. Refresh tokens table for secure JWT refresh & logout revocation
CREATE TABLE IF NOT EXISTS refresh_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id),
    user_id UUID NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (user_id, store_id)
        REFERENCES users(id, store_id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS refresh_tokens_user_store_idx
ON refresh_tokens (user_id, store_id);

-- 4. Automatic updated_at trigger function
CREATE OR REPLACE FUNCTION set_updated_at_timestamp()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'stores',
        'users',
        'customers',
        'knowledge_items',
        'price_list_entries',
        'conversations',
        'pending_questions',
        'lessons'
    ]
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_trigger
            WHERE tgname = tbl || '_set_updated_at'
        ) THEN
            EXECUTE format(
                'CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at_timestamp()',
                tbl || '_set_updated_at',
                tbl
            );
        END IF;
    END LOOP;
END $$;

-- 5. PostgreSQL Row Level Security (RLS) Policies for Defense-in-Depth
-- Tenant context session variables:
--   app.current_store_id (UUID text)
--   app.current_role ('HQ_ADMIN' | 'STORE_MANAGER' | 'PUBLIC_CUSTOMER')
--   app.bypass_rls ('true' during internal auth/system operations)

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_list_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE pending_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE answer_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_hours_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;

-- Standard single-store tenant isolation policy helper
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'customers',
        'price_list_entries',
        'conversations',
        'messages',
        'pending_questions',
        'answer_feedback',
        'lessons',
        'email_logs',
        'audit_logs',
        'store_hours_exceptions',
        'refresh_tokens'
    ]
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', tbl);
        EXECUTE format(
            'CREATE POLICY tenant_isolation ON %I USING (
                current_setting(''app.bypass_rls'', true) = ''true''
                OR current_setting(''app.current_role'', true) = ''HQ_ADMIN''
                OR store_id::text = current_setting(''app.current_store_id'', true)
            ) WITH CHECK (
                current_setting(''app.bypass_rls'', true) = ''true''
                OR current_setting(''app.current_role'', true) = ''HQ_ADMIN''
                OR store_id::text = current_setting(''app.current_store_id'', true)
            )',
            tbl
        );
    END LOOP;
END $$;

-- Knowledge items allow reading GLOBAL items across stores while isolating writes
DROP POLICY IF EXISTS knowledge_items_isolation ON knowledge_items;
CREATE POLICY knowledge_items_isolation ON knowledge_items
    FOR SELECT USING (
        current_setting('app.bypass_rls', true) = 'true'
        OR current_setting('app.current_role', true) = 'HQ_ADMIN'
        OR scope = 'GLOBAL'
        OR store_id::text = current_setting('app.current_store_id', true)
    );

DROP POLICY IF EXISTS knowledge_items_write_isolation ON knowledge_items;
DROP POLICY IF EXISTS knowledge_items_insert_isolation ON knowledge_items;
DROP POLICY IF EXISTS knowledge_items_update_isolation ON knowledge_items;
DROP POLICY IF EXISTS knowledge_items_delete_isolation ON knowledge_items;

CREATE POLICY knowledge_items_insert_isolation ON knowledge_items
    FOR INSERT WITH CHECK (
        current_setting('app.bypass_rls', true) = 'true'
        OR current_setting('app.current_role', true) = 'HQ_ADMIN'
        OR store_id::text = current_setting('app.current_store_id', true)
    );

CREATE POLICY knowledge_items_update_isolation ON knowledge_items
    FOR UPDATE USING (
        current_setting('app.bypass_rls', true) = 'true'
        OR current_setting('app.current_role', true) = 'HQ_ADMIN'
        OR store_id::text = current_setting('app.current_store_id', true)
    ) WITH CHECK (
        current_setting('app.bypass_rls', true) = 'true'
        OR current_setting('app.current_role', true) = 'HQ_ADMIN'
        OR store_id::text = current_setting('app.current_store_id', true)
    );

CREATE POLICY knowledge_items_delete_isolation ON knowledge_items
    FOR DELETE USING (
        current_setting('app.bypass_rls', true) = 'true'
        OR current_setting('app.current_role', true) = 'HQ_ADMIN'
        OR store_id::text = current_setting('app.current_store_id', true)
    );

-- Knowledge chunks allow reading chunks belonging to GLOBAL items or the active store
DROP POLICY IF EXISTS knowledge_chunks_isolation ON knowledge_chunks;
CREATE POLICY knowledge_chunks_isolation ON knowledge_chunks
    FOR SELECT USING (
        current_setting('app.bypass_rls', true) = 'true'
        OR current_setting('app.current_role', true) = 'HQ_ADMIN'
        OR store_id::text = current_setting('app.current_store_id', true)
        OR EXISTS (
            SELECT 1 FROM knowledge_items ki
            WHERE ki.id = knowledge_chunks.knowledge_item_id
              AND ki.scope = 'GLOBAL'
        )
    );

DROP POLICY IF EXISTS knowledge_chunks_write_isolation ON knowledge_chunks;
DROP POLICY IF EXISTS knowledge_chunks_insert_isolation ON knowledge_chunks;
DROP POLICY IF EXISTS knowledge_chunks_update_isolation ON knowledge_chunks;
DROP POLICY IF EXISTS knowledge_chunks_delete_isolation ON knowledge_chunks;

CREATE POLICY knowledge_chunks_insert_isolation ON knowledge_chunks
    FOR INSERT WITH CHECK (
        current_setting('app.bypass_rls', true) = 'true'
        OR current_setting('app.current_role', true) = 'HQ_ADMIN'
        OR store_id::text = current_setting('app.current_store_id', true)
    );

CREATE POLICY knowledge_chunks_update_isolation ON knowledge_chunks
    FOR UPDATE USING (
        current_setting('app.bypass_rls', true) = 'true'
        OR current_setting('app.current_role', true) = 'HQ_ADMIN'
        OR store_id::text = current_setting('app.current_store_id', true)
    ) WITH CHECK (
        current_setting('app.bypass_rls', true) = 'true'
        OR current_setting('app.current_role', true) = 'HQ_ADMIN'
        OR store_id::text = current_setting('app.current_store_id', true)
    );

CREATE POLICY knowledge_chunks_delete_isolation ON knowledge_chunks
    FOR DELETE USING (
        current_setting('app.bypass_rls', true) = 'true'
        OR current_setting('app.current_role', true) = 'HQ_ADMIN'
        OR store_id::text = current_setting('app.current_store_id', true)
    );
