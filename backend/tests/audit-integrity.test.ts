import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Role } from '../src/generated/prisma/client.js';
import { app } from '../src/app.js';
import { disconnectPrisma, prisma } from '../src/lib/prisma.js';
import { auditRepository } from '../src/repositories/audit.repository.js';
import { auditService } from '../src/services/audit.service.js';
import { createUserWithToken, resetDatabase } from './helpers.js';

describe('Audit Log Integrity: Hash Chain, Concurrency, Redaction & Append-Only Trigger', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await disconnectPrisma();
  });

  it('maintains contiguous sequence numbers and valid SHA-256 chain under concurrent appends', async () => {
    const { user } = await createUserWithToken({
      email: 'chain-writer@test.local',
      role: Role.ADMIN,
    });

    await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        auditRepository.create({
          actorId: user.id,
          actorEmail: user.email,
          action: 'CONCURRENT_TEST_EVENT',
          entityType: 'Test',
          entityId: `entity-${idx}`,
          metadata: {
            index: idx,
            password: 'should-never-be-stored',
            nested: { apiKey: 'AIza-secret-should-redact', safe: 'ok' },
          },
        }),
      ),
    );

    const rows = await prisma.auditLog.findMany({ orderBy: { sequenceNumber: 'asc' } });
    expect(rows).toHaveLength(10);
    expect(rows.map((r) => r.sequenceNumber.toString())).toEqual([
      '1', '2', '3', '4', '5', '6', '7', '8', '9', '10',
    ]);

    for (const row of rows) {
      const meta = row.metadata as {
        password: string;
        nested: { apiKey: string; safe: string };
      };
      expect(meta.password).toBe('[REDACTED]');
      expect(meta.nested.apiKey).toBe('[REDACTED]');
      expect(meta.nested.safe).toBe('ok');
    }

    const result = await auditService.verifyChain();
    expect(result.valid).toBe(true);
    expect(result.totalEvents).toBe(10);
  });

  it('blocks normal UPDATE and DELETE statements via PostgreSQL trigger (ERRCODE 55000)', async () => {
    const { user } = await createUserWithToken({
      email: 'trigger@test.local',
      role: Role.ADMIN,
    });

    const entry = await auditRepository.create({
      actorId: user.id,
      actorEmail: user.email,
      action: 'TRIGGER_TEST',
      entityType: 'Test',
      entityId: 't-1',
      metadata: { intact: true },
    });

    await expect(
      prisma.$executeRaw`UPDATE "AuditLog" SET action = 'FORGED' WHERE id = ${entry.id}::uuid`,
    ).rejects.toThrow(/append-only/i);

    await expect(
      prisma.$executeRaw`DELETE FROM "AuditLog" WHERE id = ${entry.id}::uuid`,
    ).rejects.toThrow(/append-only/i);
  });

  it('detects content tampering and deleted sequence gaps via verifyChain and HTTP endpoint', async () => {
    const { user, accessToken } = await createUserWithToken({
      email: 'tamper-admin@test.local',
      role: Role.ADMIN,
    });

    const entries = [];
    for (let i = 0; i < 3; i++) {
      entries.push(
        await auditRepository.create({
          actorId: user.id,
          actorEmail: user.email,
          action: 'CHAIN_ITEM',
          entityType: 'Order',
          entityId: `ord-${i}`,
          metadata: { step: i },
        }),
      );
    }

    // Temporarily disable trigger ONLY in disposable test DB to simulate a compromised DB owner.
    const targetId = entries[1]?.id ?? '';
    await prisma.$executeRawUnsafe(`ALTER TABLE "AuditLog" DISABLE TRIGGER "audit_log_no_update_delete"`);
    try {
      await prisma.$executeRaw`
        UPDATE "AuditLog"
        SET metadata = '{"step":999}'::jsonb
        WHERE id = ${targetId}::uuid
      `;

      const httpCheck = await request(app)
        .get('/api/audit-logs/verify')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(httpCheck.status).toBe(409);
      expect(httpCheck.body.valid).toBe(false);
      expect(httpCheck.body.brokenAtSequence).toBe('2');
      expect(httpCheck.body.reason).toContain('Event hash mismatch');

      // Deleting row #2 leaves a sequence gap (1 -> 3).
      await prisma.$executeRaw`DELETE FROM "AuditLog" WHERE id = ${targetId}::uuid`;
      const gapCheck = await auditService.verifyChain();
      expect(gapCheck.valid).toBe(false);
      expect(gapCheck.brokenAtSequence).toBe('3');
      expect(gapCheck.reason).toContain('Sequence gap');
    } finally {
      await prisma.$executeRawUnsafe(`ALTER TABLE "AuditLog" ENABLE TRIGGER "audit_log_no_update_delete"`);
    }
  });

  it('rechains empty DB as a safe idempotent no-op', async () => {
    const result = await auditService.rechainLegacyHistory();
    expect(result.rechained).toBe(false);
    expect(result.totalEvents).toBe(0);
    const verified = await auditService.verifyChain();
    expect(verified.valid).toBe(true);
    expect(verified.totalEvents).toBe(0);
  });

  it('rechains legacy migrated rows and preserves mixed post-migration canonical history', async () => {
    const { user } = await createUserWithToken({
      email: 'legacy-rechain@test.local',
      role: Role.ADMIN,
    });

    // Seed two pre-hardening rows using the exact backfill formula from 20261223000000_hardening.
    await prisma.$executeRaw`
      INSERT INTO "AuditLog" (
        "id", "actorId", "actorEmail", "action", "entityType", "entityId", "metadata",
        "sequenceNumber", "prevHash", "eventHash", "createdAt"
      )
      SELECT
        u.id,
        ${user.id}::uuid,
        ${user.email}::text,
        u.action,
        'Product',
        u.entity_id,
        u.metadata,
        u.seq,
        REPEAT('0', 64),
        encode(
          sha256(
            convert_to(
              CONCAT_WS('|', 'migrated', u.seq::text, u.id::text, ${user.email}::text, u.action, 'Product', u.entity_id),
              'UTF8'
            )
          ),
          'hex'
        ),
        u.created_at
      FROM (VALUES
        ('11111111-1111-4111-8111-111111111111'::uuid, 'LEGACY_PRODUCT_CREATED', 'prod-1', '{"sku":"LEG-01"}'::jsonb, 1::bigint, '2026-12-21T00:00:00.000Z'::timestamptz),
        ('22222222-2222-4222-8222-222222222222'::uuid, 'LEGACY_STOCK_ADJUSTED', 'prod-1', '{"delta":5}'::jsonb, 2::bigint, '2026-12-21T01:00:00.000Z'::timestamptz)
      ) AS u(id, action, entity_id, metadata, seq, created_at)
    `;

    // Append a post-migration canonical row linked off the legacy head digest.
    await auditRepository.create({
      actorId: user.id,
      actorEmail: user.email,
      action: 'POST_MIGRATION_EVENT',
      entityType: 'Order',
      entityId: 'ord-post-1',
      metadata: { stage: 'after-hardening' },
    });

    // Before repair, the verifier MUST reject the mixed incompatible chain.
    const before = await auditService.verifyChain();
    expect(before.valid).toBe(false);
    expect(before.brokenAtSequence).toBe('1');

    // Run repair once — preserves all 3 rows and re-links sequence 3 cleanly.
    const repaired = await auditService.rechainLegacyHistory();
    expect(repaired.rechained).toBe(true);
    expect(repaired.migratedPrefixCount).toBe(2);
    expect(repaired.relinkedCanonicalCount).toBe(1);
    expect(repaired.totalEvents).toBe(3);

    const after = await auditService.verifyChain();
    expect(after.valid).toBe(true);
    expect(after.totalEvents).toBe(3);
    expect(after.headHash).toBe(repaired.headHash);

    // Second run MUST be an idempotent no-op.
    const secondRun = await auditService.rechainLegacyHistory();
    expect(secondRun.rechained).toBe(false);
    expect(secondRun.totalEvents).toBe(3);
    expect(secondRun.headHash).toBe(repaired.headHash);

    // Newly appended events must continue from the repaired chain head.
    await auditRepository.create({
      actorId: user.id,
      actorEmail: user.email,
      action: 'POST_RECHAIN_EVENT',
      entityType: 'Order',
      entityId: 'ord-post-2',
      metadata: { ok: true },
    });
    const finalCheck = await auditService.verifyChain();
    expect(finalCheck.valid).toBe(true);
    expect(finalCheck.totalEvents).toBe(4);

    // Append-only trigger must remain active after rechain.
    await expect(
      prisma.$executeRaw`UPDATE "AuditLog" SET action = 'TAMPERED' WHERE "sequenceNumber" = 1`,
    ).rejects.toThrow(/append-only/i);
  });

  it('refuses to rechain tampered non-legacy records or sequence gaps', async () => {
    const { user } = await createUserWithToken({
      email: 'refuse-rechain@test.local',
      role: Role.ADMIN,
    });

    const first = await auditRepository.create({
      actorId: user.id,
      actorEmail: user.email,
      action: 'CANONICAL_1',
      entityType: 'Test',
      entityId: 'c-1',
      metadata: { step: 1 },
    });
    await auditRepository.create({
      actorId: user.id,
      actorEmail: user.email,
      action: 'CANONICAL_2',
      entityType: 'Test',
      entityId: 'c-2',
      metadata: { step: 2 },
    });

    await prisma.$executeRawUnsafe(`ALTER TABLE "AuditLog" DISABLE TRIGGER "audit_log_no_update_delete"`);
    try {
      await prisma.$executeRaw`
        UPDATE "AuditLog"
        SET metadata = '{"step":999}'::jsonb
        WHERE id = ${first.id}::uuid
      `;
      await expect(auditService.rechainLegacyHistory()).rejects.toMatchObject({
        statusCode: 409,
        code: 'CONFLICT',
      });

      await prisma.$executeRaw`DELETE FROM "AuditLog" WHERE id = ${first.id}::uuid`;
      await expect(auditService.rechainLegacyHistory()).rejects.toMatchObject({
        statusCode: 409,
        code: 'CONFLICT',
      });
    } finally {
      await prisma.$executeRawUnsafe(`ALTER TABLE "AuditLog" ENABLE TRIGGER "audit_log_no_update_delete"`);
    }
  });
});
