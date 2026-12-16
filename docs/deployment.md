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
3. Copy the pooled/direct PostgreSQL connection string (`DATABASE_URL`).
4. Run migrations from `server/`:
   ```bash
   cd server
   npx prisma migrate deploy
   ```
5. Provision the Head Office record and initial `HQ_ADMIN` safely using environment variables (never commit secrets):
   ```bash
   SEED_HQ_ADMIN_EMAIL="admin@yourdomain.com" SEED_HQ_ADMIN_PASSWORD="your-strong-password" npm run seed
   ```

---

## 3. Backend Deployment (Render)
You can deploy using the included `render.yaml` blueprint or manually:
- **Root Directory**: `server`
- **Build Command**: `npm install && npx prisma generate && npm run build`
- **Start Command**: `npx prisma migrate deploy && npm run start`
- **Health Check Path**: `/api/health`

Required Render Environment Variables:
- `NODE_ENV=production`
- `PORT=4000`
- `DATABASE_URL=<neon-or-supabase-connection-string>`
- `FRONTEND_URL=https://your-app.vercel.app`
- `BACKEND_URL=https://your-api.onrender.com`
- `JWT_SECRET=<random-64-char-secret>`
- `JWT_REFRESH_SECRET=<random-64-char-secret>`
- `AI_PROVIDER=gemini`
- `GEMINI_API_KEY=<your-gemini-api-key>`
- `AI_MODEL=gemini-3.5-flash`
- `EMBEDDING_MODEL=gemini-embedding-001`
- `EMBEDDING_DIMENSIONS=768`
- `EMAIL_PROVIDER=resend`
- `RESEND_API_KEY=<your-resend-api-key>`
- `EMAIL_FROM="SportAssist Support <support@yourdomain.com>"`
- `FILE_STORAGE_PROVIDER=local` (Note: for persistent multi-instance PDF storage on Render, attach a persistent disk mounted at `/var/data/uploads` and set `FILE_STORAGE_LOCAL_DIR=/var/data/uploads`, or configure S3 storage).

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
