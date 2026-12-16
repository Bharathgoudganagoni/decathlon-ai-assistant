-- SportAssist AI: Initial Database Migration

CREATE EXTENSION IF NOT EXISTS vector;

-- 1. STORES
CREATE TABLE stores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(150) NOT NULL,
    slug VARCHAR(150) NOT NULL UNIQUE,
    address TEXT,
    city VARCHAR(100),
    timezone VARCHAR(100) NOT NULL,
    opening_hours JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_system_record BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX one_head_office_only
ON stores (is_system_record)
WHERE is_system_record = TRUE;

-- 2. USERS
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id),
    name VARCHAR(150) NOT NULL,
    email VARCHAR(255) NOT NULL,
    password_hash TEXT NOT NULL,
    role VARCHAR(30) NOT NULL
        CHECK (role IN ('HQ_ADMIN', 'STORE_MANAGER')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, store_id)
);

CREATE UNIQUE INDEX users_email_unique
ON users (LOWER(email));

-- 3. CUSTOMERS
CREATE TABLE customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id),
    name VARCHAR(150) NOT NULL,
    email VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, store_id)
);

CREATE UNIQUE INDEX customers_store_email_unique
ON customers (store_id, LOWER(email));

-- 4. KNOWLEDGE ITEMS
CREATE TABLE knowledge_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id),
    title VARCHAR(255) NOT NULL,
    type VARCHAR(30) NOT NULL
        CHECK (type IN ('TEXT', 'PDF', 'PRICE_LIST')),
    scope VARCHAR(20) NOT NULL
        CHECK (scope IN ('STORE', 'GLOBAL')),
    content TEXT,
    file_path TEXT,
    original_filename VARCHAR(255),
    mime_type VARCHAR(100),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, store_id)
);

-- 5. KNOWLEDGE CHUNKS
CREATE TABLE knowledge_chunks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id),
    knowledge_item_id UUID NOT NULL,
    chunk_text TEXT NOT NULL,
    embedding VECTOR(768) NOT NULL,
    chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, knowledge_item_id, chunk_index),
    FOREIGN KEY (knowledge_item_id, store_id)
        REFERENCES knowledge_items(id, store_id)
        ON DELETE CASCADE
);

-- 6. PRICE LIST ENTRIES
CREATE TABLE price_list_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id),
    knowledge_item_id UUID NOT NULL,
    product_name VARCHAR(255) NOT NULL,
    sku VARCHAR(100),
    price NUMERIC(12,2) NOT NULL CHECK (price >= 0),
    currency VARCHAR(3) NOT NULL,
    valid_from TIMESTAMPTZ,
    valid_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (
        valid_until IS NULL OR valid_from IS NULL
        OR valid_until > valid_from
    ),
    FOREIGN KEY (knowledge_item_id, store_id)
        REFERENCES knowledge_items(id, store_id)
        ON DELETE CASCADE
);

-- Indexes for initial tables
CREATE INDEX knowledge_items_store_scope_idx
ON knowledge_items (store_id, scope, is_active);

CREATE INDEX knowledge_chunks_store_item_idx
ON knowledge_chunks (store_id, knowledge_item_id);

CREATE INDEX knowledge_chunks_embedding_idx
ON knowledge_chunks USING hnsw (embedding vector_cosine_ops);

CREATE INDEX price_list_store_sku_idx
ON price_list_entries (store_id, sku);

-- 7. CONVERSATIONS
CREATE TABLE conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id),
    customer_id UUID NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN', 'CLOSED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, store_id),
    FOREIGN KEY (customer_id, store_id)
        REFERENCES customers(id, store_id)
);

-- 8. MESSAGES
CREATE TABLE messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id),
    conversation_id UUID NOT NULL,
    sender_type VARCHAR(20) NOT NULL
        CHECK (sender_type IN ('CUSTOMER', 'AI', 'MANAGER')),
    content TEXT NOT NULL,
    metadata JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, store_id),
    FOREIGN KEY (conversation_id, store_id)
        REFERENCES conversations(id, store_id)
);

-- 9. PENDING QUESTIONS
CREATE TABLE pending_questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id),
    conversation_id UUID NOT NULL,
    customer_id UUID NOT NULL,
    question TEXT NOT NULL,
    question_type VARCHAR(20) NOT NULL DEFAULT 'GENERAL'
        CHECK (question_type IN ('GENERAL', 'ORDER')),
    order_number VARCHAR(100),
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'ANSWERED', 'CLOSED')),
    manager_answer TEXT,
    answered_by UUID,
    answered_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, store_id),
    CHECK (question_type <> 'ORDER' OR order_number IS NOT NULL),
    FOREIGN KEY (conversation_id, store_id)
        REFERENCES conversations(id, store_id),
    FOREIGN KEY (customer_id, store_id)
        REFERENCES customers(id, store_id),
    FOREIGN KEY (answered_by, store_id)
        REFERENCES users(id, store_id)
);

-- 10. ANSWER FEEDBACK
CREATE TABLE answer_feedback (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id),
    message_id UUID NOT NULL,
    rating VARCHAR(10) NOT NULL
        CHECK (rating IN ('GOOD', 'BAD')),
    correction TEXT,
    reviewed_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, store_id),
    FOREIGN KEY (message_id, store_id)
        REFERENCES messages(id, store_id),
    FOREIGN KEY (reviewed_by, store_id)
        REFERENCES users(id, store_id)
);

