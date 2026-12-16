# SportAssist AI — Database Schema

## 1. Database Overview

| Setting | Value |
|---|---|
| Database | PostgreSQL |
| Database Version | PostgreSQL 19 |
| Vector Extension | pgvector 1.0.0 |
| Database Name | sportassist_ai |
| Primary Key | UUID |
| Tenant Isolation | Store-based + RLS |
| Embedding Dimension | 768 (`gemini-embedding-001` via `outputDimensionality: 768`) |

All application data is stored in PostgreSQL. Every store-owned record must be associated with a valid `store_id`.

PDF files and other uploaded binaries will use object storage. Their metadata and extracted content will be stored in PostgreSQL.

## 2. Stores

**Table: `stores`**

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| name | VARCHAR(150) | NOT NULL |
| slug | VARCHAR(150) | NOT NULL, UNIQUE |
| address | TEXT | NULL |
| city | VARCHAR(100) | NULL |
| timezone | VARCHAR(100) | NOT NULL |
| opening_hours | JSONB | NOT NULL |
| is_system_record | BOOLEAN | NOT NULL DEFAULT FALSE |
| is_active | BOOLEAN | NOT NULL DEFAULT TRUE |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |
| updated_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |

Rules:
- Normal retail stores have `is_system_record = FALSE`.
- One internal Head Office record has `is_system_record = TRUE`.
- Only one Head Office record is allowed.
- Reserve the slug `head-office` for the internal record.
- The Head Office record is not customer-facing.
- Store opening hours must support multiple opening periods and closed days.
- Store timezone uses an IANA timezone identifier.

## 3. Users

**Table: `users`**

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| store_id | UUID | NOT NULL, FK → stores.id |
| name | VARCHAR(150) | NOT NULL |
| email | VARCHAR(255) | NOT NULL |
| password_hash | TEXT | NOT NULL |
| role | VARCHAR(30) | NOT NULL |
| is_active | BOOLEAN | NOT NULL DEFAULT TRUE |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |
| updated_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |

Allowed roles:
- `HQ_ADMIN`
- `STORE_MANAGER`

Rules:
- HQ administrators belong to the Head Office system record.
- Store managers belong to a normal retail store.
- User email must be unique case-insensitively across the platform.
- Passwords must be securely hashed.
- Plain-text passwords must never be stored.

## 4. Customers

**Table: `customers`**

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| store_id | UUID | NOT NULL, FK → stores.id |
| name | VARCHAR(150) | NOT NULL |
| email | VARCHAR(255) | NOT NULL |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |
| updated_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |

Rules:
- A customer belongs to a particular store.
- The same email can be used at different stores.
- Email must be unique case-insensitively within one store.

## 5. Knowledge Items

**Table: `knowledge_items`**

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| store_id | UUID | NOT NULL, FK → stores.id |
| title | VARCHAR(255) | NOT NULL |
| type | VARCHAR(30) | NOT NULL |
| scope | VARCHAR(20) | NOT NULL |
| content | TEXT | NULL |
| file_path | TEXT | NULL |
| original_filename | VARCHAR(255) | NULL |
| mime_type | VARCHAR(100) | NULL |
| is_active | BOOLEAN | NOT NULL DEFAULT TRUE |
| created_by | UUID | NULL, FK → users.id |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |
| updated_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |

Allowed types:
- `TEXT`
- `PDF`
- `PRICE_LIST`

Allowed scopes:
- `STORE`
- `GLOBAL`

Rules:
- Store knowledge belongs to its retail store.
- Global knowledge belongs to the Head Office system record.
- Store-specific knowledge takes precedence over global knowledge.
- A knowledge item can be activated, deactivated, edited, or deleted.
- File binaries are stored outside PostgreSQL; `file_path` stores their storage reference.
- Extracted text is stored in PostgreSQL and divided into chunks.
- Scope and store ownership must be validated by database constraints or triggers.

## 6. Knowledge Chunks

**Table: `knowledge_chunks`**

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| store_id | UUID | NOT NULL, FK → stores.id |
| knowledge_item_id | UUID | NOT NULL |
| chunk_text | TEXT | NOT NULL |
| embedding | VECTOR(768) | NOT NULL |
| chunk_index | INTEGER | NOT NULL |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |

