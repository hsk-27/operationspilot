import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch, apiFetchWithHeaders } from '../lib/api';
import { formatCents, generateIdempotencyKey } from '../lib/format';
import { useIsDesktop, useMediaQuery } from '../lib/useMediaQuery';
import type {
  InventorySummary,
  Order,
  OrderStatus,
  OrdersListResponse,
  Pagination,
  Product,
  ProductsListResponse,
} from '../types/api';
import { StockBadge } from '../components/Badge';
import {
  CheckoutPanel,
  type CartItem,
  type CheckoutSuccessState,
} from '../components/CheckoutPanel';
import {
  CancelOrderModal,
  CreateSkuModal,
  StockAdjustModal,
  StockMeter,
  type FormErrorState,
} from '../components/InventoryModals';
import { OrdersTable } from '../components/OrdersTable';
import { EmptyState, ErrorBanner, LoadingState, NoticeBanner } from '../components/StateViews';

const IDEMPOTENCY_REGEX = /^[A-Za-z0-9._:-]{8,128}$/;

export function InventoryPage() {
  const { hasRole } = useAuth();
  const canManage = hasRole('ADMIN', 'OPERATOR');
  const isDesktop = useIsDesktop();
  const showOrdersTable = useMediaQuery('(min-width: 1200px)', true);

  // Inventory list state
  const [products, setProducts] = useState<Product[]>([]);
  const [summary, setSummary] = useState<InventorySummary | null>(null);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [knownProducts, setKnownProducts] = useState<Map<string, Product>>(() => new Map());
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<FormErrorState | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Recent orders state
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersPagination, setOrdersPagination] = useState<Pagination | null>(null);
  const [ordersPage, setOrdersPage] = useState(1);
  const [orderStatusFilter, setOrderStatusFilter] = useState<'' | OrderStatus>('');
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [ordersError, setOrdersError] = useState<FormErrorState | null>(null);
  const [updatingOrderIds, setUpdatingOrderIds] = useState<Set<string>>(() => new Set());
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [cancelError, setCancelError] = useState<FormErrorState | null>(null);

  // Stock adjustment modal
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [adjustDelta, setAdjustDelta] = useState('10');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustBusy, setAdjustBusy] = useState(false);
  const [adjustError, setAdjustError] = useState<FormErrorState | null>(null);

  // Create SKU modal
  const [showCreateSku, setShowCreateSku] = useState(false);
  const [newSku, setNewSku] = useState('');
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPrice, setNewPrice] = useState('45.00');
  const [newStock, setNewStock] = useState('25');
  const [newThreshold, setNewThreshold] = useState('10');
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<FormErrorState | null>(null);

  // Multi-SKU Checkout state
  const [cart, setCart] = useState<CartItem[]>([]);
  const [orderNotes, setOrderNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState<FormErrorState | null>(null);
  const [checkoutSuccess, setCheckoutSuccess] = useState<CheckoutSuccessState | null>(null);
  const [copiedOrderNum, setCopiedOrderNum] = useState(false);

  const productsReqSeq = useRef(0);
  const catalogReqSeq = useRef(0);
  const ordersReqSeq = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const mergeKnownProducts = useCallback((incoming: Product[]) => {
    setKnownProducts((prev) => {
      const next = new Map(prev);
      for (const item of incoming) {
        next.set(item.id, item);
      }
      return next;
    });
  }, []);

  const fetchProducts = useCallback(async () => {
    const reqId = ++productsReqSeq.current;
    setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: '8',
      });
      if (searchQuery) params.set('search', searchQuery);
      if (lowStockOnly) params.set('lowStockOnly', 'true');

      const paged = await apiFetch<ProductsListResponse>(`/api/products?${params.toString()}`);
      if (reqId !== productsReqSeq.current) return;
      setProducts(paged.items);
      mergeKnownProducts(paged.items);
      setPagination(paged.pagination);
      setSummary(paged.summary);
    } catch (err) {
      if (reqId !== productsReqSeq.current) return;
      if (err instanceof ApiError) {
        setLoadError({ code: err.code, message: err.message, details: err.details });
      } else {
        setLoadError({ message: 'Failed to load inventory.' });
      }
    } finally {
      if (reqId === productsReqSeq.current) {
        setLoading(false);
      }
    }
  }, [page, searchQuery, lowStockOnly]);

  const fetchCatalog = useCallback(async () => {
    const reqId = ++catalogReqSeq.current;
    try {
      const catalog = await apiFetch<ProductsListResponse>('/api/products?page=1&pageSize=100');
      if (reqId !== catalogReqSeq.current) return;
      mergeKnownProducts(catalog.items);
    } catch (err) {
      if (reqId !== catalogReqSeq.current) return;
      // Surface catalog lookup errors so cart labels/totals never fail silently.
      if (err instanceof ApiError) {
        setCheckoutError((prev) => prev ?? { code: err.code, message: err.message });
      } else {
        setCheckoutError((prev) => prev ?? { message: 'Failed to load catalog pricing for checkout.' });
      }
    }
  }, []);

  const fetchOrders = useCallback(async () => {
    const reqId = ++ordersReqSeq.current;
    setOrdersLoading(true);
    setOrdersError(null);
    try {
      const params = new URLSearchParams({
        page: String(ordersPage),
        pageSize: '8',
      });
      if (orderStatusFilter) params.set('status', orderStatusFilter);

      const res = await apiFetch<OrdersListResponse>(`/api/orders?${params.toString()}`);
      if (reqId !== ordersReqSeq.current) return;
      setOrders(res.items);
      setOrdersPagination(res.pagination);
    } catch (err) {
      if (reqId !== ordersReqSeq.current) return;
      if (err instanceof ApiError) {
        setOrdersError({ code: err.code, message: err.message });
      } else {
        setOrdersError({ message: 'Failed to load orders.' });
      }
    } finally {
      if (reqId === ordersReqSeq.current) {
        setOrdersLoading(false);
      }
    }
  }, [ordersPage, orderStatusFilter]);

  useEffect(() => {
    void fetchProducts();
  }, [fetchProducts]);

  useEffect(() => {
    void fetchCatalog();
  }, [fetchCatalog]);

  useEffect(() => {
    void fetchOrders();
  }, [fetchOrders]);

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    setPage(1);
    setSearchQuery(searchInput.trim());
  }

  function addToCart(product: Product) {
    setCheckoutSuccess(null);
    setCheckoutError(null);
    mergeKnownProducts([product]);
    setCart((prev) => {
      const existing = prev.find((item) => item.productId === product.id);
      if (existing) {
        return prev.map((item) =>
          item.productId === product.id
            ? { ...item, quantity: item.quantity + 1 }
            : item,
        );
      }
      return [...prev, { productId: product.id, quantity: 1 }];
    });
  }

  function updateCartQty(productId: string, qty: number) {
    if (!Number.isFinite(qty) || qty < 1) return;
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId ? { ...item, quantity: Math.floor(qty) } : item,
      ),
    );
  }

  function removeFromCart(productId: string) {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
  }

  const cartProductsById = knownProducts;
  const estimatedTotalCents = useMemo(
    () =>
      cart.reduce((sum, item) => {
        const product = cartProductsById.get(item.productId);
        return sum + (product ? product.unitPriceCents * item.quantity : 0);
      }, 0),
    [cart, cartProductsById],
  );

  const trimmedIdempotencyKey = idempotencyKey.trim();
  const idempotencyKeyInvalid =
    trimmedIdempotencyKey.length > 0 && !IDEMPOTENCY_REGEX.test(trimmedIdempotencyKey);

  // Derived proportional distribution from live inventory summary (no fabricated figures)
  const totalSkus = summary?.totalSkus ?? 0;
  const outCount = summary?.outOfStockCount ?? 0;
  const lowOnlyCount = Math.max(0, (summary?.lowStockCount ?? 0) - outCount);
  const healthyCount = Math.max(0, totalSkus - outCount - lowOnlyCount);
  const healthyPct = totalSkus > 0 ? (healthyCount / totalSkus) * 100 : 0;
  const lowPct = totalSkus > 0 ? (lowOnlyCount / totalSkus) * 100 : 0;
  const outPct = totalSkus > 0 ? (outCount / totalSkus) * 100 : 0;

  async function handleCheckout(e: FormEvent) {
    e.preventDefault();
    if (cart.length === 0 || idempotencyKeyInvalid || checkoutBusy) return;

    setCheckoutBusy(true);
    setCheckoutError(null);
    setCheckoutSuccess(null);
    setCopiedOrderNum(false);
    try {
      const { data, headers } = await apiFetchWithHeaders<{ order: Order }>('/api/orders', {
        method: 'POST',
        headers: trimmedIdempotencyKey ? { 'Idempotency-Key': trimmedIdempotencyKey } : undefined,
        body: JSON.stringify({
          items: cart,
          ...(orderNotes.trim() ? { notes: orderNotes.trim() } : {}),
        }),
      });

      const replayed = headers.get('Idempotency-Replayed') === 'true';
      setCheckoutSuccess({
        orderNumber: data.order.orderNumber,
        totalCents: data.order.totalCents,
        replayed,
      });
      await Promise.all([fetchProducts(), fetchCatalog(), fetchOrders()]);
    } catch (err) {
      if (err instanceof ApiError) {
        setCheckoutError({ code: err.code, message: err.message, details: err.details });
      } else {
        setCheckoutError({ message: 'Checkout request failed.' });
      }
    } finally {
      setCheckoutBusy(false);
    }
  }

  async function handleStockAdjustment(e: FormEvent) {
    e.preventDefault();
    if (!adjustTarget) return;

    const delta = Number(adjustDelta);
    if (!Number.isInteger(delta) || delta === 0) {
      setAdjustError({ code: 'VALIDATION_ERROR', message: 'Delta must be a non-zero integer.' });
      return;
    }

    setAdjustBusy(true);
    setAdjustError(null);
    setActionNotice(null);
    try {
      const res = await apiFetch<{ product: Product }>(`/api/products/${adjustTarget.id}/stock`, {
        method: 'PATCH',
        body: JSON.stringify({ delta, reason: adjustReason.trim() }),
      });
      setActionNotice(
        `Updated ${res.product.sku} stock to ${res.product.stock} (${delta > 0 ? `+${delta}` : delta}).`,
      );
      setAdjustTarget(null);
      setAdjustReason('');
      setAdjustDelta('10');
      await Promise.all([fetchProducts(), fetchCatalog()]);
    } catch (err) {
      if (err instanceof ApiError) {
        setAdjustError({ code: err.code, message: err.message, details: err.details });
      } else {
        setAdjustError({ message: 'Failed to adjust stock.' });
      }
    } finally {
      setAdjustBusy(false);
    }
  }

  async function handleCreateSku(e: FormEvent) {
    e.preventDefault();
    setCreateBusy(true);
    setCreateError(null);
    setActionNotice(null);
    try {
      const parsedPrice = Number(newPrice);
      const parsedStock = Number(newStock);
      const parsedThreshold = Number(newThreshold);
      if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
        setCreateError({ code: 'VALIDATION_ERROR', message: 'Unit price must be greater than 0.' });
        return;
      }
      if (!Number.isInteger(parsedStock) || parsedStock < 0) {
        setCreateError({ code: 'VALIDATION_ERROR', message: 'Initial stock must be an integer >= 0.' });
        return;
      }
      if (!Number.isInteger(parsedThreshold) || parsedThreshold < 0) {
        setCreateError({ code: 'VALIDATION_ERROR', message: 'Low-stock threshold must be an integer >= 0.' });
        return;
      }

      const res = await apiFetch<{ product: Product }>('/api/products', {
        method: 'POST',
        body: JSON.stringify({
          sku: newSku.trim().toUpperCase(),
          name: newName.trim(),
          ...(newDescription.trim() ? { description: newDescription.trim() } : {}),
          unitPriceCents: Math.round(parsedPrice * 100),
          stock: parsedStock,
          lowStockThreshold: parsedThreshold,
        }),
      });
      setActionNotice(`Created SKU ${res.product.sku} with ${res.product.stock} unit(s) in stock.`);
      setShowCreateSku(false);
      setNewSku('');
      setNewName('');
      setNewDescription('');
      await Promise.all([fetchProducts(), fetchCatalog()]);
    } catch (err) {
      if (err instanceof ApiError) {
        setCreateError({ code: err.code, message: err.message, details: err.details });
      } else {
        setCreateError({ message: 'Failed to create SKU.' });
      }
    } finally {
      setCreateBusy(false);
    }
  }

  async function handleOrderStatusChange(order: Order, nextStatus: 'FULFILLED' | 'CANCELLED') {
    setUpdatingOrderIds((prev) => new Set(prev).add(order.id));
    setOrdersError(null);
    setActionNotice(null);
    try {
      await apiFetch<{ order: Order }>(`/api/orders/${order.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          reason:
            nextStatus === 'CANCELLED'
              ? 'Cancelled from operations console'
              : 'Fulfilled from operations console',
        }),
      });
      setActionNotice(
        nextStatus === 'CANCELLED'
          ? `Order ${order.orderNumber} cancelled and stock restored atomically.`
          : `Order ${order.orderNumber} marked as FULFILLED.`,
      );
      setCancelTarget(null);
      setCancelError(null);
      await Promise.all([fetchOrders(), fetchProducts(), fetchCatalog()]);
    } catch (err) {
      const nextErr: FormErrorState =
        err instanceof ApiError
          ? { code: err.code, message: err.message }
          : { message: 'Failed to update order status.' };
      if (nextStatus === 'CANCELLED') {
        setCancelError(nextErr);
      } else {
        setOrdersError(nextErr);
      }
    } finally {
      setUpdatingOrderIds((prev) => {
        const next = new Set(prev);
        next.delete(order.id);
        return next;
      });
    }
  }

  async function copyOrderNumber(orderNumber: string) {
    try {
      await navigator.clipboard.writeText(orderNumber);
      setCopiedOrderNum(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedOrderNum(false), 1800);
    } catch {
      // Clipboard API unavailable.
    }
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            Inventory &amp; Checkout
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Sorted-SKU row-locked checkout with idempotency keys and role-guarded stock controls.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void fetchProducts();
              void fetchCatalog();
              void fetchOrders();
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3.5 text-xs font-semibold text-ink-secondary shadow-[var(--shadow-panel)] transition-colors hover:bg-surface-hover hover:text-ink"
          >
            <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
            Refresh
          </button>
          {canManage ? (
            <button
              type="button"
              onClick={() => {
                setCreateError(null);
                setShowCreateSku(true);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-accent px-4 text-xs font-semibold text-white shadow-[var(--shadow-panel)] transition-colors hover:bg-accent-hover"
            >
              <Plus aria-hidden="true" className="h-3.5 w-3.5" />
              New SKU
            </button>
          ) : (
            <span className="inline-flex min-h-[40px] items-center rounded-md border border-line bg-surface-sunk px-3 text-xs font-medium text-ink-secondary">
              Read-only stock view (VIEWER)
            </span>
          )}
        </div>
      </div>

      {actionNotice ? (
        <NoticeBanner message={actionNotice} onDismiss={() => setActionNotice(null)} />
      ) : null}

      {/* Inventory Health Ledger Strip */}
      <section
        aria-label="Inventory health summary"
        className="overflow-hidden rounded-[10px] border border-line bg-surface shadow-[var(--shadow-panel)]"
      >
        <div className="grid grid-cols-2 divide-y divide-line sm:grid-cols-[1fr_1fr_1fr_1.45fr] sm:divide-x sm:divide-y-0">
          <div className="p-4 sm:px-5">
            <div className="text-xs font-medium text-ink-muted">Total SKUs</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
              {summary ? summary.totalSkus : '—'}
            </div>
          </div>
          <div className="border-l border-line p-4 sm:border-l-0 sm:px-5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-warn" />
              Low stock (incl. out)
            </div>
            <div
              className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
                summary && summary.lowStockCount > 0 ? 'text-warn' : 'text-ink'
              }`}
            >
              {summary ? summary.lowStockCount : '—'}
            </div>
          </div>
          <div className="p-4 sm:px-5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-danger" />
              Out of stock
            </div>
            <div
              className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
                summary && summary.outOfStockCount > 0 ? 'text-danger' : 'text-ink'
              }`}
            >
              {summary ? summary.outOfStockCount : '—'}
            </div>
          </div>
          <div className="border-l border-line p-4 sm:border-l-0 sm:px-5">
            <div className="text-xs font-medium text-ink-muted">Catalog value</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink xl:text-2xl">
              {summary ? formatCents(summary.totalValueCents) : '—'}
            </div>
          </div>
        </div>

        {/* Real proportional SKU stock distribution bar */}
        {summary && totalSkus > 0 ? (
          <div className="flex flex-wrap items-center gap-3 border-t border-line bg-surface-hover px-4 py-2.5 sm:px-5">
            <div
              aria-label={`Stock distribution: ${healthyCount} healthy, ${lowOnlyCount} low stock, ${outCount} out of stock`}
              className="flex h-2 min-w-[140px] flex-1 overflow-hidden rounded-full bg-surface-sunk"
            >
              {healthyPct > 0 ? (
                <div className="bg-ok transition-[width] duration-300" style={{ width: `${healthyPct}%` }} />
              ) : null}
              {lowPct > 0 ? (
                <div className="bg-warn transition-[width] duration-300" style={{ width: `${lowPct}%` }} />
              ) : null}
              {outPct > 0 ? (
                <div className="bg-danger transition-[width] duration-300" style={{ width: `${outPct}%` }} />
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-ink-muted">
              <span>{healthyCount} healthy</span>
              <span>{lowOnlyCount} low</span>
              <span>{outCount} out</span>
            </div>
          </div>
        ) : null}
      </section>

      {/* Main Split Workspace */}
      <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        {/* SKU Catalog Column */}
        <div className="min-w-0 space-y-3">
          {/* Search & Filter Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <form
              onSubmit={handleSearchSubmit}
              className="flex min-w-0 flex-1 items-center gap-2"
            >
              <div className="relative flex-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                />
                <input
                  type="text"
                  aria-label="Search SKU or product name"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search SKU or name..."
                  className="min-h-[42px] w-full rounded-md border border-line-strong bg-surface py-2 pl-9 pr-9 text-sm text-ink placeholder:text-ink-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
                />
                {searchInput || searchQuery ? (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearchInput('');
                      setSearchQuery('');
                      setPage(1);
                    }}
                    className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded text-ink-muted hover:bg-surface-sunk hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
              <button
                type="submit"
                className="min-h-[42px] shrink-0 rounded-md border border-line-strong bg-surface px-4 text-xs font-semibold text-ink-secondary hover:bg-surface-hover hover:text-ink"
              >
                Search
              </button>
            </form>

            <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-md border border-line-strong bg-surface px-3.5 text-xs font-semibold text-ink-secondary transition-colors hover:bg-surface-hover">
              <input
                type="checkbox"
                checked={lowStockOnly}
                onChange={(e) => {
                  setPage(1);
                  setLowStockOnly(e.target.checked);
                }}
                className="h-4 w-4 rounded border-line-strong accent-accent"
              />
              Low stock only
            </label>
          </div>

          {loadError ? (
            <ErrorBanner
              code={loadError.code}
              message={loadError.message}
              details={loadError.details}
            />
          ) : null}

          {loading ? (
            <LoadingState label="Loading inventory SKUs..." />
          ) : products.length === 0 ? (
            <EmptyState
              title="No matching SKUs"
              description="Try adjusting your search query or disabling the low-stock filter."
              action={
                searchQuery || lowStockOnly ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setSearchQuery('');
                      setLowStockOnly(false);
                      setPage(1);
                    }}
                    className="min-h-[40px] rounded-md border border-line-strong bg-surface px-4 text-xs font-semibold text-ink hover:bg-surface-hover"
                  >
                    Clear filters
                  </button>
                ) : null
              }
            />
          ) : (
            <div className="overflow-hidden rounded-[10px] border border-line bg-surface shadow-[var(--shadow-panel)]">
              {isDesktop ? (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-line text-left text-sm">
                  <thead className="bg-surface-hover text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                    <tr>
                      <th className="px-4 py-3">SKU / Item</th>
                      <th className="px-4 py-3 text-right">Price</th>
                      <th className="px-4 py-3">Stock level</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/80">
                    {products.map((product) => (
                      <tr key={product.id} className="transition-colors hover:bg-surface-hover/80">
                        <td className="px-4 py-3">
                          <div className="font-mono text-xs font-semibold text-ink">
                            {product.sku}
                          </div>
                          <div className="mt-0.5 text-xs text-ink-secondary">{product.name}</div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-medium tabular-nums text-ink">
                          {formatCents(product.unitPriceCents)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <StockMeter stock={product.stock} threshold={product.lowStockThreshold} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <StockBadge stock={product.stock} threshold={product.lowStockThreshold} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {canManage ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setAdjustTarget(product);
                                  setAdjustError(null);
                                  setAdjustDelta('10');
                                  setAdjustReason('');
                                }}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-line-strong bg-surface px-2.5 text-xs font-semibold text-ink-secondary transition-colors hover:bg-surface-sunk hover:text-ink"
                              >
                                <SlidersHorizontal aria-hidden="true" className="h-3 w-3" />
                                Stock
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => addToCart(product)}
                              title={
                                product.stock === 0
                                  ? 'Out of stock — checkout will return 409 INSUFFICIENT_STOCK'
                                  : 'Add to checkout order'
                              }
                              className={`inline-flex min-h-[34px] items-center gap-1 rounded-md px-2.5 text-xs font-semibold transition-colors ${
                                product.stock === 0
                                  ? 'border border-warn-border bg-warn-soft text-warn hover:bg-warn/15'
                                  : 'bg-accent text-white hover:bg-accent-hover'
                              }`}
                            >
                              <Plus aria-hidden="true" className="h-3 w-3" />
                              {product.stock === 0 ? 'Add (0)' : 'Add'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              ) : (
              <ul className="divide-y divide-line">
                {products.map((product) => (
                  <li key={product.id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-semibold text-ink">
                          {product.sku}
                        </div>
                        <div className="mt-0.5 text-sm font-medium text-ink-secondary">
                          {product.name}
                        </div>
                      </div>
                      <div className="shrink-0 font-mono text-sm font-semibold tabular-nums text-ink">
                        {formatCents(product.unitPriceCents)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <StockMeter stock={product.stock} threshold={product.lowStockThreshold} />
                      <StockBadge stock={product.stock} threshold={product.lowStockThreshold} />
                    </div>
                    <div className="flex items-center gap-2">
                      {canManage ? (
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustTarget(product);
                            setAdjustError(null);
                            setAdjustDelta('10');
                            setAdjustReason('');
                          }}
                          className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 text-xs font-semibold text-ink-secondary hover:bg-surface-sunk"
                        >
                          <SlidersHorizontal aria-hidden="true" className="h-3.5 w-3.5" />
                          Stock
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => addToCart(product)}
                        className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold ${
                          product.stock === 0
                            ? 'border border-warn-border bg-warn-soft text-warn'
                            : 'bg-accent text-white hover:bg-accent-hover'
                        }`}
                      >
                        <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                        {product.stock === 0 ? 'Add (0)' : 'Add'}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              )}

              {pagination && pagination.totalPages > 1 ? (
                <div className="flex items-center justify-between gap-2 border-t border-line bg-surface-hover px-4 py-2.5 text-xs text-ink-muted">
                  <span>
                    Page <strong className="text-ink">{pagination.page}</strong> of {pagination.totalPages}{' '}
                    ({pagination.total} SKUs)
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

        <CheckoutPanel
          cart={cart}
          cartProductsById={cartProductsById}
          estimatedTotalCents={estimatedTotalCents}
          idempotencyKey={idempotencyKey}
          idempotencyKeyInvalid={idempotencyKeyInvalid}
          orderNotes={orderNotes}
          checkoutBusy={checkoutBusy}
          checkoutError={checkoutError}
          checkoutSuccess={checkoutSuccess}
          copiedOrderNum={copiedOrderNum}
          onSubmit={(e) => void handleCheckout(e)}
          onDismissError={() => setCheckoutError(null)}
          onUpdateQty={updateCartQty}
          onRemoveItem={removeFromCart}
          onIdempotencyKeyChange={setIdempotencyKey}
          onRegenerateKey={() => setIdempotencyKey(generateIdempotencyKey())}
          onNotesChange={setOrderNotes}
          onCopyOrderNumber={(num) => void copyOrderNumber(num)}
          onResetForNewOrder={() => {
            setCart([]);
            setOrderNotes('');
            setIdempotencyKey(generateIdempotencyKey());
            setCheckoutSuccess(null);
          }}
        />
      </div>

      <OrdersTable
        orders={orders}
        pagination={ordersPagination}
        statusFilter={orderStatusFilter}
        loading={ordersLoading}
        error={ordersError}
        canManage={canManage}
        showTable={showOrdersTable}
        updatingOrderIds={updatingOrderIds}
        expandedOrderId={expandedOrderId}
        onStatusFilterChange={(next) => {
          setOrdersPage(1);
          setOrderStatusFilter(next);
        }}
        onToggleExpand={setExpandedOrderId}
        onFulfill={(order) => void handleOrderStatusChange(order, 'FULFILLED')}
        onRequestCancel={(order) => {
          setCancelError(null);
          setCancelTarget(order);
        }}
        onPageChange={setOrdersPage}
      />

      {/* Modals */}
      {showCreateSku && canManage ? (
        <CreateSkuModal
          newSku={newSku}
          setNewSku={setNewSku}
          newName={newName}
          setNewName={setNewName}
          newDescription={newDescription}
          setNewDescription={setNewDescription}
          newPrice={newPrice}
          setNewPrice={setNewPrice}
          newStock={newStock}
          setNewStock={setNewStock}
          newThreshold={newThreshold}
          setNewThreshold={setNewThreshold}
          createBusy={createBusy}
          createError={createError}
          onSubmit={(e) => void handleCreateSku(e)}
          onClose={() => setShowCreateSku(false)}
        />
      ) : null}

      {adjustTarget && canManage ? (
        <StockAdjustModal
          target={adjustTarget}
          delta={adjustDelta}
          setDelta={setAdjustDelta}
          reason={adjustReason}
          setReason={setAdjustReason}
          busy={adjustBusy}
          error={adjustError}
          onSubmit={(e) => void handleStockAdjustment(e)}
          onClose={() => setAdjustTarget(null)}
        />
      ) : null}

      {cancelTarget && canManage ? (
        <CancelOrderModal
          order={cancelTarget}
          busy={updatingOrderIds.has(cancelTarget.id)}
          error={cancelError}
          onConfirm={() => void handleOrderStatusChange(cancelTarget, 'CANCELLED')}
          onClose={() => {
            setCancelError(null);
            setCancelTarget(null);
          }}
        />
      ) : null}
    </div>
  );
}
