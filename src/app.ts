import express, { type Express, type RequestHandler } from 'express';
import { toNodeHandler } from 'better-auth/node';

import type { Auth } from './config/auth';
import { env } from './config/env';
import { corsMiddleware } from './middlewares/cors';
import { errorHandler } from './middlewares/errorHandler';
import { notFound } from './middlewares/notFound';
import { createVerifyToken } from './middlewares/verifyToken';
import { createAdminRouter } from './modules/admin/admin.route';
import { createAiRouter } from './modules/ai/ai.route';
import { createBatchRouter } from './modules/batch/batch.route';
import { createCropRouter } from './modules/crop/crop.route';
import { createOperatorRouter } from './modules/operator/operator.route';
import { createOrderRouter } from './modules/order/order.route';
import { createPaymentRouter } from './modules/payment/payment.route';
import { createUserRouter } from './modules/user/user.route';

export function createApp(auth: Auth): Express {
  const app = express();

  if (env.TRUST_PROXY === '1') {
    // Trust a single reverse proxy hop (deployment). Do not trust all proxies.
    app.set('trust proxy', 1);
  }

  app.disable('x-powered-by');
  app.use(corsMiddleware);

  // BetterAuth handler must be mounted before express.json() so it can read the raw request body.
  app.all('/api/auth/*', (req, res) => {
    void toNodeHandler(auth)(req, res);
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));

  const healthCheck: RequestHandler = (_req, res) => {
    res.status(200).json({
      success: true,
      status: 'ok',
      uptime: Number(process.uptime().toFixed(2)),
      timestamp: new Date().toISOString(),
    });
  };

  const verifyToken = createVerifyToken(auth);

  app.get('/api/health', healthCheck);
  app.use('/api/admin', createAdminRouter(verifyToken));
  app.use('/api/ai', createAiRouter(verifyToken));
  app.use('/api/crops', createCropRouter(verifyToken));
  app.use('/api/batches', createBatchRouter(verifyToken));
  app.use('/api/orders', createOrderRouter(verifyToken));
  app.use('/api/operator', createOperatorRouter(verifyToken));
  app.use('/api/payment', createPaymentRouter(verifyToken));
  app.use('/api/payments', createPaymentRouter(verifyToken));
  app.use('/api/users', createUserRouter(verifyToken));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