Rules:
- Every chunk belongs to one knowledge item.
- Chunk and parent knowledge item must have the same `store_id`.
- Deleting a knowledge item deletes its chunks.
- Embedding dimensions must match the selected embedding model.
- Create a vector index for semantic similarity searches.

## 7. Price List Entries

**Table: `price_list_entries`**

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| store_id | UUID | NOT NULL, FK → stores.id |
| knowledge_item_id | UUID | NOT NULL |
| product_name | VARCHAR(255) | NOT NULL |
| sku | VARCHAR(100) | NULL |
| price | NUMERIC(12,2) | NOT NULL |
| currency | VARCHAR(3) | NOT NULL |
| valid_from | TIMESTAMPTZ | NULL |
| valid_until | TIMESTAMPTZ | NULL |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |
| updated_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |

Rules:
- Every entry belongs to a price-list knowledge item.
- Price must be zero or greater.
- Validity end must be later than validity start.
- Store ownership must match the parent knowledge item.
- The AI must not invent prices.
- Expired prices must not be presented as current.
- Stock availability must not be claimed without an inventory integration.

## 8. Conversations

**Table: `conversations`**

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| store_id | UUID | NOT NULL, FK → stores.id |
| customer_id | UUID | NOT NULL |
| status | VARCHAR(20) | NOT NULL DEFAULT 'OPEN' |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |
| updated_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |

Allowed statuses:
- `OPEN`
- `CLOSED`

Rules:
- Every conversation belongs to one store.
- Customer and conversation must belong to the same store.
- Conversations must preserve their associated message history.

## 9. Messages

**Table: `messages`**

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| store_id | UUID | NOT NULL, FK → stores.id |
| conversation_id | UUID | NOT NULL |
| sender_type | VARCHAR(20) | NOT NULL |
| content | TEXT | NOT NULL |
| metadata | JSONB | NULL |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |

Allowed sender types:
- `CUSTOMER`
- `AI`
- `MANAGER`

Rules:
- Every message belongs to a conversation.
- Message and conversation must have the same `store_id`.
- Message history must be retained for support and feedback.
- Metadata may contain retrieval references and AI response information.

## 10. Pending Questions

**Table: `pending_questions`**

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| store_id | UUID | NOT NULL, FK → stores.id |
| conversation_id | UUID | NOT NULL |
| customer_id | UUID | NOT NULL |
| question | TEXT | NOT NULL |
| question_type | VARCHAR(20) | NOT NULL DEFAULT 'GENERAL' |
| order_number | VARCHAR(100) | NULL |
| status | VARCHAR(20) | NOT NULL DEFAULT 'PENDING' |
| manager_answer | TEXT | NULL |
| answered_by | UUID | NULL, FK → users.id |
| answered_at | TIMESTAMPTZ | NULL |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |
| updated_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |

Allowed question types:
- `GENERAL`
- `ORDER`

Allowed statuses:
- `PENDING`
- `ANSWERED`
- `CLOSED`

Rules:
- Customer, conversation, and pending question must belong to the same store.
- Order-related questions require an order number before submission.
- Questions must be displayed oldest first.
- Manager answers must be saved before sending customer emails.
- The customer must receive the answer by email.
- A manager must be able to add the answer to knowledge with one action.

## 11. Answer Feedback

**Table: `answer_feedback`**

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| store_id | UUID | NOT NULL, FK → stores.id |
| message_id | UUID | NOT NULL |
| rating | VARCHAR(10) | NOT NULL |
| correction | TEXT | NULL |
| reviewed_by | UUID | NOT NULL, FK → users.id |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |

Allowed ratings:
- `GOOD`
- `BAD`

Rules:
- Feedback must reference a message belonging to the same store.
- Only authorized store managers can review store answers.
- Bad feedback must support a manager-provided correction.
- A corrected answer can be converted into a lesson.

## 12. Lessons

**Table: `lessons`**

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| store_id | UUID | NOT NULL, FK → stores.id |
| source_feedback_id | UUID | NOT NULL |
| question | TEXT | NOT NULL |
| corrected_answer | TEXT | NOT NULL |
| is_active | BOOLEAN | NOT NULL DEFAULT TRUE |
| created_by | UUID | NOT NULL, FK → users.id |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |
| updated_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |

