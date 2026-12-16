# SportAssist AI — System Architecture

## 1. Architectural Style
SportAssist AI uses a **modular monolith** architecture:
- **Frontend (`client/`)**: React 19, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query, React Hook Form, and Zod.
- **Backend (`server/`)**: Node.js, Express.js, TypeScript, Prisma ORM + `pg` raw SQL for `pgvector`, Zod validation, Argon2id/bcrypt password hashing, JWT access + refresh tokens.
- **Database**: PostgreSQL 19 with `pgvector 1.0.0` (`VECTOR(768)` HNSW indexes).

## 2. Multi-Tenant Data Isolation
Every retail store is a tenant identified by `stores.id` (`is_system_record = FALSE`). Head Office is a single internal system record (`is_system_record = TRUE`, `slug = 'head-office'`).

Defense-in-depth layers:
1. **Authentication context**: `requireAuth` verifies the JWT and queries PostgreSQL for the authoritative `user` and `store` records (`isActive`, `role`, `storeId`). Client-supplied `storeId` values are never trusted for `STORE_MANAGER` authorization.
2. **Composite Foreign Keys**: Tenant tables (`knowledge_chunks`, `price_list_entries`, `conversations`, `messages`, `pending_questions`, `answer_feedback`, `lessons`, `email_logs`, `audit_logs`, `refresh_tokens`) enforce `(child_fk, store_id) -> (parent_id, store_id)`.
3. **Database Triggers**: `users_store_role_check`, `knowledge_scope_check`, `answer_feedback_permission_check`, and `lesson_creation_check` enforce role and store ownership inside PostgreSQL.
4. **Row Level Security (RLS)**: `withTenantTransaction` sets `app.current_store_id` and `app.current_role` transaction-locally, backed by PostgreSQL RLS policies on store-owned tables.

## 3. AI & RAG Pipeline
- **Chat Model**: Google Gemini (`gemini-3.5-flash`, configurable via `AI_MODEL`).
- **Embedding Model**: Google `gemini-embedding-001` with `outputDimensionality: 768` and L2 normalization, matching PostgreSQL `VECTOR(768)` columns and HNSW cosine similarity indexes (`vector_cosine_ops`).
- **Retrieval Precedence**:
  1. Active store-specific `lessons` (`store_id = currentStoreId`).
  2. Active store-specific `price_list_entries` (non-expired) and `knowledge_chunks` (`scope = 'STORE'`).
  3. Active Head Office `price_list_entries` and `knowledge_chunks` (`scope = 'GLOBAL'`).
- **Prompt Injection Defense**: Retrieved text and customer input are strictly separated from system instructions inside `<UNTRUSTED_KNOWLEDGE_CONTEXT>`.
- **Deterministic Backend Flows**:
  - **Order Questions**: Backend detects order status queries and requires an order number before creating a `pending_questions` row (`question_type = 'ORDER'`).
  - **Medical/Injury Guard**: Refuses medical or injury treatment advice deterministically.
  - **Closed Store Awareness**: Timezone-aware evaluation against `stores.opening_hours` and `store_hours_exceptions` reports closed status and next opening time.
  - **Insufficient Evidence Fallback**: Always creates a `PENDING` question and returns `"Thank you! The store will reply to you soon by email."`.
