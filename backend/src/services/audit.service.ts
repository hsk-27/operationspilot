import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { sha256Hex } from '../lib/crypto.js';
import {
  auditRepository,
  computeAuditEventHash,
  GENESIS_AUDIT_HASH,
} from '../repositories/audit.repository.js';
import type { ListAuditLogsQuery } from '../validators/audit.validator.js';

const AUDIT_CHAIN_LOCK_KEY = 91827364501n;

interface AuditChainVerificationResult {
  valid: boolean;
  totalEvents: number;
  headHash: string;
  brokenAtSequence?: string;
  reason?: string;
}

interface AuditRechainResult {
  rechained: boolean;
  migratedPrefixCount: number;
  relinkedCanonicalCount: number;
  totalEvents: number;
  headHash: string;
}

/**
 * Computes the exact legacy digest created by migration
 * `20261223000000_hardening` when backfilling pre-hardening AuditLog rows.
 * Used strictly to distinguish known legacy migration rows from tampering.
 */
function computeLegacyMigratedHash(row: {
  sequenceNumber: bigint;
  id: string;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
}): string {
  return sha256Hex(
    [
      'migrated',
      row.sequenceNumber.toString(),
      row.id,
      row.actorEmail,
      row.action,
      row.entityType,
      row.entityId,
    ].join('|'),
  );
}

function serializeAuditLog<T extends { sequenceNumber: bigint }>(entry: T) {
  return {
    ...entry,
    sequenceNumber: entry.sequenceNumber.toString(),
  };
}

