import 'dotenv/config';
import { disconnectPrisma } from '../lib/prisma.js';
import { auditService } from '../services/audit.service.js';

async function main(): Promise<void> {
  const result = await auditService.rechainLegacyHistory();
  const verification = await auditService.verifyChain();
  console.log(JSON.stringify({ ...result, verified: verification.valid }, null, 2));
  if (!verification.valid) {
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error('[audit:rechain] Error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });
