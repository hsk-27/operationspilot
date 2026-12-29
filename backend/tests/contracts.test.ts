import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { z } from 'zod';
import type { Router } from 'express';
import { app } from '../src/app.js';
import { openApiSpec } from '../src/docs/openapi.js';
import { authRouter } from '../src/routes/auth.routes.js';
import { productRouter } from '../src/routes/product.routes.js';
import { orderRouter } from '../src/routes/order.routes.js';
import { aiRouter } from '../src/routes/ai.routes.js';
import { auditRouter } from '../src/routes/audit.routes.js';
import { documentExtractionOutputSchema } from '../src/validators/ai.validator.js';

const errorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    details: z.unknown().optional(),
  }),
});

interface StackLayer {
  route?: {
    path: string;
    methods: Record<string, boolean>;
  };
}

function collectMountedEndpoints(prefix: string, router: Router): Set<string> {
  const endpoints = new Set<string>();
  const stack = (router as unknown as { stack: StackLayer[] }).stack;

  for (const layer of stack) {
    if (!layer.route) continue;
    const rawPath = layer.route.path === '/' ? '' : layer.route.path;
    const openApiPath = `${prefix}${rawPath}`.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
    for (const [method, enabled] of Object.entries(layer.route.methods)) {
      if (enabled) {
        endpoints.add(`${method.toUpperCase()} ${openApiPath}`);
      }
    }
  }
  return endpoints;
}

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'head']);

function collectOpenApiEndpoints(): Set<string> {
  const endpoints = new Set<string>();
  for (const [routePath, pathItem] of Object.entries(openApiSpec.paths)) {
    if (!routePath.startsWith('/api/')) continue;
    for (const method of Object.keys(pathItem)) {
      if (HTTP_METHODS.has(method.toLowerCase())) {
        endpoints.add(`${method.toUpperCase()} ${routePath}`);
      }
    }
  }
  return endpoints;
}

describe('API & Schema Contract Parity (No Database Required)', () => {
  it('keeps mounted Express /api routes and OpenAPI spec in exact parity', () => {
    const mounted = new Set<string>([
      ...collectMountedEndpoints('/api/auth', authRouter),
      ...collectMountedEndpoints('/api/products', productRouter),
      ...collectMountedEndpoints('/api/orders', orderRouter),
      ...collectMountedEndpoints('/api/ai', aiRouter),
      ...collectMountedEndpoints('/api/audit-logs', auditRouter),
    ]);
    const documented = collectOpenApiEndpoints();

    const undocumented = Array.from(mounted).filter((e) => !documented.has(e)).sort();
    const phantom = Array.from(documented).filter((e) => !mounted.has(e)).sort();

    expect(undocumented).toEqual([]);
    expect(phantom).toEqual([]);
  });

  it('keeps OpenAPI DocumentExtraction properties aligned with Zod output schema', () => {
    const zodKeys = Object.keys(documentExtractionOutputSchema.shape).sort();
    const openApiKeys = Object.keys(openApiSpec.components.schemas.DocumentExtraction.properties)
      .filter((key) => zodKeys.includes(key))
      .sort();
    expect(openApiKeys).toEqual(zodKeys);
  });

  it('returns consistent JSON error envelopes for 404, validation 400, malformed JSON 400, and unauthenticated 401', async () => {
    const notFoundRes = await request(app).get('/api/does-not-exist');
    expect(notFoundRes.status).toBe(404);
    expect(errorEnvelopeSchema.parse(notFoundRes.body).error.code).toBe('NOT_FOUND');

    const validationRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'not-an-email', password: '' });
    expect(validationRes.status).toBe(400);
    expect(errorEnvelopeSchema.parse(validationRes.body).error.code).toBe('VALIDATION_ERROR');

    const badJsonRes = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{broken-json');
    expect(badJsonRes.status).toBe(400);
    expect(errorEnvelopeSchema.parse(badJsonRes.body).error.code).toBe('BAD_REQUEST');

    const unauthRes = await request(app).get('/api/products');
    expect(unauthRes.status).toBe(401);
    expect(errorEnvelopeSchema.parse(unauthRes.body).error.code).toBe('UNAUTHORIZED');

    const csrfRes = await request(app).post('/api/auth/refresh');
    expect(csrfRes.status).toBe(403);
    expect(errorEnvelopeSchema.parse(csrfRes.body).error.code).toBe('CSRF_REJECTED');

    const docsJsonRes = await request(app).get('/api/docs.json');
    expect(docsJsonRes.status).toBe(200);
    expect(docsJsonRes.headers['content-security-policy']).toContain("default-src 'none'");
    expect(notFoundRes.headers['content-security-policy']).toContain("default-src 'none'");
  });
});
