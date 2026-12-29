import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { openApiSpec } from './docs/openapi.js';
import { authRouter } from './routes/auth.routes.js';
import { productRouter } from './routes/product.routes.js';
import { orderRouter } from './routes/order.routes.js';
import { aiRouter } from './routes/ai.routes.js';
import { auditRouter } from './routes/audit.routes.js';
import { requestIdMiddleware } from './middleware/requestId.middleware.js';
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js';

async function checkDatabaseWithTimeout(timeoutMs = 2000): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Database healthcheck timeout')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const FAVICON_DATA_URI =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">' +
      '<rect width="64" height="64" rx="10" fill="#13191E"/>' +
      '<path d="M11 18H29V46H11V18ZM17 24V40H23V24H17Z" fill="#FFFFFF" fill-rule="evenodd"/>' +
      '<path d="M35 18H53V34H41V46H35V18ZM41 23.5V28.5H47V23.5H41Z" fill="#FFFFFF" fill-rule="evenodd"/>' +
      '<rect x="35" y="40" width="6" height="6" fill="#2AA8AE"/>' +
      '</svg>',
  );

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY_HOPS > 0) {
    // Match exact reverse-proxy hop count so req.ip cannot be spoofed via extra headers.
    app.set('trust proxy', env.TRUST_PROXY_HOPS);
  }

  app.use(requestIdMiddleware);

  const apiHelmet = helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  });
  const docsHelmet = helmet({
    // Swagger UI requires inline scripts/styles on /api/docs.
    contentSecurityPolicy: false,
  });
  app.use((req, res, next) => {
    if (req.path === '/api/docs' || req.path.startsWith('/api/docs/')) {
      docsHelmet(req, res, next);
      return;
    }
    apiHelmet(req, res, next);
  });

  app.use(
    cors({
      origin: (origin, callback) => {
        const allowWildcard =
          env.NODE_ENV !== 'production' && env.ALLOWED_ORIGINS.includes('*');
        if (!origin || allowWildcard || env.ALLOWED_ORIGINS.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-CSRF-Token', 'X-Request-Id'],
      exposedHeaders: ['Idempotency-Replayed', 'X-Request-Id'],
    }),
  );

  app.use(express.json({ limit: '1mb' }));

  app.get('/health', async (_req, res) => {
    try {
      await checkDatabaseWithTimeout(2000);
      res.status(200).json({
        status: 'ok',
        database: 'up',
        mockAiMode: env.GEMINI_MOCK_MODE,
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        status: 'degraded',
        database: 'down',
        mockAiMode: env.GEMINI_MOCK_MODE,
        timestamp: new Date().toISOString(),
      });
    }
  });

  app.get('/api/docs.json', (_req, res) => {
    res.status(200).json(openApiSpec);
  });
  app.use(
    '/api/docs',
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec, {
      customSiteTitle: 'OperationsPilot API Docs',
      customfavIcon: FAVICON_DATA_URI,
    }),
  );

  app.use('/api/auth', authRouter);
  app.use('/api/products', productRouter);
  app.use('/api/orders', orderRouter);
  app.use('/api/ai', aiRouter);
  app.use('/api/audit-logs', auditRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
