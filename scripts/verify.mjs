import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const withDb = process.argv.includes('--with-db');
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

function runCommand(label, command, args, options = {}) {
  console.log(`\n==> ${label}`);
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? rootDir,
    env: options.env ?? process.env,
    stdio: 'inherit',
    shell: isWin && command.endsWith('.cmd'),
  });
  if (result.error) {
    console.error(`FAILED: ${label} (${result.error.message})`);
    process.exit(1);
  }
  if (result.signal) {
    console.error(`FAILED: ${label} (terminated by signal ${result.signal})`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`FAILED: ${label} (exit code ${result.status ?? 1})`);
    process.exit(result.status ?? 1);
  }
  console.log(`PASSED: ${label}`);
}

function scanForAnyTypes() {
  console.log('\n==> [7/7] Static type-hygiene scan (no explicit any in src/tests/e2e)');
  const scanRoots = [
    path.join(rootDir, 'backend', 'src'),
    path.join(rootDir, 'frontend', 'src'),
    path.join(rootDir, 'backend', 'tests'),
    path.join(rootDir, 'e2e'),
  ];
  // Matches `: any`, `as any`, `<any>`, `Record<string, any>`, `any[]`, and `= any`.
  const anyTypeRegex =
    /(?::\s*any\b|\bas\s+(?:\/\*.*?\*\/\s*)?any\b|[<,]\s*any\s*[>,\[\]]|\bany\s*\[\]|=\s*any\b)/;
  const hits = [];

  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'fixtures' || entry.name === 'generated') continue;
        walk(fullPath);
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);
        let inBlockComment = false;
        lines.forEach((line, idx) => {
          const trimmed = line.trim();
          if (inBlockComment) {
            if (trimmed.includes('*/')) inBlockComment = false;
            return;
          }
          if (trimmed.startsWith('/*')) {
            if (!trimmed.includes('*/')) inBlockComment = true;
            return;
          }
          if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
          // Strip quoted string literals so prose like "Note: any item" does not false-positive.
          const codeOnly = line.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '');
          if (anyTypeRegex.test(codeOnly)) {
            hits.push(`${path.relative(rootDir, fullPath)}:${idx + 1}: ${trimmed}`);
          }
        });
      }
    }
  }

  for (const dir of scanRoots) {
    walk(dir);
  }

  if (hits.length > 0) {
    console.error('FAILED: explicit `any` type usage detected:\n' + hits.join('\n'));
    process.exit(1);
  }
  console.log('PASSED: zero explicit `any` types across src, tests, and e2e');
}

console.log('OperationsPilot Deterministic Verification Gate');
console.log(`Mode: ${withDb ? 'FULL (offline + disposable DB integration checks)' : 'OFFLINE (no database required)'}`);

runCommand('[1/7] Prisma schema validation', npmCmd, ['--workspace=backend', 'exec', 'prisma', 'validate']);
runCommand('[2/7] Backend TypeScript check', npmCmd, ['--workspace=backend', 'run', 'typecheck']);
runCommand('[3/7] Frontend TypeScript check', npmCmd, ['--workspace=frontend', 'run', 'typecheck']);
runCommand('[4/7] Backend unit, env, contract & LLM eval tests', npmCmd, [
  '--workspace=backend',
  'exec',
  'vitest',
  'run',
  'tests/unit.test.ts',
  'tests/env.test.ts',
  'tests/contracts.test.ts',
  'tests/llm-eval.test.ts',
]);
runCommand('[5/7] Frontend component & regression tests', npmCmd, ['run', 'test:frontend']);
runCommand('[6/7] Production builds (backend + frontend)', npmCmd, ['run', 'build']);
scanForAnyTypes();

if (withDb) {
  if (!process.env.DATABASE_URL) {
    console.error('FAILED: --with-db requires DATABASE_URL pointing to a disposable test database.');
    process.exit(1);
  }
  runCommand('[DB] Backend PostgreSQL integration, concurrency & audit tests', npmCmd, [
    '--workspace=backend',
    'exec',
    'vitest',
    'run',
    'tests/auth-rbac.test.ts',
    'tests/ai.test.ts',
    'tests/audit-integrity.test.ts',
    'tests/orders-concurrency.test.ts',
  ]);
  console.log('\nSKIPPED (requires live server + browser): Playwright E2E (`npm run test:e2e`).');
} else {
  console.log('\nSKIPPED (offline mode): PostgreSQL integration tests and Playwright E2E.');
  console.log('Run with DATABASE_URL=<disposable_test_db> npm run verify:db to include DB integration tests.');
}

console.log('\nALL EXECUTED VERIFICATION GATES PASSED.');
