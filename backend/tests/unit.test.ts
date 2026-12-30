import { describe, expect, it } from 'vitest';
import { OrderStatus } from '../src/generated/prisma/client.js';
import { canonicalJson, sha256Hex } from '../src/lib/crypto.js';
import { parseCookies, parseDurationToMs } from '../src/lib/cookies.js';
import { redactValue } from '../src/lib/logger.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
} from '../src/lib/jwt.js';
import { AppError } from '../src/lib/errors.js';
import { buildMockExtractionJson } from '../src/services/ai.service.js';
import { ALLOWED_ORDER_TRANSITIONS } from '../src/services/order.service.js';
import { extractTextFromUpload, parsePdfWithTimeout } from '../src/services/pdf.service.js';
import { isAllowedUploadDescriptor } from '../src/middleware/upload.middleware.js';
import { createRateLimiter } from '../src/middleware/rateLimit.middleware.js';
import { env } from '../src/config/env.js';
import type { Request, Response } from 'express';
import { createProductSchema } from '../src/validators/product.validator.js';
import { registerSchema } from '../src/validators/auth.validator.js';
import {
  createOrderSchema,
  idempotencyKeyHeaderSchema,
  updateOrderStatusSchema,
} from '../src/validators/order.validator.js';
import { documentExtractionOutputSchema } from '../src/validators/ai.validator.js';
import { buildMinimalPdfBuffer } from './helpers.js';

