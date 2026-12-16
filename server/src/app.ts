import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env';
import { prisma } from './db/prisma';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import analyticsRoutes from './modules/analytics/analytics.routes';
import auditRoutes from './modules/audit/audit.routes';
import authRoutes from './modules/auth/auth.routes';
import chatRoutes from './modules/chat/chat.routes';
import conversationsRoutes from './modules/conversations/conversations.routes';
import customersRoutes from './modules/customers/customers.routes';
import feedbackRoutes from './modules/feedback/feedback.routes';
import knowledgeRoutes from './modules/knowledge/knowledge.routes';
import lessonsRoutes from './modules/lessons/lessons.routes';
import pendingRoutes from './modules/pending/pending.routes';
import storeSettingsRoutes from './modules/store-settings/storeSettings.routes';
import storesRoutes from './modules/stores/stores.routes';
import usersRoutes from './modules/users/users.routes';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: env.FRONTEND_URL,
      credentials: true
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(cookieParser());

  // Basic rate limits (relaxed in test environment)
  if (env.NODE_ENV !== 'test') {
    const authLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 60,
      standardHeaders: true,
      legacyHeaders: false
    });
    const publicChatLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 40,
      standardHeaders: true,
      legacyHeaders: false
    });
    app.use('/api/auth', authLimiter);
    app.use('/api/public', publicChatLimiter);
  }

  app.get('/api/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({
        status: 'ok',
        service: 'sportassist-api',
        database: 'connected',
        aiModel: env.AI_MODEL,
        embeddingModel: env.EMBEDDING_MODEL,
        embeddingDimensions: env.EMBEDDING_DIMENSIONS
      });
    } catch {
      res.status(503).json({
        status: 'degraded',
        service: 'sportassist-api',
        database: 'disconnected'
      });
    }
  });

  // Public Customer Chat routes
  app.use('/api/public', chatRoutes);

  // Authenticated SaaS routes
  app.use('/api/auth', authRoutes);
  app.use('/api/stores', storesRoutes);
  app.use('/api/users', usersRoutes);
  app.use('/api/customers', customersRoutes);
  app.use('/api/knowledge', knowledgeRoutes);
  app.use('/api/conversations', conversationsRoutes);
  app.use('/api/pending', pendingRoutes);
  app.use('/api/feedback', feedbackRoutes);
  app.use('/api/lessons', lessonsRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/store-settings', storeSettingsRoutes);
  app.use('/api/audit-logs', auditRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
