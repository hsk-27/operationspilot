import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  FileScan,
  FileText,
  UploadCloud,
  X,
} from 'lucide-react';
import { ApiError, apiFetch } from '../lib/api';
import { formatDateTime, formatDollars } from '../lib/format';
import { useIsDesktop } from '../lib/useMediaQuery';
import type { DocumentExtraction, ExtractionsListResponse, Pagination } from '../types/api';
import { Badge } from '../components/Badge';
import { EmptyState, ErrorBanner, LoadingState } from '../components/StateViews';

const SAMPLE_INVOICE = `Vendor: Meridian Precision Supply
Invoice #: INV-2026-9912
Terms: Net 30 | EXPEDITED freight requested
Line Items:
- ACTU-LIN-04  Linear Actuator 24V    Qty: 5   $129.00
- SENS-OPT-11  Photo Sensor PNP/NPN   Qty: 10  $67.50
Total Amount: $1320.00`;

const MAX_FILE_BYTES = 5 * 1024 * 1024;

export function ExtractionsPage() {
  const isDesktop = useIsDesktop();
  const [text, setText] = useState(SAMPLE_INVOICE);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ code?: string; message: string; details?: unknown } | null>(
    null,
  );
  const [active, setActive] = useState<DocumentExtraction | null>(null);
  const [viewMode, setViewMode] = useState<'structured' | 'json' | 'source'>('structured');
  const [copiedJson, setCopiedJson] = useState(false);

  const [history, setHistory] = useState<DocumentExtraction[]>([]);
  const [historyPagination, setHistoryPagination] = useState<Pagination | null>(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  async function copyExtractionJson(ext: DocumentExtraction) {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(
          {
            vendor: ext.vendor,
            invoiceNumber: ext.invoiceNumber,
            lineItems: ext.lineItems,
            totalAmount: ext.totalAmount,
            flags: ext.flags,
          },
          null,
          2,
        ),
      );
      setCopiedJson(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedJson(false), 1500);
    } catch {
      // Clipboard API unavailable.
    }
  }

  function handleFileChange(file: File | null) {
    setError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.txt') && !lower.endsWith('.pdf')) {
      setError({
        code: 'BAD_REQUEST',
        message: 'Only .txt and .pdf files are supported for upload.',
      });
      setSelectedFile(null);
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError({
        code: 'BAD_REQUEST',
        message: 'File exceeds the 5 MB upload limit.',
      });
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  }

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragging(false);
    if (submitting) return;
    const file = e.dataTransfer.files?.[0] ?? null;
    handleFileChange(file);
  }

  const historyReqSeq = useRef(0);

  const fetchHistory = useCallback(async () => {
    const reqId = ++historyReqSeq.current;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await apiFetch<ExtractionsListResponse>(
        `/api/ai/extractions?page=${historyPage}&pageSize=10`,
      );
      if (reqId !== historyReqSeq.current) return;
      setHistory(res.items);
      setHistoryPagination(res.pagination);
      setActive((prev) => prev ?? res.items[0] ?? null);
    } catch (err) {
      if (reqId !== historyReqSeq.current) return;
      setHistoryError(err instanceof ApiError ? err.message : 'Failed to load extraction history.');
    } finally {
      if (reqId === historyReqSeq.current) {
        setHistoryLoading(false);
      }
    }
  }, [historyPage]);

  useEffect(() => {
    void fetchHistory();
  }, [fetchHistory]);

  async function handleExtract(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    const uploadedFile = selectedFile;
    try {
      let res: { extraction: DocumentExtraction };
      if (uploadedFile) {
        const formData = new FormData();
        formData.append('file', uploadedFile);
        res = await apiFetch<{ extraction: DocumentExtraction }>('/api/ai/extract-document', {
          method: 'POST',
          body: formData,
        });
      } else {
        res = await apiFetch<{ extraction: DocumentExtraction }>('/api/ai/extract-document', {
          method: 'POST',
          body: JSON.stringify({ text, fileName: 'pasted-document.txt' }),
        });
      }

      setActive(res.extraction);
      setViewMode('structured');
      if (uploadedFile) {
        setSelectedFile((prev) => (prev === uploadedFile ? null : prev));
      }
      if (historyPage !== 1) {
        setHistoryPage(1);
      } else {
        await fetchHistory();
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ code: err.code, message: err.message, details: err.details });
      } else {
        setError({ message: 'Extraction request failed.' });
      }
    } finally {
      setSubmitting(false);
    }
  }

  // Real arithmetic reconciliation derived from the active extraction
  const computedLineSum = active
    ? Number(active.lineItems.reduce((sum, item) => sum + item.qty * item.unitPrice, 0).toFixed(2))
    : 0;
  const totalMatches =
    active && active.lineItems.length > 0 && active.totalAmount !== null
      ? Math.abs(active.totalAmount - computedLineSum) <= 0.02
      : null;

  function getDropZoneClass(): string {
    if (submitting) {
      return 'cursor-not-allowed border-line bg-surface-sunk text-ink-muted opacity-70';
    }
    if (dragging) {
      return 'cursor-pointer border-accent bg-accent-soft text-accent-strong';
    }
    if (selectedFile) {
      return 'cursor-pointer border-accent-border bg-accent-soft/50 text-ink';
    }
    return 'cursor-pointer border-line-strong bg-surface-hover text-ink-secondary hover:border-accent/60 hover:bg-accent-soft/30';
  }

  function renderActiveOutput() {
    if (!active) {
      return (
        <EmptyState
          icon={<FileScan aria-hidden="true" className="h-5 w-5" />}
          title="No extraction selected"
          description="Submit an invoice or select a previous run from the extraction history below."
        />
      );
    }

    if (viewMode === 'json') {
      return (
        <pre className="max-h-[420px] overflow-auto rounded-[8px] border border-rail-border bg-rail p-4 font-mono text-xs leading-relaxed text-rail-text">
          {JSON.stringify(
            {
              vendor: active.vendor,
              invoiceNumber: active.invoiceNumber,
              lineItems: active.lineItems,
              totalAmount: active.totalAmount,
              flags: active.flags,
            },
            null,
            2,
          )}
        </pre>
      );
    }

    if (viewMode === 'source') {
      return (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-muted">
            <span>
              File:{' '}
              <code className="font-mono font-medium text-ink">
                {active.fileName ?? 'inline text'}
              </code>
            </span>
            <span>·</span>
            <span>{active.createdBy.email}</span>
            <span>·</span>
            <span>{formatDateTime(active.createdAt)}</span>
          </div>
          <pre className="max-h-[380px] overflow-auto whitespace-pre-wrap rounded-[8px] border border-line bg-surface-hover p-4 font-mono text-xs leading-relaxed text-ink">
            {active.sourceText}
          </pre>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[8px] border border-line bg-line text-xs">
          <div className="bg-surface-hover p-3">
            <dt className="text-[11px] font-medium text-ink-muted">Vendor</dt>
            <dd className="mt-0.5 font-semibold text-ink">
              {active.vendor ?? (
                <span className="font-normal italic text-warn">Not detected</span>
              )}
            </dd>
          </div>
          <div className="bg-surface-hover p-3">
            <dt className="text-[11px] font-medium text-ink-muted">Invoice / PO #</dt>
            <dd className="mt-0.5 font-mono font-semibold text-ink">
              {active.invoiceNumber ?? (
                <span className="font-sans font-normal italic text-warn">Not detected</span>
              )}
            </dd>
          </div>
          <div className="bg-surface-hover p-3">
            <dt className="text-[11px] font-medium text-ink-muted">Total Amount</dt>
            <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-ink">
              {active.totalAmount === null ? (
                <span className="font-sans text-xs font-normal italic text-warn">
                  Not detected
                </span>
              ) : (
                formatDollars(active.totalAmount)
              )}
            </dd>
          </div>
          <div className="bg-surface-hover p-3">
            <dt className="text-[11px] font-medium text-ink-muted">Model</dt>
            <dd className="mt-0.5 truncate font-mono text-xs font-medium text-ink-secondary">
              {active.modelName}
            </dd>
          </div>
        </dl>

        {totalMatches !== null ? (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-[8px] border px-3.5 py-2.5 text-xs ${
              totalMatches
                ? 'border-ok-border bg-ok-soft text-ok'
                : 'border-warn-border bg-warn-soft text-warn'
            }`}
          >
            <span className="inline-flex items-center gap-1.5 font-semibold">
              {totalMatches ? (
                <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
              )}
              {totalMatches ? 'Line sum matches stated total' : 'Arithmetic mismatch detected'}
            </span>
            <span className="font-mono text-[11px] tabular-nums">
              sum {formatDollars(computedLineSum)} vs stated{' '}
              {formatDollars(active.totalAmount ?? 0)}
            </span>
          </div>
        ) : null}

        {active.flags.length > 0 ? (
          <div className="rounded-[8px] border border-warn-border bg-warn-soft p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-warn">
              <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
              Anomaly Flags ({active.flags.length})
            </div>
            <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-ink-secondary">
              {active.flags.map((flag, idx) => (
                <li key={`${flag}-${idx}`} className="break-words font-mono text-[11px] text-warn">
                  {flag}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="overflow-hidden rounded-[8px] border border-line">
          <table className="min-w-full divide-y divide-line text-xs">
            <thead className="bg-surface-hover text-left text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              <tr>
                <th className="px-3 py-2">SKU</th>
                <th className="px-3 py-2 text-right">Qty</th>
                <th className="px-3 py-2 text-right">Unit Price</th>
                <th className="px-3 py-2 text-right">Line Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/70">
              {active.lineItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3 py-5 text-center text-xs italic text-ink-muted"
                  >
                    No identifiable line items detected (zero synthetic rows generated).
                  </td>
                </tr>
              ) : (
                active.lineItems.map((item, idx) => (
                  <tr key={`${item.sku}-${idx}`}>
                    <td className="px-3 py-2.5 font-mono font-semibold text-ink">
                      {item.sku}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {item.qty}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {formatDollars(item.unitPrice)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-ink">
                      {formatDollars(item.qty * item.unitPrice)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="text-[11px] text-ink-muted">
          Uploaded by{' '}
          <span className="font-medium text-ink-secondary">{active.createdBy.email}</span>
          {' · '}
          <code className="font-mono">{active.fileName ?? 'inline text'}</code>
          {' · '}
          {formatDateTime(active.createdAt)}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-line pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Document Extraction</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Parse invoice and purchase-order text via{' '}
          <code className="rounded bg-surface-sunk px-1.5 py-0.5 font-mono text-xs text-ink">
            @google/genai
          </code>{' '}
          with strict runtime Zod validation and arithmetic mismatch checks.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Input Console */}
        <form
          onSubmit={(e) => void handleExtract(e)}
          className="flex flex-col rounded-[10px] border border-line bg-surface shadow-[var(--shadow-panel)]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-hover px-5 py-3.5">
            <h2 className="text-sm font-semibold text-ink">Source Document</h2>
            <button
              type="button"
              onClick={() => {
                setSelectedFile(null);
                setError(null);
                setText(SAMPLE_INVOICE);
              }}
              className="inline-flex min-h-[38px] items-center px-2 text-xs font-semibold text-accent hover:text-accent-strong hover:underline"
            >
              Load sample PO
            </button>
          </div>

          <div className="flex flex-1 flex-col gap-4 p-5">
            {error ? (
              <ErrorBanner
                title="Extraction failed"
                code={error.code}
                message={error.message}
                details={error.details}
                onDismiss={() => setError(null)}
              />
            ) : null}

            <div className="flex items-stretch gap-2">
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!submitting) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                className={`flex min-h-[68px] flex-1 items-center gap-3 rounded-[8px] border border-dashed px-4 py-3 text-xs transition-colors focus-within:ring-2 focus-within:ring-accent focus-within:ring-offset-1 ${getDropZoneClass()}`}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-line bg-surface text-accent">
                  {selectedFile ? (
                    <FileText aria-hidden="true" className="h-4 w-4" />
                  ) : (
                    <UploadCloud aria-hidden="true" className="h-4 w-4" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  {selectedFile ? (
                    <>
                      <div className="truncate font-mono text-xs font-semibold text-ink">
                        {selectedFile.name}
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        {Math.ceil(selectedFile.size / 1024)} KB · Ready to upload
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="font-semibold text-ink">
                        Drop .txt or .pdf here, or click to browse
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        Matching extension &amp; MIME type required · Max 5 MB · Text-based PDFs only (OCR for scanned/image-only PDFs is not supported)
                      </div>
                    </>
                  )}
                </div>
                <input
                  type="file"
                  accept=".txt,.pdf,text/plain,application/pdf"
                  disabled={submitting}
                  aria-label="Upload invoice or purchase order file"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    handleFileChange(file);
                    e.target.value = '';
                  }}
                />
              </label>

              {selectedFile ? (
                <button
                  type="button"
                  onClick={() => handleFileChange(null)}
                  aria-label="Clear selected file"
                  className="inline-flex min-w-[44px] items-center justify-center rounded-[8px] border border-danger-border bg-danger-soft text-danger hover:bg-danger/15"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>

            <div className="flex flex-1 flex-col">
              <label htmlFor="doc-text" className="block text-xs font-semibold text-ink-secondary">
                Or paste invoice / purchase-order text
              </label>
              <textarea
                id="doc-text"
                rows={10}
                disabled={Boolean(selectedFile)}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Paste raw invoice or purchase-order text..."
                className="mt-1.5 w-full flex-1 rounded-md border border-line-strong bg-surface px-3 py-2.5 font-mono text-xs leading-relaxed text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15 disabled:bg-surface-sunk disabled:text-ink-muted"
              />
              {selectedFile ? (
                <p className="mt-1.5 text-[11px] text-ink-muted">
                  Using uploaded file — clear the file above to edit pasted text.
                </p>
              ) : null}
            </div>

            <button
              type="submit"
              disabled={submitting || (!selectedFile && text.trim().length < 10)}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileScan aria-hidden="true" className="h-4 w-4" />
              {submitting ? 'Extracting & validating...' : 'Extract Structured Data'}
            </button>
          </div>
        </form>

        {/* Inspection Console */}
        <div className="flex flex-col rounded-[10px] border border-line bg-surface shadow-[var(--shadow-panel)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-hover px-5 py-3">
            <h2 className="text-sm font-semibold text-ink">Validated Output</h2>
            {active ? (
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={active.isMock ? 'amber' : 'emerald'} dot>
                  {active.isMock ? 'Mock Mode' : 'Live Gemini'}
                </Badge>
                <button
                  type="button"
                  onClick={() => void copyExtractionJson(active)}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-md border border-line-strong bg-surface px-2.5 text-[11px] font-semibold text-ink-secondary hover:bg-surface-sunk hover:text-ink"
                >
                  {copiedJson ? (
                    <>
                      <Check aria-hidden="true" className="h-3 w-3 text-ok" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy aria-hidden="true" className="h-3 w-3" />
                      Copy JSON
                    </>
                  )}
                </button>
                <div
                  role="tablist"
                  aria-label="Extraction view mode"
                  className="inline-flex rounded-md border border-line-strong bg-surface-sunk p-0.5 text-[11px] font-semibold"
                >
                  {(
                    [
                      ['structured', 'Fields'],
                      ['json', 'JSON'],
                      ['source', 'Source'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={viewMode === key}
                      onClick={() => setViewMode(key)}
                      className={`min-h-[36px] rounded px-3 transition-colors sm:min-h-[30px] sm:px-2.5 ${
                        viewMode === key
                          ? 'bg-rail text-white'
                          : 'text-ink-secondary hover:text-ink'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex-1 p-5">{renderActiveOutput()}</div>
        </div>
      </div>

      {/* Extraction History */}
      <section className="space-y-3 pt-2">
        <h2 className="text-lg font-semibold tracking-tight text-ink">Extraction History</h2>
        {historyError ? (
          <ErrorBanner message={historyError} />
        ) : historyLoading ? (
          <LoadingState label="Loading extraction history..." />
        ) : history.length === 0 ? (
          <EmptyState
            title="No saved extractions"
            description="Run your first document extraction to build a reviewable history."
          />
        ) : (
          <div className="overflow-hidden rounded-[10px] border border-line bg-surface shadow-[var(--shadow-panel)]">
            {isDesktop ? (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-line text-left text-xs">
                <thead className="bg-surface-hover text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  <tr>
                    <th className="px-4 py-3">Invoice #</th>
                    <th className="px-4 py-3">Vendor</th>
                    <th className="px-4 py-3">Lines</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3">Flags</th>
                    <th className="px-4 py-3">Extracted</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/80">
                  {history.map((item) => {
                    const selected = active?.id === item.id;
                    return (
                      <tr
                        key={item.id}
                        onClick={() => {
                          setActive(item);
                          setViewMode('structured');
                        }}
                        className={`group cursor-pointer transition-colors hover:bg-surface-hover ${
                          selected ? 'bg-accent-soft/60 shadow-[inset_3px_0_0_var(--color-accent)]' : ''
                        }`}
                      >
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            aria-current={selected ? 'true' : undefined}
                            onClick={(e) => {
                              e.stopPropagation();
                              setActive(item);
                              setViewMode('structured');
                            }}
                            className="inline-flex items-center gap-1 font-mono font-semibold text-ink underline-offset-2 group-hover:text-accent group-hover:underline"
                          >
                            {item.invoiceNumber ?? '—'}
                            <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
                          </button>
                        </td>
                        <td className="px-4 py-3 text-ink-secondary">{item.vendor ?? '—'}</td>
                        <td className="px-4 py-3 font-mono tabular-nums">{item.lineItems.length}</td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-ink">
                          {item.totalAmount === null ? '—' : formatDollars(item.totalAmount)}
                        </td>
                        <td className="px-4 py-3">
                          {item.flags.length > 0 ? (
                            <Badge tone="amber">{item.flags.length} flag(s)</Badge>
                          ) : (
                            <Badge tone="emerald">Clean</Badge>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-ink-muted">
                          {formatDateTime(item.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            ) : (
            <ul className="divide-y divide-line">
              {history.map((item) => {
                const selected = active?.id === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setActive(item);
                        setViewMode('structured');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className={`flex w-full flex-col gap-2 p-4 text-left transition-colors ${
                        selected ? 'bg-accent-soft/60 shadow-[inset_3px_0_0_var(--color-accent)]' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-ink">
                          {item.invoiceNumber ?? 'No invoice #'}
                        </span>
                        <span className="font-mono text-xs font-semibold tabular-nums text-ink">
                          {item.totalAmount === null ? '—' : formatDollars(item.totalAmount)}
                        </span>
                      </div>
                      <div className="text-xs text-ink-secondary">{item.vendor ?? 'Unknown vendor'}</div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                        <span>{item.lineItems.length} line(s) · {formatDateTime(item.createdAt)}</span>
                        {item.flags.length > 0 ? (
                          <Badge tone="amber">{item.flags.length} flag(s)</Badge>
                        ) : (
                          <Badge tone="emerald">Clean</Badge>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
            )}

            {historyPagination && historyPagination.totalPages > 1 ? (
              <div className="flex items-center justify-between gap-2 border-t border-line bg-surface-hover px-4 py-2.5 text-xs text-ink-muted">
                <span>
                  Page <strong className="text-ink">{historyPagination.page}</strong> of{' '}
                  {historyPagination.totalPages} ({historyPagination.total} extractions)
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={historyPagination.page <= 1}
                    onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                    className="min-h-[38px] rounded-md border border-line-strong bg-surface px-3 font-medium text-ink-secondary hover:bg-surface-sunk disabled:opacity-40 sm:min-h-[32px]"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={historyPagination.page >= historyPagination.totalPages}
                    onClick={() => setHistoryPage((p) => p + 1)}
                    className="min-h-[38px] rounded-md border border-line-strong bg-surface px-3 font-medium text-ink-secondary hover:bg-surface-sunk disabled:opacity-40 sm:min-h-[32px]"
                  >
                    Next
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
