import { createApp } from './app';
import { buildAuth } from './config/auth';
import { connectDB } from './config/db';
import { env } from './config/env';

async function startServer(): Promise<void> {
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required to start the server.');
  }

  await connectDB(env.MONGODB_URI);

  const auth = buildAuth();
  const app = createApp(auth);

  app.listen(env.PORT, () => {
    console.info(`[server] KrishiHaat API listening on port ${env.PORT}`);
  });
}

startServer().catch((error: unknown) => {
  console.error('[server] Failed to start:', error instanceof Error ? error.message : 'Unknown error');
  process.exitCode = 1;
});
