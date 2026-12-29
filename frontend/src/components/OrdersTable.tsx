import { Fragment } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { formatCents, formatDateTime } from '../lib/format';
import type { Order, OrderStatus, Pagination } from '../types/api';
import { OrderStatusBadge } from './Badge';
import type { FormErrorState } from './InventoryModals';
import { EmptyState, ErrorBanner, LoadingState } from './StateViews';

function formatOrderItemsSummary(order: Order): string {
  return order.items.map((item) => `${item.skuSnapshot} ×${item.quantity}`).join(', ');
}

export function OrdersTable({
  orders,
  pagination,
  statusFilter,
  loading,
  error,
  canManage,
  showTable,
  updatingOrderIds,
  expandedOrderId,
  onStatusFilterChange,
  onToggleExpand,
  onFulfill,
  onRequestCancel,
  onPageChange,
}: {
  orders: Order[];
  pagination: Pagination | null;
  statusFilter: '' | OrderStatus;
  loading: boolean;
  error: FormErrorState | null;
  canManage: boolean;
  showTable: boolean;
  updatingOrderIds: Set<string>;
  expandedOrderId: string | null;
  onStatusFilterChange: (next: '' | OrderStatus) => void;
  onToggleExpand: (orderId: string | null) => void;
  onFulfill: (order: Order) => void;
  onRequestCancel: (order: Order) => void;
  onPageChange: (nextPage: number) => void;
}) {
  return (
    <section className="space-y-3 pt-2">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-ink">Recent Orders</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            {canManage
              ? 'Showing all workspace orders. Cancelling a PENDING or CONFIRMED order restores stock atomically.'
              : 'Scoped to your own orders (VIEWER ownership isolation).'}
          </p>
        </div>
        <select
          aria-label="Filter orders by status"
          value={statusFilter}
          onChange={(e) => onStatusFilterChange(e.target.value as '' | OrderStatus)}
          className="op-select min-h-[40px] rounded-md border border-line-strong bg-surface px-3 text-xs font-medium text-ink"
        >
          <option value="">All statuses</option>
          <option value="PENDING">PENDING</option>
          <option value="CONFIRMED">CONFIRMED</option>
          <option value="FULFILLED">FULFILLED</option>
          <option value="CANCELLED">CANCELLED</option>
        </select>
      </div>

      {error ? <ErrorBanner code={error.code} message={error.message} /> : null}

      {loading ? (
        <LoadingState label="Loading recent orders..." />
      ) : orders.length === 0 ? (
        <EmptyState
          title="No matching orders"
          description="Orders placed through the checkout panel will appear here."
        />
      ) : (
        <div className="overflow-hidden rounded-[10px] border border-line bg-surface shadow-[var(--shadow-panel)]">
          {showTable ? (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-line text-left text-xs">
                <thead className="bg-surface-hover text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  <tr>
                    <th className="w-10 px-2 py-3" aria-label="Details" />
                    <th className="px-3 py-3">Order #</th>
                    <th className="hidden px-3 py-3 xl:table-cell">Requested By</th>
                    <th className="px-3 py-3">Items</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3 text-right">Total</th>
                    <th className="hidden px-3 py-3 xl:table-cell">Created</th>
                    {canManage ? <th className="px-3 py-3 text-right">Actions</th> : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/80">
                  {orders.map((order) => {
                    const canFulfill = order.status === 'CONFIRMED';
                    const canCancel = order.status === 'PENDING' || order.status === 'CONFIRMED';
                    const isUpdating = updatingOrderIds.has(order.id);
                    const isExpanded = expandedOrderId === order.id;

                    return (
                      <Fragment key={order.id}>
                        <tr className="transition-colors hover:bg-surface-hover/80">
                          <td className="px-2 py-2.5">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              aria-label={isExpanded ? 'Collapse order details' : 'Expand order details'}
                              onClick={() => onToggleExpand(isExpanded ? null : order.id)}
                              className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded text-ink-muted hover:bg-surface-sunk hover:text-ink"
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <div className="font-mono font-semibold text-ink">
                              {order.orderNumber}
                            </div>
                            <div className="mt-0.5 text-[11px] text-ink-muted xl:hidden">
                              {order.user.email} · {formatDateTime(order.createdAt)}
                            </div>
                          </td>
                          <td className="hidden px-3 py-3 text-ink-secondary xl:table-cell">
                            {order.user.email}
                          </td>
                          <td className="min-w-[140px] px-3 py-3 font-mono text-ink-secondary">
                            {formatOrderItemsSummary(order)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <OrderStatusBadge status={order.status} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-semibold tabular-nums text-ink">
                            {formatCents(order.totalCents)}
                          </td>
                          <td className="hidden whitespace-nowrap px-3 py-3 text-ink-muted xl:table-cell">
                            {formatDateTime(order.createdAt)}
                          </td>
                          {canManage ? (
                            <td className="whitespace-nowrap px-3 py-3 text-right">
                              {canFulfill || canCancel ? (
                                <div className="inline-flex items-center gap-1.5">
                                  {canFulfill ? (
                                    <button
                                      type="button"
                                      disabled={isUpdating}
                                      onClick={() => onFulfill(order)}
                                      className="min-h-[32px] rounded-md border border-ok-border bg-ok-soft px-2.5 text-[11px] font-semibold text-ok hover:bg-ok/15 disabled:opacity-50"
                                    >
                                      Fulfill
                                    </button>
                                  ) : null}
                                  {canCancel ? (
                                    <button
                                      type="button"
                                      disabled={isUpdating}
                                      onClick={() => onRequestCancel(order)}
                                      className="min-h-[32px] rounded-md border border-danger-border bg-danger-soft px-2.5 text-[11px] font-semibold text-danger hover:bg-danger/15 disabled:opacity-50"
                                    >
                                      Cancel
                                    </button>
                                  ) : null}
                                </div>
                              ) : (
                                <span className="font-mono text-[11px] text-ink-muted">Final</span>
                              )}
                            </td>
                          ) : null}
                        </tr>
                        {isExpanded ? (
                          <tr className="bg-surface-hover">
                            <td colSpan={canManage ? 8 : 7} className="px-6 py-4">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
                                <span>
                                  Requested by <strong className="text-ink">{order.user.name}</strong> ({order.user.role})
                                </span>
                                <span className="font-mono text-[11px] text-ink-muted">ID: {order.id}</span>
                              </div>
                              {order.notes ? (
                                <p className="mt-1.5 text-xs text-ink-secondary">
                                  <strong className="text-ink">Notes:</strong> {order.notes}
                                </p>
                              ) : null}
                              <div className="mt-3 overflow-hidden rounded-md border border-line bg-surface">
                                <table className="min-w-full divide-y divide-line/80 text-xs">
                                  <thead className="bg-surface-hover text-left text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                                    <tr>
                                      <th className="px-3 py-2">SKU</th>
                                      <th className="px-3 py-2">Item</th>
                                      <th className="px-3 py-2 text-right">Qty</th>
                                      <th className="px-3 py-2 text-right">Unit Price</th>
                                      <th className="px-3 py-2 text-right">Line Total</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-line/60">
                                    {order.items.map((item) => (
                                      <tr key={item.id}>
                                        <td className="px-3 py-2 font-mono font-semibold text-ink">
                                          {item.skuSnapshot}
                                        </td>
                                        <td className="px-3 py-2 text-ink-secondary">
                                          {item.nameSnapshot}
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                                          {item.quantity}
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                                          {formatCents(item.unitPriceCents)}
                                        </td>
                                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-ink">
                                          {formatCents(item.lineTotalCents)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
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
              {orders.map((order) => {
                const canFulfill = order.status === 'CONFIRMED';
                const canCancel = order.status === 'PENDING' || order.status === 'CONFIRMED';
                const isUpdating = updatingOrderIds.has(order.id);
                const isExpanded = expandedOrderId === order.id;

                return (
                  <li key={order.id} className="space-y-2.5 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-mono text-xs font-semibold text-ink">
                          {order.orderNumber}
                        </div>
                        <div className="mt-0.5 text-[11px] text-ink-muted">
                          {order.user.email} · {formatDateTime(order.createdAt)}
                        </div>
                      </div>
                      <OrderStatusBadge status={order.status} />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-mono text-ink-secondary">
                        {formatOrderItemsSummary(order)}
                      </span>
                      <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-ink">
                        {formatCents(order.totalCents)}
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => onToggleExpand(isExpanded ? null : order.id)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-line-strong bg-surface-hover px-2.5 text-[11px] font-semibold text-ink-secondary"
                    >
                      {isExpanded ? (
                        <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
                      )}
                      {isExpanded ? 'Hide details' : 'Details'}
                    </button>
                    {isExpanded ? (
                      <div className="space-y-2 rounded-md border border-line bg-surface-hover p-3 text-xs text-ink-secondary">
                        <div className="flex flex-wrap justify-between gap-1">
                          <span>
                            By <strong className="text-ink">{order.user.name}</strong> ({order.user.role})
                          </span>
                          <span className="font-mono text-[10px] text-ink-muted">ID: {order.id.slice(0, 8)}</span>
                        </div>
                        {order.notes ? (
                          <p>
                            <strong className="text-ink">Notes:</strong> {order.notes}
                          </p>
                        ) : null}
                        <ul className="divide-y divide-line/60 rounded border border-line bg-surface">
                          {order.items.map((item) => (
                            <li key={item.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]">
                              <span className="min-w-0 truncate">
                                <span className="font-mono font-semibold text-ink">{item.skuSnapshot}</span>{' '}
                                ×{item.quantity} ({formatCents(item.unitPriceCents)})
                              </span>
                              <span className="shrink-0 font-mono font-semibold text-ink">
                                {formatCents(item.lineTotalCents)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {canManage && (canFulfill || canCancel) ? (
                      <div className="flex gap-2 pt-1">
                        {canFulfill ? (
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() => onFulfill(order)}
                            className="min-h-[40px] flex-1 rounded-md border border-ok-border bg-ok-soft text-xs font-semibold text-ok disabled:opacity-50"
                          >
                            Fulfill
                          </button>
                        ) : null}
                        {canCancel ? (
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() => onRequestCancel(order)}
                            className="min-h-[40px] flex-1 rounded-md border border-danger-border bg-danger-soft text-xs font-semibold text-danger disabled:opacity-50"
                          >
                            Cancel
                          </button>
                        ) : null}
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
                {pagination.totalPages} ({pagination.total} orders)
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => onPageChange(Math.max(1, pagination.page - 1))}
                  className="min-h-[38px] rounded-md border border-line-strong bg-surface px-3 font-medium text-ink-secondary hover:bg-surface-sunk disabled:opacity-40 sm:min-h-[32px]"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => onPageChange(pagination.page + 1)}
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
  );
}
