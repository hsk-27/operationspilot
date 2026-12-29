import { useEffect, useId, useRef, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Inbox, Loader2, X } from 'lucide-react';

export function LoadingState({ label = 'Loading data...' }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center gap-3 rounded-[10px] border border-line bg-surface py-12 text-sm text-ink-muted shadow-[var(--shadow-panel)]"
    >
      <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-accent" />
      <span className="font-medium">{label}</span>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-[10px] border border-dashed border-line-strong bg-surface/70 px-6 py-11 text-center">
      <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-line bg-surface text-ink-muted">
        {icon ?? <Inbox aria-hidden="true" className="h-5 w-5" />}
      </div>
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-ink-muted">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function NoticeBanner({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-between gap-3 rounded-[10px] border border-ok-border bg-ok-soft px-4 py-2.5 text-xs text-ink"
    >
      <span className="inline-flex min-w-0 items-center gap-2 font-medium text-ok">
        <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span className="break-words">{message}</span>
      </span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notice"
        className="inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-md text-ok hover:bg-ok/10 sm:min-h-[28px] sm:min-w-0 sm:px-2"
      >
        <X className="h-3.5 w-3.5 sm:hidden" />
        <span className="hidden text-xs font-semibold sm:inline">Dismiss</span>
      </button>
    </div>
  );
}

function renderFormattedDetails(code: string | undefined, details: unknown): ReactNode {
  if (details === undefined || details === null) {
    return null;
  }

  if (
    code === 'INSUFFICIENT_STOCK' &&
    typeof details === 'object' &&
    'shortages' in details &&
    Array.isArray((details as { shortages?: unknown }).shortages)
  ) {
    const shortages = (
      details as {
        shortages: Array<{ sku?: string; requested?: number; available?: number }>;
      }
    ).shortages;
    return (
      <ul className="mt-2 space-y-1 rounded-md border border-danger-border bg-surface px-3 py-2 text-xs text-ink">
        {shortages.map((s, idx) => (
          <li key={`${s.sku ?? 'item'}-${idx}`} className="flex flex-wrap items-center gap-x-2">
            <span className="font-mono font-semibold text-danger">{s.sku ?? 'SKU'}</span>
            <span className="text-ink-secondary">
              requested <strong className="text-ink tabular-nums">{s.requested ?? '?'}</strong>, available{' '}
              <strong className="text-ink tabular-nums">{s.available ?? 0}</strong>
            </span>
          </li>
        ))}
      </ul>
    );
  }

  if (
    code === 'INSUFFICIENT_STOCK' &&
    typeof details === 'object' &&
    'sku' in details &&
    'currentStock' in details
  ) {
    const d = details as {
      sku?: string;
      currentStock?: number;
      delta?: number;
      resultingStock?: number;
    };
    return (
      <p className="mt-2 rounded-md border border-danger-border bg-surface px-2.5 py-1.5 text-xs text-ink-secondary">
        <span className="font-mono font-semibold text-danger">{d.sku}</span>: current{' '}
        <strong className="text-ink tabular-nums">{d.currentStock}</strong>, adjustment{' '}
        <strong className="text-ink tabular-nums">{d.delta}</strong> would result in{' '}
        <strong className="text-ink tabular-nums">{d.resultingStock}</strong>.
      </p>
    );
  }

  if (
    Array.isArray(details) &&
    details.every((item) => typeof item === 'object' && item !== null && 'message' in item)
  ) {
    const issues = details as Array<{ path?: string; message: string }>;
    return (
      <ul className="mt-2 list-inside list-disc space-y-0.5 rounded-md border border-danger-border bg-surface px-3 py-2 text-xs text-ink-secondary">
        {issues.map((issue, idx) => (
          <li key={`${issue.path ?? 'field'}-${idx}`}>
            {issue.path ? <code className="font-mono font-semibold text-danger">{issue.path}</code> : null}
            {issue.path ? ': ' : ''}
            {issue.message}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <pre className="mt-2 max-h-40 overflow-auto rounded-md border border-danger-border bg-surface p-2 font-mono text-xs text-danger">
      {JSON.stringify(details, null, 2)}
    </pre>
  );
}

export function ErrorBanner({
  title = 'Request failed',
  message,
  code,
  details,
  onDismiss,
}: {
  title?: string;
  message: string;
  code?: string;
  details?: unknown;
  onDismiss?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-[10px] border border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger"
    >
      <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-ink">{title}</span>
          {code ? (
            <code className="rounded bg-danger/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-danger">
              {code}
            </code>
          ) : null}
        </div>
        <p className="mt-0.5 break-words text-xs leading-relaxed text-danger">{message}</p>
        {renderFormattedDetails(code, details)}
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss error"
          className="inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-md text-danger hover:bg-danger/10 sm:min-h-[28px] sm:min-w-0 sm:px-2"
        >
          <X className="h-3.5 w-3.5 sm:hidden" />
          <span className="hidden text-xs font-semibold sm:inline">Dismiss</span>
        </button>
      ) : null}
    </div>
  );
}

/**
 * Accessible modal dialog with Escape handling, backdrop dismissal, and focus restoration.
 */
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function ModalDialog({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Prefer focusing the first form field when present; fall back to the first control (e.g. Close button).
    const firstField = panelRef.current?.querySelector<HTMLElement>(
      'input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
    );
    const firstInput =
      firstField ?? panelRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
    firstInput?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key === 'Tab' && panelRef.current) {
        const focusable = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.getAttribute('aria-hidden') !== 'true');
        if (focusable.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        const active = document.activeElement;
        if (event.shiftKey && (active === first || !panelRef.current.contains(active))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (active === last || !panelRef.current.contains(active))) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-rail/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="animate-modal-in max-h-[92vh] w-full overflow-y-auto rounded-t-xl border border-line bg-surface shadow-[var(--shadow-raised)] sm:max-w-lg sm:rounded-[10px]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold tracking-tight text-ink">
              {title}
            </h2>
            {subtitle ? <p className="mt-0.5 text-xs text-ink-muted">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-surface-sunk hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
