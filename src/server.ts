import { createApp } from './app';
import { connectDB } from './config/db';
import { env } from './config/env';

async function startServer(): Promise<void> {
  const app = createApp();

  if (env.MONGODB_URI) {
    await connectDB(env.MONGODB_URI);
  } else {
    console.warn('[db] MONGODB_URI is not set; database connection is skipped in Phase 1.');
  }

  app.listen(env.PORT, () => {
    console.info(`[server] KrishiHaat API listening on port ${env.PORT}`);
  });
}

startServer().catch((error: unknown) => {
  console.error('[server] Failed to start:', error instanceof Error ? error.message : 'Unknown error');
  process.exitCode = 1;
});