describe('Unit Tests (No Database Required)', () => {
  it('canonicalJson sorts object keys recursively and omits undefined properties', () => {
    const a = canonicalJson({ z: 1, a: { y: 2, x: undefined, b: 3 }, list: [1, undefined, { b: 1, a: 2 }] });
    const b = canonicalJson({ list: [1, undefined, { a: 2, b: 1 }], a: { b: 3, y: 2 }, z: 1 });
    expect(a).toBe(b);
    expect(a).toBe('{"a":{"b":3,"y":2},"list":[1,null,{"a":2,"b":1}],"z":1}');
    expect(sha256Hex(a)).toBe(sha256Hex(b));
  });

  it('JWT helpers enforce strict separation, issuer/audience, sid, and unique jti', () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    const sessionId = '22222222-2222-4222-8222-222222222222';
    const access = signAccessToken({
      userId,
      sessionId,
      email: 'a@b.com',
      role: 'ADMIN',
      tokenVersion: 2,
    });
    const refresh1 = signRefreshToken({ userId, sessionId, tokenVersion: 2 });
    const refresh2 = signRefreshToken({ userId, sessionId, tokenVersion: 2 });

    const decodedAccess = verifyAccessToken(access);
    expect(decodedAccess.role).toBe('ADMIN');
    expect(decodedAccess.sid).toBe(sessionId);

    const decodedRefresh1 = verifyRefreshToken(refresh1);
    const decodedRefresh2 = verifyRefreshToken(refresh2);
    expect(decodedRefresh1.sub).toBe(userId);
    expect(decodedRefresh1.sid).toBe(sessionId);
    expect(refresh1).not.toBe(refresh2);
    expect(decodedRefresh1.jti).not.toBe(decodedRefresh2.jti);
    expect(() => verifyAccessToken(refresh1)).toThrow(AppError);
    expect(() => verifyRefreshToken(access)).toThrow(AppError);
  });

  it('cookie parsing and duration helpers handle quoted values and edge cases', () => {
    const cookies = parseCookies('opspilot_refresh="abc=def=="; opspilot_csrf=tok%2B1; empty=');
    expect(cookies.get('opspilot_refresh')).toBe('abc=def==');
    expect(cookies.get('opspilot_csrf')).toBe('tok+1');
    expect(cookies.get('empty')).toBe('');
    expect(parseDurationToMs('15m')).toBe(900_000);
    expect(parseDurationToMs('7d')).toBe(604_800_000);
  });

  it('logger redacts nested sensitive fields without altering safe fields', () => {
    const redacted = redactValue({
      email: 'ops@example.com',
      password: 'plain-password',
      cookieSecure: true,
      cookie: 'opspilot_refresh=abc',
      nested: {
        refreshToken: 'secret-rt',
        csrfToken: 'secret-csrf',
        apiKey: 'AIza-secret',
        databaseUrl: 'postgresql://u:p@h/db',
        count: 3,
      },
      headers: [{ authorization: 'Bearer abc', safe: 'ok' }],
    }) as Record<string, unknown>;

    expect(redacted.email).toBe('ops@example.com');
    expect(redacted.password).toBe('[REDACTED]');
    expect(redacted.cookieSecure).toBe(true);
    expect(redacted.cookie).toBe('[REDACTED]');
    expect(redacted.nested).toEqual({
      refreshToken: '[REDACTED]',
      csrfToken: '[REDACTED]',
      apiKey: '[REDACTED]',
      databaseUrl: '[REDACTED]',
      count: 3,
    });
    expect(redacted.headers).toEqual([{ authorization: '[REDACTED]', safe: 'ok' }]);

    const scrubbedErr = redactValue(
      new Error(
        'Failed connecting to postgresql://opspilot:SuperSecret99@db:5432/app with Bearer abcdef1234567890 key AIzaSyD1234567890123456789012345 jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature12345',
      ),
    ) as { message: string };
    expect(scrubbedErr.message).not.toContain('SuperSecret99');
    expect(scrubbedErr.message).not.toContain('abcdef1234567890');
    expect(scrubbedErr.message).not.toContain('AIzaSyD1234567890123456789012345');
    expect(scrubbedErr.message).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(scrubbedErr.message).toContain('[REDACTED]@db:5432');
    expect(scrubbedErr.message).toContain('Bearer [REDACTED]');
    expect(scrubbedErr.message).toContain('[REDACTED_API_KEY]');
    expect(scrubbedErr.message).toContain('[REDACTED_JWT]');
  });

  it('parsePdfWithTimeout isolates parsing in a Worker thread and terminates on timeout', async () => {
    const valid = await parsePdfWithTimeout(buildMinimalPdfBuffer('Worker PDF OK 123'), 5_000);
    expect(valid.text).toContain('Worker PDF OK 123');

    await expect(
      parsePdfWithTimeout(buildMinimalPdfBuffer('Should timeout immediately'), 1),
    ).rejects.toThrow(/timeout/i);
  });

  it('buildMockExtractionJson extracts 3-part SKUs and ignores Subtotal in favor of Total Amount', () => {
    const raw = buildMockExtractionJson(
      [
        'Vendor: Meridian Precision Supply',
        'Invoice #: INV-2026-9912',
        'Expedited shipping requested',
        '- ACTU-LIN-04 Linear Actuator Qty: 2 $100.00',
        '- BEAR-CER-12 Ceramic Bearing Qty: 4 $25.00',
        'Subtotal: $300.00',
        'Total Amount: $320.00',
      ].join('\n'),
    );

    const parsed = documentExtractionOutputSchema.parse(JSON.parse(raw));
    expect(parsed.vendor).toBe('Meridian Precision Supply');
    expect(parsed.invoiceNumber).toBe('INV-2026-9912');
    expect(parsed.lineItems).toEqual([
      { sku: 'ACTU-LIN-04', qty: 2, unitPrice: 100 },
      { sku: 'BEAR-CER-12', qty: 4, unitPrice: 25 },
    ]);
    expect(parsed.totalAmount).toBe(320);
    expect(parsed.flags).toContain('EXPEDITED_SHIPPING_REQUESTED');
    expect(parsed.flags.some((f) => f.startsWith('TOTAL_MISMATCH:'))).toBe(true);
  });

  it('buildMockExtractionJson parses single-line flattened PDF text without misreading invoice # as SKU', () => {
    const raw = buildMockExtractionJson(
      'Vendor: PDF E2E Parts Invoice #: INV-E2E-PDF SKU-02 Qty: 1 $55.00 Total Amount: $55.00',
    );
    const parsed = documentExtractionOutputSchema.parse(JSON.parse(raw));
    expect(parsed.vendor).toBe('PDF E2E Parts');
    expect(parsed.invoiceNumber).toBe('INV-E2E-PDF');
    expect(parsed.lineItems).toEqual([{ sku: 'SKU-02', qty: 1, unitPrice: 55 }]);
    expect(parsed.totalAmount).toBe(55);
    expect(parsed.flags.some((f) => f.startsWith('TOTAL_MISMATCH:'))).toBe(false);
  });

  it('buildMockExtractionJson never fabricates missing vendor, invoice number, items, or totals', () => {
    const raw = buildMockExtractionJson('Random unstructured memo with no invoice fields at all.');
    const parsed = documentExtractionOutputSchema.parse(JSON.parse(raw));
    expect(parsed.vendor).toBeNull();
    expect(parsed.invoiceNumber).toBeNull();
    expect(parsed.lineItems).toEqual([]);
    expect(parsed.totalAmount).toBeNull();
    expect(parsed.flags).toEqual(
      expect.arrayContaining([
        'VENDOR_MISSING',
        'INVOICE_NUMBER_MISSING',
        'NO_LINE_ITEMS_FOUND',
        'TOTAL_AMOUNT_MISSING',
      ]),
    );
  });

  it('Zod validators enforce domain invariants cleanly', () => {
    expect(
      createProductSchema.safeParse({
        sku: 'actu-01',
        name: 'Actuator',
        unitPriceCents: 1000,
        stock: 5,
      }).success,
    ).toBe(true);
    expect(
      createProductSchema.safeParse({
        sku: '!',
        name: 'X',
        unitPriceCents: 0,
        stock: -1,
      }).success,
    ).toBe(false);

    expect(idempotencyKeyHeaderSchema.safeParse('ord-12345678').success).toBe(true);
    expect(idempotencyKeyHeaderSchema.safeParse('short').success).toBe(false);
    expect(idempotencyKeyHeaderSchema.safeParse('bad key with spaces').success).toBe(false);

    expect(createOrderSchema.safeParse({ items: [] }).success).toBe(false);
    expect(updateOrderStatusSchema.safeParse({ status: 'PENDING' }).success).toBe(false);
    expect(updateOrderStatusSchema.safeParse({ status: 'FULFILLED' }).success).toBe(true);

    expect(
      registerSchema.safeParse({
        name: 'Long Password User',
        email: 'long@example.com',
        password: 'a'.repeat(73),
      }).success,
    ).toBe(false);
    expect(
      registerSchema.safeParse({
        name: 'Emoji Password User',
        email: 'emoji@example.com',
        password: '🔒'.repeat(19),
      }).success,
    ).toBe(false);
  });

  it('buildMockExtractionJson ignores Sub Total and trailing unit counts when parsing totals', () => {
    const subTotalOnly = documentExtractionOutputSchema.parse(
      JSON.parse(
        buildMockExtractionJson(
          'Vendor: Acme\nInvoice #: INV-10\nACTU-01 Qty: 2 $50.00\nSub Total: $100.00',
        ),
      ),
    );
    expect(subTotalOnly.totalAmount).toBeNull();
    expect(subTotalOnly.flags).toContain('TOTAL_AMOUNT_MISSING');

    const withTrailingCounts = documentExtractionOutputSchema.parse(
      JSON.parse(
        buildMockExtractionJson(
          'Vendor: Acme\nInvoice #: INV-11\nACTU-01 Qty: 2 $50.00\nTotal Amount: $100.00\nTotal 3\nTotal: 2 pcs',
        ),
      ),
    );
    expect(withTrailingCounts.totalAmount).toBe(100);
    expect(withTrailingCounts.flags.some((f) => f.startsWith('TOTAL_MISMATCH:'))).toBe(false);
  });

  it('order status transition map keeps FULFILLED and CANCELLED terminal', () => {
    expect(ALLOWED_ORDER_TRANSITIONS[OrderStatus.PENDING]).toEqual([
      OrderStatus.CONFIRMED,
      OrderStatus.CANCELLED,
    ]);
    expect(ALLOWED_ORDER_TRANSITIONS[OrderStatus.CONFIRMED]).toEqual([
      OrderStatus.FULFILLED,
      OrderStatus.CANCELLED,
    ]);
    expect(ALLOWED_ORDER_TRANSITIONS[OrderStatus.FULFILLED]).toEqual([]);
    expect(ALLOWED_ORDER_TRANSITIONS[OrderStatus.CANCELLED]).toEqual([]);
  });

  it('isAllowedUploadDescriptor enforces strict extension-to-MIME pairing', () => {
    expect(isAllowedUploadDescriptor('invoice.pdf', 'application/pdf')).toBe(true);
    expect(isAllowedUploadDescriptor('po.txt', 'text/plain; charset=utf-8')).toBe(true);
    expect(isAllowedUploadDescriptor('invoice.pdf', 'image/png')).toBe(false);
    expect(isAllowedUploadDescriptor('invoice.txt', 'application/pdf')).toBe(false);
    expect(isAllowedUploadDescriptor('payload.exe', 'application/pdf')).toBe(false);
    expect(isAllowedUploadDescriptor('no-extension', 'text/plain')).toBe(true);
  });

  it('extractTextFromUpload validates PDF magic bytes, UTF-8 text, null bytes, and valid PDF text', async () => {
    const fakePdf = {
      originalname: 'not-really.pdf',
      mimetype: 'application/pdf',
      buffer: Buffer.from('plain text masquerading as pdf'),
    } as Express.Multer.File;
    await expect(extractTextFromUpload(fakePdf)).rejects.toMatchObject({
      statusCode: 400,
      code: 'BAD_REQUEST',
    });

    const binaryTxt = {
      originalname: 'binary.txt',
      mimetype: 'text/plain',
      buffer: Buffer.from([0x61, 0x00, 0x62, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a]),
    } as Express.Multer.File;
    await expect(extractTextFromUpload(binaryTxt)).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining('null bytes'),
    });

    const invalidUtf8 = {
      originalname: 'bad-utf8.txt',
      mimetype: 'text/plain',
      buffer: Buffer.from([0xff, 0xfe, 0xfd, 0x61, 0x62, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68]),
    } as Express.Multer.File;
    await expect(extractTextFromUpload(invalidUtf8)).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining('UTF-8'),
    });

    const tinyTxt = {
      originalname: 'tiny.txt',
      mimetype: 'text/plain',
      buffer: Buffer.from('short'),
    } as Express.Multer.File;
    await expect(extractTextFromUpload(tinyTxt)).rejects.toMatchObject({
      statusCode: 400,
      code: 'BAD_REQUEST',
    });

    const emptyTxt = {
      originalname: 'empty.txt',
      mimetype: 'text/plain',
      buffer: Buffer.alloc(0),
    } as Express.Multer.File;
    await expect(extractTextFromUpload(emptyTxt)).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining('empty'),
    });

    const validPdf = {
      originalname: '../../path/inv.pdf',
      mimetype: 'application/pdf',
      buffer: buildMinimalPdfBuffer('Vendor: Acme Parts Invoice #: INV-9001'),
    } as Express.Multer.File;
    const extracted = await extractTextFromUpload(validPdf);
    expect(extracted.fileName).toBe('inv.pdf');
    expect(extracted.mimeType).toBe('application/pdf');
    expect(extracted.text).toContain('INV-9001');
    expect(extracted.truncated).toBe(false);
  });

  it('createRateLimiter enforces sliding window limit outside NODE_ENV=test', () => {
    const mutableEnv = env as { NODE_ENV: 'development' | 'test' | 'production' };
    const originalEnv = mutableEnv.NODE_ENV;
    mutableEnv.NODE_ENV = 'development';

    try {
      const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 2, keyPrefix: 'unit' });
      const headers = new Map<string, string>();
      const req = { ip: '127.0.0.99', socket: { remoteAddress: '127.0.0.99' } } as Request;
      const res = {
        setHeader(name: string, value: string) {
          headers.set(name, value);
          return this;
        },
      } as unknown as Response;

      let nextCalls = 0;
      const next = () => {
        nextCalls += 1;
      };

      limiter(req, res, next);
      limiter(req, res, next);
      expect(nextCalls).toBe(2);

      expect(() => limiter(req, res, next)).toThrow(AppError);
      expect(headers.get('RateLimit-Remaining')).toBe('0');
      expect(Number(headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
    } finally {
      mutableEnv.NODE_ENV = originalEnv;
    }
  });
});
