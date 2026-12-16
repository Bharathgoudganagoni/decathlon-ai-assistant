# SportAssist AI — Multi-Store Customer Support Platform

SportAssist AI is a multi-store AI customer support SaaS platform inspired by sports retail operations. Each store has its own manager portal, isolated knowledge base, customer conversations, pending questions, feedback, lessons, timezone-aware opening hours, and unique public customer chat URL. Head Office manages global knowledge, retail stores, store managers, and cross-store analytics.

## Features

- **Multi-Tenant Security**: Store-aware JWT authentication + refresh token rotation, server-side tenant resolution, composite foreign keys, PostgreSQL triggers, and PostgreSQL Row Level Security (RLS).
- **Head Office Portal (`/hq`)**: Cross-store analytics dashboard, weekly store activity and Good/Bad feedback charts, Top 5 unanswered questions, store CRUD with unique chat URLs, store manager provisioning, global knowledge management, and audit logs.
- **Store Manager Portal (`/store`)**: Store KPIs, Customer Conversations viewer, Knowledge Base (Text, PDF extraction + binary storage, CSV/JSON/manual Price Lists), oldest-first Pending Questions with Resend/SMTP email delivery + retry + one-click "Add to knowledge", Good/Bad Feedback, Store-Specific Lessons with "Ask this question again" comparison, and Store Settings (weekly hours + holiday overrides).
- **Public Customer Chat (`/chat/:slug`)**: Mobile-respon ve chat supporting English and Hindi, store open/closed status with next opening time, deterministic order-number collection flow, medical/injury safety refusal, and exact fallback (`"Thank you! The store will reply to you soon by email."`) creating a pending question.
- **RAG Pipeline**: Retrieval priority `Active Store Lessons` -> `Active Store Knowledge & Non-Expired Prices` -> `Active Global Head Office Knowledge`, powered by PostgreSQL 19 + `pgvector 1.0.0` (`VECTOR(768)`) and Google Gemini (`gemini-3.5-flash` + `gemini-embedding-001`).

## Architecture & Technology Stack

- **Frontend (`client/`)**: React 19, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query, React Hook Form, Zod, Lucide Icons.
- **Backend (`server/`)**: Node.js, Express.js, TypeScript, Prisma ORM + `pg` raw SQL for `pgvector`, Zod, Argon2id/bcrypt, JWT, Multer, `pdf-parse`, `csv-parse`, Resend + Nodemailer.
- **Database**: PostgreSQL 19 with `pgvector 1.0.0`.
- **Testing**: Vitest, Supertest, React Testing Library.

See also:
- [docs/architecture.md](docs/architecture.md)
- [docs/database-schema.md](docs/database-schema.md)
- [docs/api-documentation.md](docs/api-documentation.md)
- [docs/deployment.md](docs/deployment.md)

## Folder Structure

```text
decathlon-ai-assistant/
├── client/                  # React + Vite + Tailwind frontend
├── server/                  # Express + TypeScript + Prisma backend
│   ├── prisma/
│   │   ├── migrations/
│   │   │   ├── 001_initial_schema/
│   │   │   └── 002_workflow_enhancements/
│   │   ├── schema.prisma
│   │   └── seed.ts
│   ├── src/
│   │   ├── config/
│   │   ├── db/
│   │   ├── middleware/
│   │   ├── modules/
│   │   └── utils/
│   └── tests/
├── docs/
├── .env.example
├── .gitignore
├── package.json
└── render.yaml
```

## Local Setup & Commands

1. **Install dependencies**:
   ```powershell
   npm install
   npm --prefix server install
   npm --prefix client install
   ```
2. **Configure environment variables**:
   Copy `.env.example` to `.env` at the project root (or `server/.env`) and set your local `DATABASE_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `GEMINI_API_KEY`, and `RESEND_API_KEY`.
   (To provision initial demo accounts via `seed.ts`, also set `SEED_HQ_ADMIN_EMAIL`, `SEED_HQ_ADMIN_PASSWORD`, `SEED_TEST_MANAGER_EMAIL`, and `SEED_TEST_MANAGER_PASSWORD` in `.env`.)
3. **Database migrations & Prisma client**:
   Because `001_initial_schema` was already executed on `sportassist_ai`, mark `001_initial_schema` as applied if Prisma migrate history is not yet initialized, then deploy `002_workflow_enhancements`:
   ```powershell
   cd server
   npx prisma generate
   npx prisma migrate resolve --applied 001_initial_schema
   npx prisma migrate deploy
   ```
4. **Seed Head Office & Demo Store**:
   ```powershell
   npm run seed
   ```
5. **Run Development Servers** (from project root):
   ```powershell
   npm run dev
   ```
   - Frontend: `http://localhost:5173`
   - Backend API: `http://localhost:4000`
6. **Run Automated Tests**:
   ```powershell
   npm test
   ```

## Author

**Bharath Goud**  
GitHub: https://github.com/Bharathgoudganagoni
