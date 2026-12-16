# SportAssist AI — REST API Documentation

Base URL (local): `http://localhost:4000/api`

All authenticated routes require `Authorization: Bearer <accessToken>` unless noted.

## Health
- `GET /api/health` — Database connectivity and active AI/embedding model configuration.

## Authentication (`/api/auth`)
- `POST /api/auth/login` — Body: `{ email, password }`. Returns `{ accessToken, refreshToken, user }` and sets `httpOnly` refresh cookie.
- `POST /api/auth/refresh` — Body: `{ refreshToken? }` (or cookie). Rotates refresh token and returns new `{ accessToken, refreshToken, user }`.
- `POST /api/auth/logout` — Revokes active refresh session and clears cookie.
- `GET /api/auth/me` — Returns current authenticated user profile and store info.
- `POST /api/auth/change-password` — Body: `{ currentPassword, newPassword }`.

## Public Customer Chat (`/api/public`)
- `GET /api/public/stores/:slug` — Public store details, timezone, and live `openStatus` (including `nextOpeningLabel` when closed).
- `POST /api/public/chat/:slug/start` — Body: `{ name, email }`. Finds/creates store-scoped customer and opens a conversation.
- `GET /api/public/chat/:slug/conversations/:conversationId/messages?customerId=<uuid>` — Loads message history.
- `POST /api/public/chat/:slug/message` — Body: `{ conversationId, customerId, message }`. Runs deterministic order/safety checks + store-isolated RAG + saves messages and pending questions if needed.

## Stores (`/api/stores`)
- `GET /api/stores/mine` — Authenticated user's own store details.
- `GET /api/stores` (`HQ_ADMIN`) — List all retail stores with counts and chat links.
- `GET /api/stores/:id` (`HQ_ADMIN`) — Single store details.
- `POST /api/stores` (`HQ_ADMIN`) — Create retail store (`name`, `slug`, `city`, `address`, `timezone`, `openingHours`).
- `PATCH /api/stores/:id` (`HQ_ADMIN`) — Update retail store details or `isActive`.
- `PATCH /api/stores/:id/status` (`HQ_ADMIN`) — Activate/deactivate retail store.

## Store Managers (`/api/users`) — `HQ_ADMIN` only
- `GET /api/users` — List store managers (optional `?storeId=`).
- `POST /api/users` — Create store manager (`storeId`, `name`, `email`, `password`).
- `PATCH /api/users/:id` — Update store manager, reassign store, reset password, or activate/deactivate.

## Knowledge Management (`/api/knowledge`)
HQ Admin manages `GLOBAL` knowledge; Store Manager manages `STORE` knowledge.
- `GET /api/knowledge` — Query params: `type` (`TEXT|PDF|PRICE_LIST`), `isActive` (`true|false`), `search`, `includeGlobal` (`true|false` for Store Manager).
- `GET /api/knowledge/:id` — Detailed item view with chunks and `priceListEntries`.
- `POST /api/knowledge/text` — Body: `{ title, content, isActive? }`.
- `POST /api/knowledge/pdf` — `multipart/form-data` (`file` PDF, `title?`, `isActive?`).
- `POST /api/knowledge/price-list` — Either `multipart/form-data` (`file` CSV/JSON, `title?`) or JSON `{ title, entries: [...] }`.
- `PATCH /api/knowledge/:id` — Update `title`, `content`, or `isActive` (re-embeds chunks when text changes).
- `DELETE /api/knowledge/:id` — Deletes knowledge item, vector chunks, price entries, and stored binary.

## Conversations (`/api/conversations`) — `STORE_MANAGER` only
- `GET /api/conversations` — List conversations for authenticated manager's store.
- `GET /api/conversations/:id` — Full transcript with customer, AI metadata, feedback, and pending questions.
- `PATCH /api/conversations/:id/status` — Body: `{ status: 'OPEN' | 'CLOSED' }`.

## Pending Questions (`/api/pending`) — `STORE_MANAGER` only
- `GET /api/pending` — Oldest-first list (optional `?status=PENDING|ANSWERED|CLOSED`).
- `POST /api/pending/:id/answer` — Body: `{ answer }`. Saves answer, adds `MANAGER` message, emails customer, and logs in `email_logs`.
- `POST /api/pending/:id/retry-email` — Retries failed email without duplicating already-sent emails.
- `POST /api/pending/:id/add-to-knowledge` — One-click conversion of question + answer into store `TEXT` knowledge.

## Feedback & Lessons (`/api/feedback`, `/api/lessons`) — `STORE_MANAGER` only
- `GET /api/feedback` — List Good/Bad feedback (`?rating=GOOD|BAD`).
- `GET /api/feedback/messages` — List recent AI messages for review.
- `POST /api/feedback` — Body: `{ messageId, rating: 'GOOD' | 'BAD', correction?, createLesson? }`.
- `GET /api/lessons` — List store-specific lessons.
- `POST /api/lessons` — Create lesson from `BAD` feedback (`sourceFeedbackId`, `question?`, `correctedAnswer`).
- `PATCH /api/lessons/:id` — Edit or activate/deactivate lesson.
- `DELETE /api/lessons/:id` — Delete lesson.
- `POST /api/lessons/:id/retest` — "Ask this question again" comparison (`previousAiAnswer`, `correctedLessonAnswer`, `updatedAnswer`).

## Analytics (`/api/analytics`)
- `GET /api/analytics/hq` (`HQ_ADMIN`) — Cross-store summary, store comparison, weekly questions per store, weekly Good/Bad feedback, top 5 unanswered questions.
- `GET /api/analytics/hq/stores/:storeId` (`HQ_ADMIN`) — Detailed analytics and top unanswered questions for a specific retail store.
- `GET /api/analytics/store` (`STORE_MANAGER`) — Store summary, knowledge stats, daily activity.

## Store Settings (`/api/store-settings`) — `STORE_MANAGER` only
- `GET /api/store-settings` — Store profile, weekly hours, exceptions, live `currentStatus`.
- `PATCH /api/store-settings` — Update `name`, `address`, `city`, `timezone`, `openingHours`.
- `POST /api/store-settings/exceptions` — Upsert holiday closure or special hours for `exceptionDate` (`YYYY-MM-DD`).
- `DELETE /api/store-settings/exceptions/:id` — Remove exception.

## Audit Logs (`/api/audit-logs`)
- `GET /api/audit-logs` — HQ Admin sees platform logs (optional `?storeId=`); Store Manager sees own store logs.
