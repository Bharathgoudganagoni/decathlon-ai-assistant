# SportAssist AI — Deployment Guide

## 1. Production Architecture
- **Frontend**: Vercel (`client/`)
- **Backend**: Render Web Service (`server/`)
- **Database**: Neon or Supabase PostgreSQL with `pgvector` enabled (`CREATE EXTENSION IF NOT EXISTS vector;`)
- **Email**: Resend (verified sending domain)
- **AI**: Google Gemini API (`GEMINI_API_KEY`)

---

## 2. Database Setup (Neon or Supabase)
1. Create a PostgreSQL 16+ project on **Neon** or **Supabase**.
2. Enable `pgvector` in the SQL editor:
   ```sql
   CREATE EXTENSION IF NOT EXISTS vector;
   ```
3. Copy both PostgreSQL connection strings:
   - **`DATABASE_URL`**: Must use the **Neon pooled** (`-pooler`) endpoint for application runtime queries (recommended query params: `?sslmode=require&pgbouncer=true&connect_timeout=15`).
   - **`DIRECT_URL`**: Must use the **Neon direct** (non-`-pooler`) endpoint for Prisma migrations (`prisma migrate deploy`).
4. Run migrations from `server/`:
   ```bash
   cd server
   npx prisma migrate deploy
   ```
5. Provision **only** the Head Office system record and initial `HQ_ADMIN` safely using `bootstrap:hq` (with a 12+ character password via temporary process environment variables; never commit secrets or demo data):
   ```bash
   cd server
   npm run bootstrap:hq
   ```
   *(Requires `DATABASE_URL`, `DIRECT_URL`, `HQ_ADMIN_NAME`, `HQ_ADMIN_EMAIL`, and `HQ_ADMIN_PASSWORD` in the child process environment.)*

---

## 3. Backend Deployment (Render)
You can deploy using the included `render.yaml` blueprint or manually:
- **Root Directory**: `server`
- **Build Command**: `npm install --include=dev && npx prisma generate && npm run build`  
  *(Includes `devDependencies` such as `prisma` and `typescript` even when `NODE_ENV=production` is set.)*
- **Start Command**: `npx prisma migrate deploy && npm run start`
- **Health Check Path**: `/api/health`

### Required Production Environment Variables
- `NODE_ENV=production`
- `DATABASE_URL=<neon-pooled-connection-string>` (Neon `-pooler` host)
- `DIRECT_URL=<neon-direct-connection-string>` (Neon direct non-pooler host)
- `JWT_SECRET=<random-64-char-secret>` (must not contain `dev-only`)
- `JWT_REFRESH_SECRET=<random-64-char-secret>` (must not contain `dev-only`)
- `FRONTEND_URL=https://your-app.vercel.app` (exact Vercel origin, **no trailing slash**, used for CORS and store chat links)
- `BACKEND_URL=https://your-api.onrender.com`
- `GEMINI_API_KEY=<your-gemini-api-key>`
- `RESEND_API_KEY=<your-resend-api-key>` (required when `NODE_ENV=production` and `EMAIL_PROVIDER=resend`)
- `EMAIL_FROM="SportAssist Support <support@yourdomain.com>"` (must use a Resend-verified sender domain)

### Defaulted / Optional Environment Variables
- `PORT` (injected automatically by Render; defaults to `4000` locally)
- `AI_PROVIDER=gemini`
- `AI_MODEL=gemini-3.5-flash`
- `EMBEDDING_MODEL=gemini-embedding-001`
- `EMBEDDING_DIMENSIONS=768`
- `RAG_SIMILARITY_THRESHOLD=0.55`
- `RAG_LESSON_SIMILARITY_THRESHOLD=0.62`
- `JWT_ACCESS_EXPIRES_IN=15m`, `JWT_REFRESH_EXPIRES_IN=7d`
- `EMAIL_PROVIDER=resend` (or `smtp` with `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`)
- `FILE_STORAGE_PROVIDER=local`
- `FILE_STORAGE_LOCAL_DIR=./uploads`
- `MAX_UPLOAD_FILE_SIZE_MB=10`

### Uploaded File Persistence on Render
Render containers use an ephemeral filesystem that resets on every deploy or restart. If you keep `FILE_STORAGE_PROVIDER=local` for uploaded PDFs and price lists, attach a **Render Persistent Disk** (for example mounted at `/var/data/uploads`) and set `FILE_STORAGE_LOCAL_DIR=/var/data/uploads`. Otherwise, uploaded binary files will be lost when the container restarts.

---

## 4. Frontend Deployment (Vercel)
1. Import the GitHub repository into **Vercel**.
2. Set **Root Directory** to `client`.
3. Framework Preset: **Vite**.
4. Build Command: `npm run build`.
5. Output Directory: `dist`.
6. Set Environment Variable:
   - `VITE_API_BASE_URL=https://your-api.onrender.com`
7. `client/vercel.json` is already configured with SPA rewrites so `/chat/:slug`, `/hq/*`, and `/store/*` routes load cleanly on refresh.