-- 11. LESSONS
CREATE TABLE lessons (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id),
    source_feedback_id UUID NOT NULL,
    question TEXT NOT NULL,
    corrected_answer TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (source_feedback_id, store_id)
        REFERENCES answer_feedback(id, store_id),
    FOREIGN KEY (created_by, store_id)
        REFERENCES users(id, store_id)
);

-- 12. EMAIL LOGS
CREATE TABLE email_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id),
    pending_question_id UUID NOT NULL,
    recipient_email VARCHAR(255) NOT NULL,
    subject VARCHAR(255) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'SENT', 'FAILED')),
    provider_message_id VARCHAR(255),
    error_message TEXT,
    accepted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (pending_question_id, store_id)
        REFERENCES pending_questions(id, store_id)
);

-- 13. AUDIT LOGS
CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id),
    user_id UUID,
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(100) NOT NULL,
    entity_id UUID,
    details JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (user_id, store_id)
        REFERENCES users(id, store_id)
);

-- 14. STORE HOURS EXCEPTIONS
CREATE TABLE store_hours_exceptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id),
    exception_date DATE NOT NULL,
    is_closed BOOLEAN NOT NULL DEFAULT FALSE,
    opening_hours JSONB,
    reason VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, exception_date)
);

-- QUERY PERFORMANCE INDEXES
CREATE INDEX conversations_store_created_idx
ON conversations(store_id, created_at);

CREATE INDEX messages_conversation_created_idx
ON messages(store_id, conversation_id, created_at);

CREATE INDEX pending_questions_store_status_created_idx
ON pending_questions(store_id, status, created_at);

CREATE INDEX feedback_store_rating_idx
ON answer_feedback(store_id, rating);

CREATE INDEX lessons_store_active_idx
ON lessons(store_id, is_active);

CREATE INDEX email_logs_store_status_idx
ON email_logs(store_id, status, created_at);

CREATE INDEX audit_logs_store_created_idx
ON audit_logs(store_id, created_at);


-- FINAL DATA INTEGRITY RULES

-- 1. HQ administrators must belong to Head Office.
CREATE OR REPLACE FUNCTION validate_user_store_role()
RETURNS TRIGGER AS $$
DECLARE
    system_store BOOLEAN;
BEGIN
    SELECT is_system_record INTO system_store
    FROM stores WHERE id = NEW.store_id;

    IF (NEW.role = 'HQ_ADMIN' AND system_store IS DISTINCT FROM TRUE)
       OR (NEW.role = 'STORE_MANAGER' AND system_store IS DISTINCT FROM FALSE) THEN
        RAISE EXCEPTION 'User role does not match store ownership';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_store_role_check
BEFORE INSERT OR UPDATE ON users
FOR EACH ROW EXECUTE FUNCTION validate_user_store_role();


-- 2. Global knowledge must belong to Head Office.
CREATE OR REPLACE FUNCTION validate_knowledge_scope()
RETURNS TRIGGER AS $$
DECLARE
    system_store BOOLEAN;
BEGIN
    SELECT is_system_record INTO system_store
    FROM stores WHERE id = NEW.store_id;

    IF (NEW.scope = 'GLOBAL' AND system_store IS DISTINCT FROM TRUE)
       OR (NEW.scope = 'STORE' AND system_store IS DISTINCT FROM FALSE) THEN
        RAISE EXCEPTION 'Knowledge scope does not match store ownership';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER knowledge_scope_check
BEFORE INSERT OR UPDATE ON knowledge_items
FOR EACH ROW EXECUTE FUNCTION validate_knowledge_scope();


-- 3. Knowledge creator must belong to the same store.
ALTER TABLE knowledge_items
ADD CONSTRAINT knowledge_creator_store_fk
FOREIGN KEY (created_by, store_id)
REFERENCES users(id, store_id);


-- 4. Feedback can only review AI messages.
CREATE OR REPLACE FUNCTION validate_answer_feedback()
RETURNS TRIGGER AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM messages
        WHERE id = NEW.message_id
          AND store_id = NEW.store_id
          AND sender_type = 'AI'
    ) THEN
        RAISE EXCEPTION 'Feedback can only reference an AI message';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM users
        WHERE id = NEW.reviewed_by
          AND store_id = NEW.store_id
          AND role = 'STORE_MANAGER'
    ) THEN
        RAISE EXCEPTION 'Only the store manager can review feedback';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER answer_feedback_permission_check
BEFORE INSERT OR UPDATE ON answer_feedback
FOR EACH ROW EXECUTE FUNCTION validate_answer_feedback();


-- 5. Lessons must originate from bad feedback.
CREATE OR REPLACE FUNCTION validate_lesson_creation()
RETURNS TRIGGER AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM answer_feedback
        WHERE id = NEW.source_feedback_id
          AND store_id = NEW.store_id
          AND rating = 'BAD'
    ) THEN
        RAISE EXCEPTION 'Lessons must originate from BAD feedback';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM users
        WHERE id = NEW.created_by
          AND store_id = NEW.store_id
          AND role = 'STORE_MANAGER'
    ) THEN
        RAISE EXCEPTION 'Only the store manager can create lessons';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER lesson_creation_check
BEFORE INSERT OR UPDATE ON lessons
FOR EACH ROW EXECUTE FUNCTION validate_lesson_creation();