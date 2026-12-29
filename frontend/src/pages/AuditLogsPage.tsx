import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { ApiError, apiFetch } from '../lib/api';
import { formatCents, formatDateTime, formatDollars } from '../lib/format';
import { useIsDesktop } from '../lib/useMediaQuery';
import type {
  AuditChainVerificationResponse,
  AuditLogEntry,
  AuditLogsListResponse,
  Pagination,
} from '../types/api';
import { Badge } from '../components/Badge';
import { EmptyState, ErrorBanner, LoadingState } from '../components/StateViews';

const ACTION_OPTIONS = [
  '',
  'ORDER_CREATED',
  'ORDER_STATUS_UPDATED',
  'STOCK_ADJUSTED',
  'PRODUCT_CREATED',
  'DOCUMENT_EXTRACTED',
  'USER_REGISTERED',
  'REFRESH_TOKEN_REUSE_DETECTED',
  'DATA_PRUNED',
];

const ENTITY_OPTIONS = ['', 'Order', 'Product', 'DocumentExtraction', 'User', 'Session', 'System'];

const ACTION_BADGE_TONE: Record<string, 'emerald' | 'blue' | 'amber' | 'teal' | 'red' | 'slate'> = {
  ORDER_CREATED: 'emerald',
  ORDER_STATUS_UPDATED: 'blue',
  STOCK_ADJUSTED: 'amber',
  PRODUCT_CREATED: 'blue',
  DOCUMENT_EXTRACTED: 'teal',
  REFRESH_TOKEN_REUSE_DETECTED: 'red',
};