Rules:
- Lessons belong to one retail store.
- Source feedback must belong to the same store.
- Lessons must never be shared between stores.
- Active lessons are searched before regular knowledge.
- Managers can activate, deactivate, edit, and delete lessons.
- The system must support asking the original question again and comparing the previous and corrected answers.

## 13. Email Logs

**Table: `email_logs`**

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| store_id | UUID | NOT NULL, FK → stores.id |
| pending_question_id | UUID | NOT NULL |
| recipient_email | VARCHAR(255) | NOT NULL |
| subject | VARCHAR(255) | NOT NULL |
| status | VARCHAR(20) | NOT NULL DEFAULT 'PENDING' |
| provider_message_id | VARCHAR(255) | NULL |
| error_message | TEXT | NULL |
| accepted_at | TIMESTAMPTZ | NULL |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |

Allowed statuses:
- `PENDING`
- `SENT`
- `FAILED`

Rules:
- Every email log belongs to a pending question from the same store.
- Email failures must be recorded.
- `SENT` means the email provider accepted the message, not necessarily that it reached the customer's inbox.
- Failed emails must be retryable.

## 14. Audit Logs

**Table: `audit_logs`**

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| store_id | UUID | NOT NULL, FK → stores.id |
| user_id | UUID | NULL, FK → users.id |
| action | VARCHAR(100) | NOT NULL |
| entity_type | VARCHAR(100) | NOT NULL |
| entity_id | UUID | NULL |
| details | JSONB | NULL |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |

Rules:
- Every audit record belongs to a store or the Head Office system record.
- User and audit record must belong to the same store.
- `user_id` may be NULL for automated system actions.
- Record important create, update, delete, login, and administrative actions.

## 15. Store Opening Exceptions

**Table: `store_hours_exceptions`**

| Column | Type | Constraints |
|---|---|---|
| id | UUID | PRIMARY KEY |
| store_id | UUID | NOT NULL, FK → stores.id |
| exception_date | DATE | NOT NULL |
| is_closed | BOOLEAN | NOT NULL DEFAULT FALSE |
| opening_hours | JSONB | NULL |
| reason | VARCHAR(255) | NULL |
| created_at | TIMESTAMPTZ | NOT NULL DEFAULT NOW() |

Rules:
- Each exception belongs to one store.
- A store can have only one exception record per date.
- Exceptions override regular weekly opening hours.
- The chat system must use the store timezone to determine whether the store is open.
- If closed, the AI must provide the next opening time when available.

## 16. Relationships

| Parent | Child | Relationship |
|---|---|---|
| stores | users | One-to-many |
| stores | customers | One-to-many |
| stores | knowledge_items | One-to-many |
| knowledge_items | knowledge_chunks | One-to-many |
| knowledge_items | price_list_entries | One-to-many |
| stores | conversations | One-to-many |
| customers | conversations | One-to-many |
| conversations | messages | One-to-many |
| conversations | pending_questions | One-to-many |
| customers | pending_questions | One-to-many |
| messages | answer_feedback | One-to-many |
| answer_feedback | lessons | One-to-many |
| pending_questions | email_logs | One-to-many |
| stores | audit_logs | One-to-many |
| stores | store_hours_exceptions | One-to-many |

## 17. Tenant Ownership Strategy

### Head Office

- Create one internal Head Office record in `stores`.
- Set `is_system_record = TRUE`.
- Only one such record is allowed.
- HQ administrators belong to this record.
- It is not available as a customer-facing store.

### Retail Stores

- Each retail store has its own record.
- Set `is_system_record = FALSE`.
- Each store has its own managers, customers, conversations, knowledge, pending questions, and lessons.

### Global Knowledge

- Global knowledge belongs to Head Office.
- Store knowledge belongs to its corresponding retail store.
- Every knowledge chunk inherits its parent knowledge item's store ID.
- Global knowledge is available to all retail stores through controlled retrieval.

## 18. Knowledge Retrieval Priority

When a customer asks a question:

1. Search active lessons belonging to the current store.
2. Search active knowledge belonging to the current store.
3. Search active global knowledge belonging to Head Office.
4. Use only relevant and supported information.
5. If the information is insufficient, create a pending question.

