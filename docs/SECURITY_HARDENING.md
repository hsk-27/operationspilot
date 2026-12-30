# Security Hardening Controls

Mapping of implemented security controls in OperationsPilot to findings tracked in [THREAT_MODEL.md](./THREAT_MODEL.md).

## Control Status

| Control Area | Key Controls | Finding IDs | Status |
| --- | --- | --- | --- |
| Configuration & Secrets | Fail-closed prod validation (`parseEnv`), placeholder & entropy rejection, distinct JWT secrets, duration regex, mandatory `COOKIE_SECURE=true` in `NODE_ENV=production`, no wildcard CORS in prod, required Compose `:?` vars, `docker-compose.prod.yml` override | TM-01, TM-10 | Implemented & Tested |
| Auth & Session Security | In-memory access JWT, `HttpOnly` rotating refresh cookie (`Path=/api/auth`, `SameSite=Lax`, `Secure` in prod), issuer/audience validation, per-device `Session` table, reuse detection, CSRF double-submit + `Origin` check, `logout-all`, dummy bcrypt hash, gated demo quick-fill | TM-02, TM-03, TM-04 | Implemented & Tested |
| Refresh Concurrency | `navigator.locks` + `BroadcastChannel` client coordination, DB row lock + 5s `409 REFRESH_IN_PROGRESS` grace window (no duplicate token leaked, no false session revocation) | TM-04 | Implemented & Tested |
| RBAC & IDOR | Explicit permission matrix enforced in Express middleware, service ownership checks (`VIEWER` scoped to own orders/extractions; `403` on audit logs/verify), and inside AI tool executor | TM-08 | Implemented & Tested |
| Transactions & DB Invariants | Sorted-SKU `FOR UPDATE` locking, advisory-locked per-user idempotency, global lock hierarchy (`Order -> Product(sku ASC) -> audit lock`), DB `CHECK` constraints (stock, threshold, totals, unit price), versioned Prisma migrations | TM-05 | Implemented & Tested |
| Audit Integrity | SHA-256 hash chain (`sequenceNumber`, `prevHash`, `eventHash`), advisory-locked append, PostgreSQL `BEFORE UPDATE OR DELETE` trigger (`ERRCODE 55000`), `GET /api/audit-logs/verify`, `audit:verify` CLI, forward-only `audit:rechain` CLI | TM-05 | Implemented & Tested |
| Uploads & AI Safety | Strict ext↔MIME pairing, `%PDF-` magic bytes, unpooled `Uint8Array` isolation inside a disposable `node:worker_threads` worker (`worker.terminate()` on `10s` timeout), null-byte + fatal UTF-8 TXT check, zero fabricated fallback values, tool-call budget (`8`) + duplicate dedupe, nonce-delimited `<untrusted_document_*>` / `<untrusted_prior_context_*>` blocks with closing-tag escaping, no mid-stream retry | TM-06, TM-07, TM-08 | Implemented & Tested |
| Frontend Hardening & Tests | No persistent token storage, safe React text rendering, sanitized error messages, `aria-label` landmarks, Vitest + React Testing Library suite, Playwright E2E suite | TM-02, TM-11 | Implemented & Tested |
| Operational Controls | Redacted structured JSON logger (`redactValue` + string scrubbing for DB URLs, Bearer tokens, API keys, and JWTs), HTTP server timeouts, per-route single-instance LRU rate limits, Zod-validated `data:prune` CLI preserving `AuditLog`, root-lockfile `npm ci` Dockerfiles, non-root `USER node` (backend) and `USER nginx` on port `8080` (frontend) with healthchecks, `cap_drop: [ALL]`, loopback-only dev ports, hardened Nginx CSP/headers + strict `default-src 'none'` API CSP, CI pipeline | TM-09, TM-10, TM-12, TM-13 | Implemented & Tested |

## Dependency Audit Summary

- `vitest` runs on `4.1.12` (resolving prior critical `vitest`/`tinypool` and moderate `@vitest/mocker` dev advisories).
- `prisma`, `@prisma/client`, and `@prisma/adapter-pg` are pinned to `7.10.1` on Node.js 26 Active LTS (`node:26-alpine3.25`).
- Scoped root `package.json` `overrides` pin `@prisma/config -> effect: 3.22.6` (fixes `GHSA-7589-6fvf-x4pw`) and `prisma -> mysql2: 3.27.0` (fixes `GHSA-f763-mv98-7rv9`). Both `npm audit --omit=dev --audit-level=high` and `npm audit --audit-level=critical` (plus full `npm audit`) report **`0 vulnerabilities`**, enforced strictly in `.github/workflows/ci.yml` without `|| true`.

## Operational Limitations & Deferred Infrastructure Items

- **PostgreSQL runtime role privilege (Compose default):** The local Compose `backend` service connects as `opspilot`, which is initialized as a PostgreSQL `SUPERUSER` (`rolsuper = t`, `rolbypassrls = t`). PostgreSQL superusers and table owners can disable `audit_log_no_update_delete` or `TRUNCATE` `AuditLog`. Left unchanged in Compose to avoid breaking existing `.env` files, `prisma migrate deploy` on boot, and CI; for production deployments, provision a dedicated migration user plus a least-privilege runtime role:
  ```sql
  CREATE ROLE opspilot_app LOGIN PASSWORD '<strong-unique-password>';
  GRANT CONNECT ON DATABASE operations_pilot TO opspilot_app;
  GRANT USAGE ON SCHEMA public TO opspilot_app;
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO opspilot_app;
  REVOKE UPDATE, DELETE, TRUNCATE ON "AuditLog" FROM opspilot_app;
  ```
- **Legacy `migrated|` audit rows:** Databases created under `20261221000000_init` and upgraded in place by `20261223000000_hardening` carry a `migrated|` digest (`prevHash` of zeros) rather than canonical chain hashes. Run `npm --workspace=backend run audit:rechain` once to atomically verify the legacy prefix and re-chain all records onto canonical SHA-256 hashes without deleting history or weakening `verifyChain()`.
- **Single-instance rate limiting:** Rate limiting is in-memory per Node.js process (now LRU-ordered up to `10,000` IP buckets) and does not synchronize across multiple replicas. Multi-replica deployments should replace the `Map` with Redis.
- **Demo quick-fill gate:** `LoginPage.tsx` omits demo quick-fill credentials from production builds unless built with `VITE_SHOW_DEMO_ACCOUNTS=true`.
- **Single-record API endpoints:** `GET /api/products/:id`, `GET /api/orders/:id`, and `GET /api/ai/extractions/:id` are exposed, OpenAPI-documented, and integration-tested, though the current React UI reads full row objects directly from the paginated list endpoints.
