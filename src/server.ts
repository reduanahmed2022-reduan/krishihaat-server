import type { Server } from 'node:http';

import { createApp } from './app';
import { buildAuth } from './config/auth';
import { connectDB, disconnectDB } from './config/db';
import { env } from './config/env';
import { createGracefulShutdown } from './utils/gracefulShutdown';

async function startServer(): Promise<void> {
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required to start the server.');
  }

  await connectDB(env.MONGODB_URI);

  const auth = buildAuth();
  const app = createApp(auth);

  const server: Server = app.listen(env.PORT, () => {
    console.info(`[server] KrishiHaat API listening on port ${env.PORT}`);
  });

  const shutdown = createGracefulShutdown({
    server,
    disconnect: disconnectDB,
    exit: (code) => process.exit(code),
    log: (message, meta) => {
      if (meta) {
        console.info(message, meta);
      } else {
        console.info(message);
      }
    },
  });

  server.on('error', (error: Error) => {
    console.error('[server] HTTP server error:', error.message);
    void shutdown('server error', 1);
  });

  // createGracefulShutdown is idempotent, so repeated signals are safe.
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

startServer().catch(async (error: unknown) => {
  console.error('[server] Failed to start:', error instanceof Error ? error.message : 'Unknown error');
  try {
    // Release a Mongo connection that may have opened before the failure.
    await disconnectDB();
  } catch (cleanupError: unknown) {
    console.error(
      '[server] Startup cleanup failed:',
      cleanupError instanceof Error ? cleanupError.message : 'Unknown error',
    );
  }
  process.exit(1);
});