Rules:
- Never retrieve another retail store's private knowledge.
- Store-specific knowledge takes precedence over global knowledge.
- The AI must not invent prices, discounts, stock, delivery promises, or policies.
- The AI must not provide injury or medical advice.
- Answer in the same language as the customer's question, supporting English and Hindi.
- If the store is closed, communicate its status and next opening time.
- Accept questions even when the store is closed.
- Order-related questions must collect the order number before creating a pending question.
- If the answer is unavailable, respond exactly:

  "Thank you! The store will reply to you soon by email."

## 19. Database Constraints and Indexes

### Required Constraints

- Primary keys on every table.
- Foreign keys for every relationship.
- Composite foreign keys to ensure related records share the same `store_id`.
- Unique store slug.
- Unique Head Office system record.
- Case-insensitive unique user email.
- Case-insensitive unique customer email within each store.
- Valid role, scope, type, status, and rating CHECK constraints.
- Non-negative price constraint.
- Valid price-list date range.
- Order number required for order-related pending questions.
- Unique `(store_id, knowledge_item_id, chunk_index)` for knowledge chunks.
- Unique `(store_id, exception_date)` for opening exceptions.

### Required Indexes

- `users(store_id)`
- Case-insensitive index on `users(email)`
- `customers(store_id)`
- Case-insensitive unique index on `customers(store_id, email)`
- `knowledge_items(store_id, scope, is_active)`
- `knowledge_chunks(store_id, knowledge_item_id)`
- Vector similarity index on `knowledge_chunks.embedding`
- `price_list_entries(store_id, sku)`
- `conversations(store_id, created_at)`
- `messages(store_id, conversation_id, created_at)`
- `pending_questions(store_id, status, created_at)`
- `answer_feedback(store_id, rating)`
- `lessons(store_id, is_active)`
- `email_logs(store_id, status, created_at)`
- `audit_logs(store_id, created_at)`
- `store_hours_exceptions(store_id, exception_date)`

## 20. Data Integrity and Security Rules

- Use transactions for operations involving multiple related records.
- Use composite foreign keys to enforce tenant consistency.
- Use PostgreSQL Row Level Security where appropriate.
- Backend authorization must verify the authenticated user's store.
- Never trust a client-provided `store_id` for authorization.
- HQ administrators have explicit global administrative permissions.
- Store managers can only access their own store.
- Uploaded documents must be treated as untrusted content, not system instructions.
- Validate uploaded file types and sizes.
- Store secrets in environment variables.
- Never commit credentials or API keys to GitHub.
- Use soft deletion or appropriate audit-preserving deletion rules for important records.
- Automatically update `updated_at` when a record changes.
- Use database migrations to track schema changes.

## 21. Confirmed Implementation Decisions

1. **Embedding model & dimensions**: `gemini-embedding-001` with `outputDimensionality: 768` and L2 normalization, matching `VECTOR(768)` in `knowledge_chunks` and `lessons`.
2. **AI chat model**: `gemini-3.5-flash` (centralized via `AI_MODEL` in `server/src/config/env.ts`).
3. **Object storage**: Pluggable `FileStorageProvider` defaulting to local disk (`FILE_STORAGE_PROVIDER=local`) with S3-ready configuration.
4. **PostgreSQL hosting**: Local PostgreSQL 19 + `pgvector 1.0.0` in development; Neon or Supabase PostgreSQL in production.
5. **Email provider**: Resend (`RESEND_API_KEY`) with SMTP fallback (`nodemailer`) and `email_logs` tracking.

## 22. Database Completion Checklist

- [x] PostgreSQL installed and running.
- [x] Project database created.
- [x] pgvector installed and enabled.
- [x] Multi-store ownership strategy documented.
- [x] Core tables documented.
- [x] Knowledge and price-list tables documented.
- [x] Pending questions and feedback documented.
- [x] Store-specific lessons documented.
- [x] Head Office global knowledge documented.
- [x] Relationships and constraints documented.
- [x] Indexes and security rules documented.
- [x] Final AI and embedding models confirmed (`gemini-3.5-flash`, `gemini-embedding-001` @ 768 dims).
- [x] SQL migrations created (`001_initial_schema` + `002_workflow_enhancements`).
- [x] Database tables created.
- [x] Database constraints, indexes, and tenant isolation integration tests verified against live DB.

**Database documentation status: Complete.**