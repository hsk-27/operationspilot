import type { FormEvent } from 'react';
import { formatCents } from '../lib/format';
import type { Order, Product } from '../types/api';
import { ErrorBanner, ModalDialog } from './StateViews';

export interface FormErrorState {
  code?: string;
  message: string;
  details?: unknown;
}

export function StockMeter({ stock, threshold }: { stock: number; threshold: number }) {
  const maxRef = Math.max(threshold * 2, stock, 1);
  const pct = Math.min(100, Math.round((stock / maxRef) * 100));
  const barColor = stock === 0 ? 'bg-danger' : stock <= threshold ? 'bg-warn' : 'bg-ok';

  return (
    <div className="flex items-center gap-2">
      <div
        aria-hidden="true"
        className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-sunk"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-200 ${barColor}`}
          style={{ width: `${Math.max(stock > 0 ? 6 : 0, pct)}%` }}
        />
      </div>
      <span className="font-mono text-xs tabular-nums text-ink">
        <strong className="font-semibold">{stock}</strong>
        <span className="text-ink-muted"> / {threshold}</span>
      </span>
    </div>
  );
}

export function CreateSkuModal({
  newSku,
  setNewSku,
  newName,
  setNewName,
  newDescription,
  setNewDescription,
  newPrice,
  setNewPrice,
  newStock,
  setNewStock,
  newThreshold,
  setNewThreshold,
  createBusy,
  createError,
  onSubmit,
  onClose,
}: {
  newSku: string;
  setNewSku: (v: string) => void;
  newName: string;
  setNewName: (v: string) => void;
  newDescription: string;
  setNewDescription: (v: string) => void;
  newPrice: string;
  setNewPrice: (v: string) => void;
  newStock: string;
  setNewStock: (v: string) => void;
  newThreshold: string;
  setNewThreshold: (v: string) => void;
  createBusy: boolean;
  createError: FormErrorState | null;
  onSubmit: (e: FormEvent) => void;
  onClose: () => void;
}) {
  return (
    <ModalDialog
      title="Create New Inventory SKU"
      subtitle="Add a catalog item with server-enforced stock constraints."
      onClose={onClose}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {createError ? (
          <ErrorBanner
            code={createError.code}
            message={createError.message}
            details={createError.details}
          />
        ) : null}

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <label htmlFor="new-sku-code" className="block text-xs font-semibold text-ink-secondary">
              SKU code
            </label>
            <input
              id="new-sku-code"
              required
              placeholder="SKU (e.g. PUMP-09)"
              value={newSku}
              onChange={(e) => setNewSku(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-md border border-line-strong bg-surface px-3 font-mono text-xs uppercase text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
            />
          </div>

          <div>
            <label htmlFor="new-sku-name" className="block text-xs font-semibold text-ink-secondary">
              Product name
            </label>
            <input
              id="new-sku-name"
              required
              placeholder="Product name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
            />
          </div>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-3">
          <div>
            <label htmlFor="new-sku-price" className="block text-xs font-semibold text-ink-secondary">
              Unit price ($)
            </label>
            <input
              id="new-sku-price"
              required
              type="number"
              step="0.01"
              min="0.01"
              value={newPrice}
              onChange={(e) => setNewPrice(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-md border border-line-strong bg-surface px-3 font-mono text-sm tabular-nums text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
            />
          </div>
          <div>
            <label htmlFor="new-sku-stock" className="block text-xs font-semibold text-ink-secondary">
              Initial stock
            </label>
            <input
              id="new-sku-stock"
              required
              type="number"
              min="0"
              value={newStock}
              onChange={(e) => setNewStock(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-md border border-line-strong bg-surface px-3 font-mono text-sm tabular-nums text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
            />
          </div>
          <div>
            <label htmlFor="new-sku-threshold" className="block text-xs font-semibold text-ink-secondary">
              Low-stock threshold
            </label>
            <input
              id="new-sku-threshold"
              required
              type="number"
              min="0"
              value={newThreshold}
              onChange={(e) => setNewThreshold(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-md border border-line-strong bg-surface px-3 font-mono text-sm tabular-nums text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
            />
          </div>
        </div>

        <div>
          <label htmlFor="new-sku-desc" className="block text-xs font-semibold text-ink-secondary">
            Description (optional)
          </label>
          <input
            id="new-sku-desc"
            placeholder="Specs, voltage, bin notes..."
            value={newDescription}
            onChange={(e) => setNewDescription(e.target.value)}
            className="mt-1 min-h-[42px] w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
          />
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-md border border-line-strong bg-surface px-4 text-xs font-semibold text-ink-secondary hover:bg-surface-hover"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={createBusy}
            className="min-h-[40px] rounded-md bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
          >
            {createBusy ? 'Creating...' : 'Create SKU'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}

export function StockAdjustModal({
  target,
  delta,
  setDelta,
  reason,
  setReason,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  target: Product;
  delta: string;
  setDelta: (v: string) => void;
  reason: string;
  setReason: (v: string) => void;
  busy: boolean;
  error: FormErrorState | null;
  onSubmit: (e: FormEvent) => void;
  onClose: () => void;
}) {
  const numericDelta = Number(delta);
  const projectedStock =
    Number.isInteger(numericDelta) && delta.trim() !== ''
      ? target.stock + numericDelta
      : null;

  return (
    <ModalDialog
      title={`Adjust Stock: ${target.sku}`}
      subtitle={`${target.name} · Current stock ${target.stock} (version ${target.version})`}
      onClose={onClose}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {error ? (
          <ErrorBanner code={error.code} message={error.message} details={error.details} />
        ) : null}

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <label htmlFor="adjust-delta" className="block text-xs font-semibold text-ink-secondary">
              Delta (+ restock / − deduct)
            </label>
            <input
              id="adjust-delta"
              type="number"
              required
              value={delta}
              onChange={(e) => setDelta(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-md border border-line-strong bg-surface px-3 font-mono text-sm tabular-nums text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
            />
          </div>
          <div className="flex flex-col justify-end rounded-md border border-line bg-surface-hover px-3 py-2">
            <span className="text-[11px] font-medium text-ink-muted">Projected stock</span>
            <span
              className={`font-mono text-base font-semibold tabular-nums ${
                projectedStock !== null && projectedStock < 0 ? 'text-danger' : 'text-ink'
              }`}
            >
              {projectedStock === null ? '—' : projectedStock}
            </span>
          </div>
        </div>

        <div>
          <label htmlFor="adjust-reason" className="block text-xs font-semibold text-ink-secondary">
            Audit reason
          </label>
          <input
            id="adjust-reason"
            type="text"
            required
            minLength={3}
            placeholder="e.g. Received shipment PO-2026-8841"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="mt-1 min-h-[42px] w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
          />
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-md border border-line-strong bg-surface px-4 text-xs font-semibold text-ink-secondary hover:bg-surface-hover"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[40px] rounded-md bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
          >
            {busy ? 'Applying...' : 'Apply Adjustment'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}

export function CancelOrderModal({
  order,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  order: Order;
  busy: boolean;
  error?: FormErrorState | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <ModalDialog
      title={`Cancel order ${order.orderNumber}?`}
      subtitle="This transition is terminal and cannot be undone."
      onClose={onClose}
    >
      <div className="space-y-4 text-sm text-ink-secondary">
        {error ? <ErrorBanner code={error.code} message={error.message} /> : null}
        <p className="leading-relaxed">
          Cancelling this <strong className="text-ink">{order.status}</strong> order ({formatCents(order.totalCents)}) will atomically restore the reserved units back into inventory stock and record a hash-chained audit entry.
        </p>
        <div className="rounded-md border border-line bg-surface-hover px-3 py-2 font-mono text-xs text-ink">
          {order.items.map((item) => `${item.skuSnapshot} ×${item.quantity}`).join(', ')}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-md border border-line-strong bg-surface px-4 text-xs font-semibold text-ink-secondary hover:bg-surface-hover"
          >
            Keep Order
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="min-h-[40px] rounded-md bg-danger px-4 text-xs font-semibold text-white hover:bg-danger/90 disabled:opacity-60"
          >
            {busy ? 'Cancelling...' : 'Confirm Cancellation'}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