export const auditService = {
  async list(query: ListAuditLogsQuery) {
    const { items, total } = await auditRepository.findManyPaginated(query);
    return {
      items: items.map(serializeAuditLog),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      },
    };
  },

  /**
   * Walks the entire AuditLog ordered by sequenceNumber ASC and verifies:
   * - Contiguous sequence numbers (1, 2, 3, ...) — detects deleted or reordered rows.
   * - prevHash linkage matching the prior entry's eventHash.
   * - Recomputed canonical SHA-256 eventHash matching the stored digest.
   */
  async verifyChain(batchSize = 500): Promise<AuditChainVerificationResult> {
    let expectedSequence = 1n;
    let expectedPrevHash = GENESIS_AUDIT_HASH;
    let totalEvents = 0;
    let cursorSeq: bigint | undefined;

    while (true) {
      const batch = await prisma.auditLog.findMany({
        where: cursorSeq !== undefined ? { sequenceNumber: { gt: cursorSeq } } : undefined,
        orderBy: { sequenceNumber: 'asc' },
        take: batchSize,
      });

      if (batch.length === 0) {
        break;
      }

      for (const row of batch) {
        totalEvents += 1;
        if (row.sequenceNumber !== expectedSequence) {
          return {
            valid: false,
            totalEvents,
            headHash: expectedPrevHash,
            brokenAtSequence: row.sequenceNumber.toString(),
            reason: `Sequence gap or reorder: expected ${expectedSequence.toString()}, got ${row.sequenceNumber.toString()}`,
          };
        }

        if (row.prevHash !== expectedPrevHash) {
          return {
            valid: false,
            totalEvents,
            headHash: expectedPrevHash,
            brokenAtSequence: row.sequenceNumber.toString(),
            reason: `Broken prevHash link at sequence ${row.sequenceNumber.toString()}`,
          };
        }

        const recomputed = computeAuditEventHash({
          sequenceNumber: row.sequenceNumber,
          id: row.id,
          createdAt: row.createdAt,
          actorId: row.actorId,
          actorEmail: row.actorEmail,
          action: row.action,
          entityType: row.entityType,
          entityId: row.entityId,
          metadata: row.metadata,
          prevHash: row.prevHash,
        });

        if (recomputed !== row.eventHash) {
          return {
            valid: false,
            totalEvents,
            headHash: expectedPrevHash,
            brokenAtSequence: row.sequenceNumber.toString(),
            reason: `Event hash mismatch at sequence ${row.sequenceNumber.toString()} (content modified)`,
          };
        }

        expectedPrevHash = row.eventHash;
        expectedSequence += 1n;
        cursorSeq = row.sequenceNumber;
      }
    }

    return {
      valid: true,
      totalEvents,
      headHash: expectedPrevHash,
    };
  },

  /**
   * Forward-only, transactional repair for AuditLog rows sealed with the
   * incompatible `migrated|` backfill from `20261223000000_hardening`.
   *
   * Safety guarantees:
   * - Acquires the audit advisory lock so no concurrent writes race the re-chain.
   * - Verifies a contiguous prefix strictly matches the legacy `migrated|` formula
   *   and any subsequent rows already link cleanly under canonical SHA-256 hashing.
   * - Refuses with 409 CONFLICT if any sequence gap or non-legacy tamper exists.
   * - Disables and re-enables `audit_log_no_update_delete` inside the same
   *   PostgreSQL transaction (atomic DDL) so no window ever exposes partial state.
   */
  async rechainLegacyHistory(): Promise<AuditRechainResult> {
    return prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${AUDIT_CHAIN_LOCK_KEY}::bigint)`;

        const rows = await tx.auditLog.findMany({
          orderBy: { sequenceNumber: 'asc' },
        });

        if (rows.length === 0) {
          return {
            rechained: false,
            migratedPrefixCount: 0,
            relinkedCanonicalCount: 0,
            totalEvents: 0,
            headHash: GENESIS_AUDIT_HASH,
          };
        }

        // First check whether the entire history already verifies cleanly (idempotent no-op).
        let alreadyValid = true;
        let expectedSeq = 1n;
        let prevHashCheck = GENESIS_AUDIT_HASH;
        for (const row of rows) {
          const recomputed = computeAuditEventHash({
            sequenceNumber: row.sequenceNumber,
            id: row.id,
            createdAt: row.createdAt,
            actorId: row.actorId,
            actorEmail: row.actorEmail,
            action: row.action,
            entityType: row.entityType,
            entityId: row.entityId,
            metadata: row.metadata,
            prevHash: row.prevHash,
          });
          if (
            row.sequenceNumber !== expectedSeq ||
            row.prevHash !== prevHashCheck ||
            row.eventHash !== recomputed
          ) {
            alreadyValid = false;
            break;
          }
          prevHashCheck = row.eventHash;
          expectedSeq += 1n;
        }
        if (alreadyValid) {
          return {
            rechained: false,
            migratedPrefixCount: 0,
            relinkedCanonicalCount: 0,
            totalEvents: rows.length,
            headHash: prevHashCheck,
          };
        }

        // Identify the exact legacy `migrated|` prefix and ensure zero sequence gaps.
        let migratedPrefixCount = 0;
        let inLegacyPrefix = true;
        expectedSeq = 1n;
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          if (!row) {
            continue;
          }
          if (row.sequenceNumber !== expectedSeq) {
            throw new AppError(
              409,
              'CONFLICT',
              `Refusing to re-chain: sequence gap at expected ${expectedSeq.toString()}, got ${row.sequenceNumber.toString()}`,
            );
          }

          if (inLegacyPrefix) {
            const legacyHash = computeLegacyMigratedHash(row);
            if (row.prevHash === GENESIS_AUDIT_HASH && row.eventHash === legacyHash) {
              migratedPrefixCount += 1;
              expectedSeq += 1n;
              continue;
            }
            inLegacyPrefix = false;
          }

          if (migratedPrefixCount === 0) {
            throw new AppError(
              409,
              'CONFLICT',
              `Refusing to re-chain: sequence ${row.sequenceNumber.toString()} does not match legacy migration backfill format`,
            );
          }

          // Suffix rows appended after the hardening migration must already link
          // cleanly to their predecessor's stored hash and pass canonical digest check.
          const previousRow = rows[i - 1];
          if (!previousRow) {
            throw new AppError(
              409,
              'CONFLICT',
              `Refusing to re-chain: missing predecessor before sequence ${row.sequenceNumber.toString()}`,
            );
          }
          const recomputedStored = computeAuditEventHash({
            sequenceNumber: row.sequenceNumber,
            id: row.id,
            createdAt: row.createdAt,
            actorId: row.actorId,
            actorEmail: row.actorEmail,
            action: row.action,
            entityType: row.entityType,
            entityId: row.entityId,
            metadata: row.metadata,
            prevHash: row.prevHash,
          });
          if (row.prevHash !== previousRow.eventHash || row.eventHash !== recomputedStored) {
            throw new AppError(
              409,
              'CONFLICT',
              `Refusing to re-chain: unexpected integrity failure at sequence ${row.sequenceNumber.toString()}`,
            );
          }

          expectedSeq += 1n;
        }

        // PostgreSQL runs ALTER TABLE ... DISABLE/ENABLE TRIGGER transactionally;
        // any thrown error aborts and rolls back both the trigger state and row updates.
        // Keeping ENABLE inline avoids masking the original error with 25P02 in a finally block.
        await tx.$executeRawUnsafe(
          'ALTER TABLE "AuditLog" DISABLE TRIGGER "audit_log_no_update_delete"',
        );
        let runningPrevHash = GENESIS_AUDIT_HASH;
        for (const row of rows) {
          const newEventHash = computeAuditEventHash({
            sequenceNumber: row.sequenceNumber,
            id: row.id,
            createdAt: row.createdAt,
            actorId: row.actorId,
            actorEmail: row.actorEmail,
            action: row.action,
            entityType: row.entityType,
            entityId: row.entityId,
            metadata: row.metadata,
            prevHash: runningPrevHash,
          });
          await tx.auditLog.update({
            where: { id: row.id },
            data: {
              prevHash: runningPrevHash,
              eventHash: newEventHash,
            },
          });
          runningPrevHash = newEventHash;
        }
        await tx.$executeRawUnsafe(
          'ALTER TABLE "AuditLog" ENABLE TRIGGER "audit_log_no_update_delete"',
        );

        return {
          rechained: true,
          migratedPrefixCount,
          relinkedCanonicalCount: rows.length - migratedPrefixCount,
          totalEvents: rows.length,
          headHash: runningPrevHash,
        };
      },
      { maxWait: 10_000, timeout: 60_000 },
    );
  },
};
