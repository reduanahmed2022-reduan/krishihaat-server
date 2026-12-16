import express, { type Express, type RequestHandler } from 'express';

import { corsMiddleware } from './middlewares/cors';
import { errorHandler } from './middlewares/errorHandler';
import { notFound } from './middlewares/notFound';

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(corsMiddleware);
  app.use(express.json({ limit: '1mb' }));

  const healthCheck: RequestHandler = (_req, res) => {
    res.status(200).json({
      success: true,
      status: 'ok',
      uptime: Number(process.uptime().toFixed(2)),
      timestamp: new Date().toISOString(),
    });
  };

  app.get('/api/health', healthCheck);
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
