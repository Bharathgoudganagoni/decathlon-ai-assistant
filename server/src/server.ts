import { createApp } from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { disconnectDb } from './db/prisma';

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info('SportAssist AI backend server started', {
    port: env.PORT,
    env: env.NODE_ENV,
    aiModel: env.AI_MODEL,
    embeddingModel: env.EMBEDDING_MODEL
  });
});

async function shutdown(signal: string) {
  logger.info(`Received ${signal}, shutting down gracefully`);
  server.close(async () => {
    await disconnectDb();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
