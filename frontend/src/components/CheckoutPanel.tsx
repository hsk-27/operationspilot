import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Minus,
  Plus,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { formatCents } from '../lib/format';
import type { Product } from '../types/api';
import type { FormErrorState } from './InventoryModals';
import { ErrorBanner } from './StateViews';

function CartQtyInput({
  label,
  quantity,
  onCommit,
}: {
  label: string;
  quantity: number;
  onCommit: (qty: number) => void;
}) {
  const [draft, setDraft] = useState(String(quantity));

  useEffect(() => {
    setDraft(String(quantity));
  }, [quantity]);

  return (
    <input
      type="number"
      min={1}
      max={10000}
      aria-label={`Quantity for ${label}`}
      value={draft}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === '') return;
        const parsed = Number(raw);
        if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 10000) {
          onCommit(parsed);
        }
      }}
      onBlur={() => {
        const parsed = Number(draft);
        if (!Number.isInteger(parsed) || parsed < 1) {
          setDraft(String(quantity));
        } else {
          const clamped = Math.min(10000, parsed);
          setDraft(String(clamped));
          if (clamped !== quantity) onCommit(clamped);
        }
      }}
      className="h-9 w-12 border-x border-line text-center font-mono text-xs tabular-nums text-ink focus:outline-none"
    />
  );
}

export interface CartItem {
  productId: string;
  quantity: number;
}

export interface CheckoutSuccessState {
  orderNumber: string;
  totalCents: number;
  replayed: boolean;
}