export function AuditLogsPage() {
  const isDesktop = useIsDesktop();
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);

  const [actionFilter, setActionFilter] = useState('');
  const [entityFilter, setEntityFilter] = useState('');
  const [actorInput, setActorInput] = useState('');
  const [actorFilter, setActorFilter] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verification, setVerification] = useState<AuditChainVerificationResponse | null>(null);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  async function copyHash(id: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedHash(id);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(
        () => setCopiedHash((prev) => (prev === id ? null : prev)),
        1500,
      );
    } catch {
      // Clipboard API unavailable.
    }
  }

  const logsReqSeq = useRef(0);

  async function handleVerifyChain() {
    setVerifying(true);
    setError(null);
    try {
      // Backend returns 200 for a valid chain and 409 JSON for a broken chain.
      const body = await apiFetch<AuditChainVerificationResponse>('/api/audit-logs/verify', {
        allowedStatuses: [409],
      });
      if (typeof body?.valid !== 'boolean') {
        throw new ApiError(409, 'CONFLICT', 'Unexpected audit verification response format.');
      }
      setVerification(body);
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ code: err.code, message: err.message });
      } else {
        setError({ message: 'Failed to verify audit chain.' });
      }
    } finally {
      setVerifying(false);
    }
  }

  const fetchLogs = useCallback(async () => {
    const reqId = ++logsReqSeq.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: '20',
      });
      if (actionFilter) params.set('action', actionFilter);
      if (entityFilter) params.set('entityType', entityFilter);
      if (actorFilter) params.set('actorEmail', actorFilter);

      const res = await apiFetch<AuditLogsListResponse>(`/api/audit-logs?${params.toString()}`);
      if (reqId !== logsReqSeq.current) return;
      setLogs(res.items);
      setPagination(res.pagination);
    } catch (err) {
      if (reqId !== logsReqSeq.current) return;
      if (err instanceof ApiError) {
        setError({ code: err.code, message: err.message });
      } else {
        setError({ message: 'Failed to load audit logs.' });
      }
    } finally {
      if (reqId === logsReqSeq.current) {
        setLoading(false);
      }
    }
  }, [page, actionFilter, entityFilter, actorFilter]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  function handleFilterSubmit(e: FormEvent) {
    e.preventDefault();
    setPage(1);
    setActorFilter(actorInput.trim());
  }

  function actionTone(action: string): 'emerald' | 'blue' | 'amber' | 'teal' | 'red' | 'slate' {
    return ACTION_BADGE_TONE[action] ?? 'slate';
  }

  function summarizeMetadata(meta: Record<string, unknown>): string {
    const parts: string[] = [];
    if (typeof meta.orderNumber === 'string') parts.push(meta.orderNumber);
    if (typeof meta.previousStatus === 'string' && typeof meta.newStatus === 'string') {
      parts.push(`${meta.previousStatus} → ${meta.newStatus}`);
    }
    if (meta.stockRestored === true) parts.push('stock restored');
    if (typeof meta.sku === 'string') parts.push(meta.sku);
    if (typeof meta.delta === 'number') {
      parts.push(`delta ${meta.delta > 0 ? `+${meta.delta}` : meta.delta}`);
    }
    if (typeof meta.newStock === 'number') parts.push(`stock ${meta.newStock}`);
    if (typeof meta.invoiceNumber === 'string') parts.push(meta.invoiceNumber);
    if (typeof meta.vendor === 'string') parts.push(meta.vendor);
    if (typeof meta.totalCents === 'number') parts.push(formatCents(meta.totalCents));
    else if (typeof meta.totalAmount === 'number') parts.push(formatDollars(meta.totalAmount));
    if (typeof meta.reason === 'string' && meta.reason) parts.push(meta.reason);
    if (typeof meta.role === 'string') parts.push(`role ${meta.role}`);
    if (parts.length > 0) {
      return parts.join(' · ');
    }
    return JSON.stringify(meta);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Audit Log</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Append-only, SHA-256 hash-chained log of orders, stock mutations, SKU creation, extractions, and security events.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={verifying}
            onClick={() => void handleVerifyChain()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-accent px-4 text-xs font-semibold text-white shadow-[var(--shadow-panel)] transition-colors hover:bg-accent-hover disabled:opacity-60"
          >
            <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
            {verifying ? 'Verifying...' : 'Verify Hash Chain'}
          </button>
          <button
            type="button"
            onClick={() => void fetchLogs()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3.5 text-xs font-semibold text-ink-secondary shadow-[var(--shadow-panel)] hover:bg-surface-hover hover:text-ink"
          >
            <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Chain Integrity Seal Banner */}
      {verification ? (
        <div
          role="status"
          aria-live="polite"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-[10px] border px-4 py-3 text-xs ${
            verification.valid
              ? 'border-ok-border bg-ok-soft text-ok'
              : 'border-danger-border bg-danger-soft text-danger'
          }`}
        >
          <span className="inline-flex items-center gap-2 font-semibold">
            {verification.valid ? (
              <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
            ) : (
              <ShieldAlert aria-hidden="true" className="h-4 w-4 shrink-0" />
            )}
            {verification.valid
              ? `Hash chain valid · ${verification.totalEvents} event(s) checked`
              : `Integrity failure: ${verification.reason ?? 'chain mismatch detected'}`}
          </span>
          {verification.headHash ? (
            <button
              type="button"
              onClick={() => void copyHash('head', verification.headHash)}
              title="Copy full head hash"
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded border bg-surface px-2.5 font-mono text-[11px] font-medium sm:min-h-[32px] ${
                verification.valid
                  ? 'border-ok-border text-ok hover:bg-ok/5'
                  : 'border-danger-border text-danger hover:bg-danger/5'
              }`}
            >
              <span>head: {verification.headHash.slice(0, 16)}…</span>
              {copiedHash === 'head' ? (
                <Check aria-hidden="true" className="h-3 w-3" />
              ) : (
                <Copy aria-hidden="true" className="h-3 w-3" />
              )}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Filter Bar */}
      <form
        onSubmit={handleFilterSubmit}
        className="flex flex-wrap items-center gap-2.5 rounded-[10px] border border-line bg-surface p-3 shadow-[var(--shadow-panel)]"
      >
        <select
          aria-label="Filter by action"
          value={actionFilter}
          onChange={(e) => {
            setPage(1);
            setActionFilter(e.target.value);
          }}
          className="op-select min-h-[40px] rounded-md border border-line-strong bg-surface px-3 text-xs font-medium text-ink"
        >
          {ACTION_OPTIONS.map((opt) => (
            <option key={opt || 'all-actions'} value={opt}>
              {opt || 'All actions'}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by entity type"
          value={entityFilter}
          onChange={(e) => {
            setPage(1);
            setEntityFilter(e.target.value);
          }}
          className="op-select min-h-[40px] rounded-md border border-line-strong bg-surface px-3 text-xs font-medium text-ink"
        >
          {ENTITY_OPTIONS.map((opt) => (
            <option key={opt || 'all-entities'} value={opt}>
              {opt || 'All entities'}
            </option>
          ))}
        </select>

        <input
          type="text"
          aria-label="Filter by actor email"
          value={actorInput}
          onChange={(e) => setActorInput(e.target.value)}
          placeholder="Filter actor email..."
          className="min-h-[40px] min-w-[180px] flex-1 rounded-md border border-line-strong bg-surface px-3 text-xs text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
        />

        <button
          type="submit"
          className="min-h-[40px] rounded-md bg-rail px-4 text-xs font-semibold text-white hover:bg-rail-raised"
        >
          Apply
        </button>

        {actionFilter || entityFilter || actorFilter ? (
          <button
            type="button"
            onClick={() => {
              setActionFilter('');
              setEntityFilter('');
              setActorInput('');
              setActorFilter('');
              setPage(1);
            }}
            className="min-h-[40px] px-2.5 text-xs font-semibold text-ink-muted hover:text-ink"
          >
            Clear
          </button>
        ) : null}
      </form>

      {error ? (
        <ErrorBanner code={error.code} message={error.message} />
      ) : loading ? (
        <LoadingState label="Loading audit log entries..." />
      ) : logs.length === 0 ? (
        <EmptyState
          title="No matching audit events"
          description="Try clearing your filters or performing an inventory or order operation."
        />
      ) : (
        <div className="overflow-hidden rounded-[10px] border border-line bg-surface shadow-[var(--shadow-panel)]">
          {isDesktop ? (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-line text-left text-xs">
              <thead className="bg-surface-hover text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                <tr>
                  <th className="w-10 px-2 py-3" aria-label="Expand" />
                  <th className="px-3 py-3">#</th>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/80">
                {logs.map((entry) => {
                  const isExpanded = expandedId === entry.id;
                  return (
                    <Fragment key={entry.id}>
                      <tr className="transition-colors hover:bg-surface-hover/80">
                        <td className="px-2 py-2.5">
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            aria-label={isExpanded ? 'Collapse metadata' : 'Expand metadata'}
                            onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                            className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded text-ink-muted hover:bg-surface-sunk hover:text-ink"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono font-medium tabular-nums text-ink-muted">
                          {entry.sequenceNumber}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-ink-muted">
                          {formatDateTime(entry.createdAt)}
                        </td>
                        <td className="px-4 py-3 font-medium text-ink">{entry.actorEmail}</td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <Badge tone={actionTone(entry.action)}>{entry.action}</Badge>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-ink-secondary">
                          {entry.entityType}
                          <span className="ml-1.5 text-ink-muted">{entry.entityId.slice(0, 8)}</span>
                        </td>
                        <td className="max-w-[300px] truncate px-4 py-3 font-mono text-[11px] text-ink-secondary">
                          {summarizeMetadata(entry.metadata)}
                        </td>
                      </tr>
                      {isExpanded ? (
                        <tr className="bg-surface-hover">
                          <td colSpan={7} className="px-6 py-4">
                            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
                              <div>
                                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                                  Event Metadata
                                </div>
                                <pre className="max-h-56 overflow-auto rounded-[8px] border border-rail-border bg-rail p-3.5 font-mono text-xs leading-relaxed text-rail-text">
                                  {JSON.stringify(entry.metadata, null, 2)}
                                </pre>
                              </div>
                              <div className="space-y-3 rounded-[8px] border border-line bg-surface p-3.5 text-xs">
                                <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                                  Hash Chain Seal
                                </div>
                                <div>
                                  <div className="text-[11px] text-ink-muted">Event hash</div>
                                  <div className="mt-0.5 flex items-center justify-between gap-2">
                                    <code className="truncate font-mono text-[11px] font-medium text-ink">
                                      {entry.eventHash}
                                    </code>
                                    <button
                                      type="button"
                                      aria-label="Copy event hash"
                                      onClick={() => void copyHash(`${entry.id}-ev`, entry.eventHash)}
                                      className="flex min-h-[28px] min-w-[28px] shrink-0 items-center justify-center rounded border border-line text-ink-muted hover:text-ink"
                                    >
                                      {copiedHash === `${entry.id}-ev` ? (
                                        <Check className="h-3 w-3 text-ok" />
                                      ) : (
                                        <Copy className="h-3 w-3" />
                                      )}
                                    </button>
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[11px] text-ink-muted">Previous hash</div>
                                  <div className="mt-0.5 flex items-center justify-between gap-2">
                                    <code className="truncate font-mono text-[11px] text-ink-secondary">
                                      {entry.prevHash}
                                    </code>
                                    <button
                                      type="button"
                                      aria-label="Copy previous hash"
                                      onClick={() => void copyHash(`${entry.id}-prev`, entry.prevHash)}
                                      className="flex min-h-[28px] min-w-[28px] shrink-0 items-center justify-center rounded border border-line text-ink-muted hover:text-ink"
                                    >
                                      {copiedHash === `${entry.id}-prev` ? (
                                        <Check className="h-3 w-3 text-ok" />
                                      ) : (
                                        <Copy className="h-3 w-3" />
                                      )}
                                    </button>
                                  </div>
                                </div>
                                <div className="border-t border-line pt-2 text-[11px] text-ink-muted">
                                  Entity ID: <code className="font-mono text-ink-secondary">{entry.entityId}</code>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          ) : (
          <ul className="divide-y divide-line">
            {logs.map((entry) => {
              const isExpanded = expandedId === entry.id;
              return (
                <li key={entry.id} className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <Badge tone={actionTone(entry.action)}>{entry.action}</Badge>
                    <span className="font-mono text-[11px] text-ink-muted">
                      #{entry.sequenceNumber}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-ink">{entry.actorEmail}</div>
                  <div className="font-mono text-[11px] text-ink-secondary">
                    {summarizeMetadata(entry.metadata)}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-ink-muted">
                    <span>{formatDateTime(entry.createdAt)}</span>
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                      className="min-h-[36px] rounded-md border border-line-strong bg-surface-hover px-2.5 text-[11px] font-semibold text-ink-secondary"
                    >
                      {isExpanded ? 'Hide details' : 'Details'}
                    </button>
                  </div>
                  {isExpanded ? (
                    <div className="space-y-2 pt-1">
                      <pre className="overflow-auto rounded-md border border-rail-border bg-rail p-3 font-mono text-[11px] text-rail-text">
                        {JSON.stringify(entry.metadata, null, 2)}
                      </pre>
                      <div className="truncate font-mono text-[10px] text-ink-muted">
                        hash: {entry.eventHash.slice(0, 20)}… · prev: {entry.prevHash.slice(0, 12)}…
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          )}

          {pagination && pagination.totalPages > 1 ? (
            <div className="flex items-center justify-between gap-2 border-t border-line bg-surface-hover px-4 py-2.5 text-xs text-ink-muted">
              <span>
                Page <strong className="text-ink">{pagination.page}</strong> of{' '}
                {pagination.totalPages} ({pagination.total} events)
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="min-h-[38px] rounded-md border border-line-strong bg-surface px-3 font-medium text-ink-secondary hover:bg-surface-sunk disabled:opacity-40 sm:min-h-[32px]"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="min-h-[38px] rounded-md border border-line-strong bg-surface px-3 font-medium text-ink-secondary hover:bg-surface-sunk disabled:opacity-40 sm:min-h-[32px]"
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
