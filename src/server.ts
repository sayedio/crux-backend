import type { Server } from 'node:http';
import { createApp } from './app';
import { env, isVercel } from './config/env';
import { connectDb, disconnectDb } from './core/db/connection';
import { logger } from './core/logger';

const app = createApp();

/** Local / container mode: connect, listen, and shut down gracefully. */
async function start(): Promise<void> {
  await connectDb();
  const server: Server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'API listening');
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 35_000;
  server.keepAliveTimeout = 65_000;

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    const force = setTimeout(() => {
      logger.error('forced shutdown after 10s');
      process.exit(1);
    }, 10_000);
    force.unref();
    server.close(() => {
      void disconnectDb()
        .catch((err: unknown) => logger.error({ err }, 'error while disconnecting'))
        .finally(() => process.exit(0));
    });
    server.closeIdleConnections();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    logger.fatal({ err: reason }, 'unhandled rejection');
    process.exit(1);
  });
  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'uncaught exception');
    process.exit(1);
  });
}

// On Vercel the platform invokes the exported app per request; elsewhere we listen ourselves.
if (!isVercel) {
  start().catch((err: unknown) => {
    logger.fatal({ err }, 'failed to start');
    process.exit(1);
  });
}

export default app;