export function CheckoutPanel({
  cart,
  cartProductsById,
  estimatedTotalCents,
  idempotencyKey,
  idempotencyKeyInvalid,
  orderNotes,
  checkoutBusy,
  checkoutError,
  checkoutSuccess,
  copiedOrderNum,
  onSubmit,
  onDismissError,
  onUpdateQty,
  onRemoveItem,
  onIdempotencyKeyChange,
  onRegenerateKey,
  onNotesChange,
  onCopyOrderNumber,
  onResetForNewOrder,
}: {
  cart: CartItem[];
  cartProductsById: Map<string, Product>;
  estimatedTotalCents: number;
  idempotencyKey: string;
  idempotencyKeyInvalid: boolean;
  orderNotes: string;
  checkoutBusy: boolean;
  checkoutError: FormErrorState | null;
  checkoutSuccess: CheckoutSuccessState | null;
  copiedOrderNum: boolean;
  onSubmit: (e: FormEvent) => void;
  onDismissError: () => void;
  onUpdateQty: (productId: string, qty: number) => void;
  onRemoveItem: (productId: string) => void;
  onIdempotencyKeyChange: (key: string) => void;
  onRegenerateKey: () => void;
  onNotesChange: (notes: string) => void;
  onCopyOrderNumber: (orderNumber: string) => void;
  onResetForNewOrder: () => void;
}) {
  let totalUnits = 0;
  for (const item of cart) {
    totalUnits += item.quantity;
  }

  return (
    <form
      onSubmit={onSubmit}
      className="flex h-fit min-w-0 flex-col rounded-[10px] border border-line bg-surface shadow-[var(--shadow-panel)] xl:sticky xl:top-6"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-hover px-4 py-3.5">
        <div className="flex items-center gap-2">
          <ShoppingCart aria-hidden="true" className="h-4 w-4 text-accent" />
          <h2 className="text-sm font-semibold text-ink">Checkout Order</h2>
        </div>
        <span className="rounded bg-surface-sunk px-2 py-0.5 font-mono text-[11px] font-semibold text-ink-secondary">
          {totalUnits} unit(s)
        </span>
      </div>

      <div className="space-y-4 p-4">
        {checkoutError ? (
          <ErrorBanner
            title="Checkout rejected"
            code={checkoutError.code}
            message={checkoutError.message}
            details={checkoutError.details}
            onDismiss={onDismissError}
          />
        ) : null}

        {checkoutSuccess ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-[8px] border border-ok-border bg-ok-soft p-3.5 text-xs text-ink"
          >
            <div className="flex items-center gap-1.5 font-semibold text-ok">
              <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>
                {checkoutSuccess.replayed ? 'Replayed Idempotent Order' : 'Order Confirmed'}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="font-mono font-medium text-ink">
                {checkoutSuccess.orderNumber} · {formatCents(checkoutSuccess.totalCents)}
              </span>
              <button
                type="button"
                onClick={() => onCopyOrderNumber(checkoutSuccess.orderNumber)}
                className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded border border-ok-border bg-surface px-2 text-[11px] font-semibold text-ok hover:bg-ok/5"
              >
                {copiedOrderNum ? (
                  <>
                    <Check aria-hidden="true" className="h-3 w-3" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy aria-hidden="true" className="h-3 w-3" />
                    Copy
                  </>
                )}
              </button>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onResetForNewOrder}
                className="min-h-[36px] rounded border border-ok-border bg-surface px-2.5 text-[11px] font-semibold text-ok hover:bg-ok/5"
              >
                New Order
              </button>
              <button
                type="submit"
                disabled={cart.length === 0 || checkoutBusy || idempotencyKeyInvalid}
                className="min-h-[36px] rounded border border-ok-border bg-ok/10 px-2.5 text-[11px] font-semibold text-ok hover:bg-ok/20 disabled:cursor-not-allowed disabled:opacity-45"
              >
                Test Replay (same key)
              </button>
            </div>
          </div>
        ) : null}

        {cart.length === 0 ? (
          <div className="rounded-md border border-dashed border-line-strong bg-surface-hover/60 px-4 py-8 text-center text-xs leading-relaxed text-ink-muted">
            Use <strong className="text-ink">+ Add</strong> on any SKU to assemble a multi-line order.
          </div>
        ) : (
          <div className="space-y-2.5">
            {cart.map((item) => {
              const product = cartProductsById.get(item.productId);
              const skuLabel = product?.sku ?? item.productId.slice(0, 8);
              const lineTotal = product ? product.unitPriceCents * item.quantity : 0;
              const exceedsStock = product ? item.quantity > product.stock : false;
              const cardBorder = exceedsStock
                ? 'border-warn-border bg-warn-soft/70'
                : 'border-line bg-surface-hover/60';

              return (
                <div key={item.productId} className={`rounded-md border p-3 ${cardBorder}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-mono text-xs font-semibold text-ink">
                        {skuLabel}
                      </div>
                      <div className="mt-0.5 text-[11px] tabular-nums text-ink-muted">
                        {product
                          ? `${formatCents(product.unitPriceCents)} · ${product.stock} avail`
                          : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.productId)}
                      aria-label={`Remove ${skuLabel}`}
                      className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded text-ink-muted hover:bg-danger-soft hover:text-danger"
                    >
                      <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <div className="inline-flex items-center overflow-hidden rounded-md border border-line-strong bg-surface">
                      <button
                        type="button"
                        aria-label={`Decrease quantity for ${skuLabel}`}
                        disabled={item.quantity <= 1}
                        onClick={() => onUpdateQty(item.productId, item.quantity - 1)}
                        className="flex min-h-[36px] min-w-[36px] items-center justify-center text-ink-secondary hover:bg-surface-sunk disabled:opacity-40"
                      >
                        <Minus aria-hidden="true" className="h-3 w-3" />
                      </button>
                      <CartQtyInput
                        label={skuLabel}
                        quantity={item.quantity}
                        onCommit={(qty) => onUpdateQty(item.productId, qty)}
                      />
                      <button
                        type="button"
                        aria-label={`Increase quantity for ${skuLabel}`}
                        onClick={() => onUpdateQty(item.productId, item.quantity + 1)}
                        className="flex min-h-[36px] min-w-[36px] items-center justify-center text-ink-secondary hover:bg-surface-sunk"
                      >
                        <Plus aria-hidden="true" className="h-3 w-3" />
                      </button>
                    </div>
                    <span className="font-mono text-xs font-semibold tabular-nums text-ink">
                      {formatCents(lineTotal)}
                    </span>
                  </div>

                  {exceedsStock && product ? (
                    <div className="mt-1.5 text-[11px] font-medium text-warn">
                      Exceeds stock ({product.stock} avail) — server returns 409
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="idem-key" className="text-xs font-semibold text-ink-secondary">
              Idempotency-Key
            </label>
            <button
              type="button"
              onClick={onRegenerateKey}
              className="inline-flex min-h-[36px] items-center px-1.5 text-[11px] font-semibold text-accent hover:text-accent-strong hover:underline"
            >
              Regenerate
            </button>
          </div>
          <input
            id="idem-key"
            type="text"
            value={idempotencyKey}
            aria-invalid={idempotencyKeyInvalid}
            onChange={(e) => onIdempotencyKeyChange(e.target.value)}
            className={`mt-1 min-h-[40px] w-full rounded-md border px-2.5 font-mono text-xs text-ink ${
              idempotencyKeyInvalid
                ? 'border-danger bg-danger-soft'
                : 'border-line-strong bg-surface focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15'
            }`}
          />
          {idempotencyKeyInvalid ? (
            <p className="mt-1 text-[11px] text-danger">
              8–128 chars using letters, digits, <code>.</code>, <code>_</code>, <code>:</code>, or <code>-</code>.
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor="order-notes" className="text-xs font-semibold text-ink-secondary">
            Order notes (optional)
          </label>
          <input
            id="order-notes"
            type="text"
            value={orderNotes}
            onChange={(e) => onNotesChange(e.target.value)}
            placeholder="Work order or bay destination"
            className="mt-1 min-h-[40px] w-full rounded-md border border-line-strong bg-surface px-2.5 text-xs text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
          />
        </div>

        <div className="flex items-center justify-between border-t border-line pt-3.5 text-sm">
          <span className="font-medium text-ink-secondary">Estimated Total</span>
          <span className="font-mono text-base font-semibold tabular-nums text-ink">
            {formatCents(estimatedTotalCents)}
          </span>
        </div>

        <button
          type="submit"
          disabled={cart.length === 0 || checkoutBusy || idempotencyKeyInvalid}
          className="min-h-[44px] w-full rounded-md bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
        >
          {checkoutBusy ? 'Submitting atomic checkout...' : 'Place Order'}
        </button>
      </div>
    </form>
  );
}
