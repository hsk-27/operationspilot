import type { ReactNode } from 'react';
import { LockKeyhole, Layers, ShieldCheck } from 'lucide-react';
import { BrandMark } from './Layout';

const CAPABILITIES = [
  {
    icon: Layers,
    title: 'Concurrency-safe stock & checkout',
    description: 'Sorted-SKU PostgreSQL row locking and per-user idempotency keys eliminate overselling and duplicate orders.',
  },
  {
    icon: LockKeyhole,
    title: 'Rotating cookie sessions & RBAC',
    description: 'In-memory access tokens paired with HttpOnly refresh cookies, CSRF verification, and server-side ownership checks.',
  },
  {
    icon: ShieldCheck,
    title: 'Hash-chained audit ledger',
    description: 'Append-only operational events sealed with SHA-256 chain verification and PostgreSQL mutation triggers.',
  },
] as const;

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[minmax(420px,46%)_1fr]">
      {/* Architectural Graphite Brand Panel */}
      <aside className="ledger-grid relative hidden flex-col justify-between overflow-hidden border-r border-rail-border bg-rail p-10 text-rail-text lg:flex xl:p-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full border border-[#36b0b6]/20"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 h-56 w-56 rounded-full border border-[#36b0b6]/15"
        />

        <div className="relative z-10 flex items-center gap-3">
          <BrandMark size="lg" />
          <div>
            <div className="text-lg font-semibold tracking-tight text-white">OperationsPilot</div>
            <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#7ad3d7]">
              Inventory &amp; Order Control
            </div>
          </div>
        </div>

        <div className="relative z-10 max-w-md space-y-8">
          <div>
            <h2 className="text-[28px] font-semibold leading-[1.2] tracking-tight text-white">
              Precision control for warehouse stock, orders, and audit records.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-rail-muted">
              A single operational desk for SKU management, multi-line checkout, structured invoice extraction, and verifiable event trails.
            </p>
          </div>

          <ul className="space-y-4 border-t border-rail-border pt-6">
            {CAPABILITIES.map(({ icon: Icon, title, description }) => (
              <li key={title} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-rail-border bg-rail-raised text-[#5cd0d5]">
                  <Icon aria-hidden="true" className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-sm font-semibold text-white">{title}</div>
                  <p className="mt-0.5 text-xs leading-relaxed text-rail-muted">{description}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative z-10 flex items-center gap-3 font-mono text-[11px] text-rail-muted">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#36b0b6]" />
          <span>PostgreSQL 16 · Express 5 · React 19</span>
        </div>
      </aside>

      {/* Form Column */}
      <main className="flex min-h-screen flex-col items-center justify-center px-4 py-8 sm:px-8 lg:px-12">
        <div className="w-full max-w-[420px]">
          <div className="mb-7 flex items-center gap-3 lg:hidden">
            <BrandMark surface="light" />
            <div>
              <div className="text-base font-semibold leading-tight tracking-tight text-ink">
                OperationsPilot
              </div>
              <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                Inventory &amp; Order Control
              </div>
            </div>
          </div>

          {children}
        </div>
      </main>
    </div>
  );
}
