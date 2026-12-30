import 'dotenv/config';
import { z } from 'zod';
import { disconnectPrisma, prisma } from '../lib/prisma.js';
import { auditRepository } from '../repositories/audit.repository.js';

const retentionSchema = z.coerce.number().int().min(1).max(3650).default(30);
const parsedRetention = retentionSchema.safeParse(process.env.SESSION_RETENTION_DAYS);
if (!parsedRetention.success) {
  console.error('[data:prune] Invalid SESSION_RETENTION_DAYS (expected integer 1-3650)');
  process.exit(1);
}
const SESSION_RETENTION_DAYS = parsedRetention.data;

/**
 * Deletes expired idempotency keys and expired/revoked sessions older than the
 * configured retention window. Intentionally NEVER deletes AuditLog rows.
 */
async function main(): Promise<void> {
  const now = new Date();
  const sessionCutoff = new Date(now.getTime() - SESSION_RETENTION_DAYS * 24 * 60 * 60 * 1000);

  const [deletedKeys, deletedSessions] = await prisma.$transaction(async (tx) => {
    const keys = await tx.idempotencyKey.deleteMany({
      where: { expiresAt: { lt: now } },
    });
    const sessions = await tx.session.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: sessionCutoff } },
          { revokedAt: { lt: sessionCutoff } },
        ],
      },
    });

    await auditRepository.create(
      {
        actorId: null,
        actorEmail: 'system@opspilot.local',
        action: 'DATA_PRUNED',
        entityType: 'System',
        entityId: 'retention-job',
        metadata: {
          deletedIdempotencyKeys: keys.count,
          deletedSessions: sessions.count,
          sessionRetentionDays: SESSION_RETENTION_DAYS,
        },
      },
      tx,
    );

    return [keys.count, sessions.count] as const;
  });

  console.log(
    JSON.stringify({ deletedIdempotencyKeys: deletedKeys, deletedSessions }, null, 2),
  );
}

main()
  .catch((err) => {
    console.error('[data:prune] Error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });
