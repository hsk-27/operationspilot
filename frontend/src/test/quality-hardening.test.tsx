import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { ModalDialog } from '../components/StateViews';
import { AssistantPage } from '../pages/AssistantPage';
import { AuditLogsPage } from '../pages/AuditLogsPage';
import { InventoryPage } from '../pages/InventoryPage';
import { AuthProvider, useAuth } from '../context/AuthContext';
import {
  clearAuthTokens,
  getAccessToken,
  setAuthTokens,
  setSessionExpiredHandler,
  streamSsePost,
} from '../lib/api';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Quality & Reliability Regression Tests', () => {
  beforeEach(() => {
    clearAuthTokens(false);
    vi.restoreAllMocks();
  });

  it('ModalDialog traps Tab and Shift+Tab keyboard focus inside the dialog', async () => {
    const user = userEvent.setup();
    render(
      <div>
        <button type="button">Outside Before</button>
        <ModalDialog title="Trap Test" onClose={() => undefined}>
          <button type="button">First Control</button>
          <button type="button">Last Control</button>
        </ModalDialog>
        <button type="button">Outside After</button>
      </div>,
    );

    const closeBtn = screen.getByRole('button', { name: /close dialog/i });
    const firstBtn = screen.getByRole('button', { name: 'First Control' });
    const lastBtn = screen.getByRole('button', { name: 'Last Control' });

    // Initial focus moves to the first focusable element inside the dialog.
    expect(closeBtn).toHaveFocus();

    await user.tab();
    expect(firstBtn).toHaveFocus();
    await user.tab();
    expect(lastBtn).toHaveFocus();

    // Pressing Tab on the last element wraps back to the first inside the modal.
    await user.tab();
    expect(closeBtn).toHaveFocus();

    // Shift+Tab from the first element wraps to the last inside the modal.
    await user.tab({ shift: true });
    expect(lastBtn).toHaveFocus();
  });

  it('AssistantPage omits failed partial assistant replies from subsequent request history', async () => {
    const user = userEvent.setup();
    const requestBodies: Array<{ message: string; history: Array<{ role: string; text: string }> }> = [];
    let callCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      callCount += 1;
      requestBodies.push(JSON.parse(String(init?.body ?? '{}')));

      if (callCount === 1) {
        const brokenSse = [
          'event: token\ndata: {"text":"Partial failed answer"}\n\n',
          'event: error\ndata: {"code":"AI_TIMEOUT","message":"Upstream timed out"}\n\n',
        ].join('');
        return new Response(new TextEncoder().encode(brokenSse), {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }

      const okSse = [
        'event: token\ndata: {"text":"Fresh clean answer"}\n\n',
        'event: done\ndata: {"toolCallsCount":0,"isMock":true}\n\n',
      ].join('');
      return new Response(new TextEncoder().encode(okSse), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    });

    render(
      <MemoryRouter>
        <AssistantPage />
      </MemoryRouter>,
    );

    const input = screen.getByLabelText(/ask operations assistant/i);
    await user.type(input, 'First question');
    await user.click(screen.getByRole('button', { name: /send/i }));
    expect(await screen.findByText(/upstream timed out/i)).toBeInTheDocument();

    await user.type(input, 'Second question');
    await user.click(screen.getByRole('button', { name: /send/i }));
    expect(await screen.findByText('Fresh clean answer')).toBeInTheDocument();

    expect(requestBodies[1]?.history).toEqual([{ role: 'user', text: 'First question' }]);
  });

  it('streamSsePost cancels the underlying reader when an event handler throws', async () => {
    const cancelSpy = vi.fn().mockResolvedValue(undefined);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('event: token\ndata: {"text":"hi"}\n\n'));
      },
      cancel: cancelSpy,
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    );

    await expect(
      streamSsePost(
        '/api/ai/ops-assistant',
        { message: 'hi' },
        {
          onEvent: () => {
            throw new Error('consumer failure');
          },
        },
      ),
    ).rejects.toThrow('consumer failure');

    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  it('InventoryPage ignores stale out-of-order search responses', async () => {
    const user = userEvent.setup();
    let resolveSlowSearch!: (res: Response) => void;
    const slowPromise = new Promise<Response>((resolve) => {
      resolveSlowSearch = resolve;
    });

    document.cookie = 'opspilot_csrf=test-csrf; path=/';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/auth/refresh')) {
        return jsonResponse({
          user: {
            id: 'u-1',
            email: 'admin@opspilot.local',
            name: 'Admin',
            role: 'ADMIN',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          accessToken: 'tok-1',
          csrfToken: 'test-csrf',
        });
      }
      if (url.endsWith('/api/auth/me')) {
        return jsonResponse({
          user: {
            id: 'u-1',
            email: 'admin@opspilot.local',
            name: 'Admin',
            role: 'ADMIN',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        });
      }
      if (url.includes('/api/orders')) {
        return jsonResponse({
          items: [],
          pagination: { page: 1, pageSize: 8, total: 0, totalPages: 1 },
        });
      }
      if (url.includes('search=SLOW')) {
        return slowPromise;
      }
      if (url.includes('search=FAST')) {
        return jsonResponse({
          items: [
            {
              id: 'p-fast',
              sku: 'FAST-SKU-01',
              name: 'Fast Item',
              description: null,
              unitPriceCents: 1000,
              stock: 20,
              lowStockThreshold: 5,
              version: 1,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
          pagination: { page: 1, pageSize: 8, total: 1, totalPages: 1 },
          summary: { totalSkus: 1, lowStockCount: 0, outOfStockCount: 0, totalValueCents: 20000 },
        });
      }
      return jsonResponse({
        items: [],
        pagination: { page: 1, pageSize: 8, total: 0, totalPages: 1 },
        summary: { totalSkus: 0, lowStockCount: 0, outOfStockCount: 0, totalValueCents: 0 },
      });
    });

    render(
      <MemoryRouter>
        <AuthProvider>
          <InventoryPage />
        </AuthProvider>
      </MemoryRouter>,
    );

    const searchInput = await screen.findByLabelText(/search sku or product name/i);
    await user.type(searchInput, 'SLOW');
    await user.click(screen.getByRole('button', { name: /^search$/i }));

    await user.clear(searchInput);
    await user.type(searchInput, 'FAST');
    await user.click(screen.getByRole('button', { name: /^search$/i }));

    expect(await screen.findByText('FAST-SKU-01')).toBeInTheDocument();

    // Now resolve the older SLOW request and flush microtasks — it must NOT overwrite FAST-SKU-01.
    await act(async () => {
      resolveSlowSearch(
        jsonResponse({
          items: [
            {
              id: 'p-slow',
              sku: 'STALE-SKU-99',
              name: 'Stale Item',
              description: null,
              unitPriceCents: 500,
              stock: 1,
              lowStockThreshold: 5,
              version: 1,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
          pagination: { page: 1, pageSize: 8, total: 1, totalPages: 1 },
          summary: { totalSkus: 1, lowStockCount: 1, outOfStockCount: 0, totalValueCents: 500 },
        }),
      );
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(screen.getByText('FAST-SKU-01')).toBeInTheDocument();
    expect(screen.queryByText('STALE-SKU-99')).not.toBeInTheDocument();
  });

  it('ErrorBoundary renders a recovery alert instead of blank screen when a child throws', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    function Boom(): never {
      throw new Error('unexpected render boom');
    }

    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/something went wrong/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reload console/i })).toBeInTheDocument();
    consoleSpy.mockRestore();
  });

  it('AuthContext ignores stale token_refreshed /me responses after sign-out', async () => {
    let resolveMe!: (res: Response) => void;
    const mePromise = new Promise<Response>((resolve) => {
      resolveMe = resolve;
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).endsWith('/api/auth/me')) {
        return mePromise;
      }
      return jsonResponse({}, 404);
    });

    function Probe() {
      const { user } = useAuth();
      return <div data-testid="auth-user">{user ? user.email : 'signed-out'}</div>;
    }

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    // Simulate another tab broadcasting a token refresh, then immediately signing out before /me returns.
    await act(async () => {
      setAuthTokens('stale-tab-token', 'csrf-1', false);
      const ch = new BroadcastChannel('opspilot-auth');
      ch.postMessage({
        type: 'token_refreshed',
        accessToken: 'stale-tab-token',
        csrfToken: 'csrf-1',
      });
      await new Promise((r) => setTimeout(r, 15));
      ch.postMessage({ type: 'signed_out' });
      await new Promise((r) => setTimeout(r, 15));
      resolveMe(
        jsonResponse({
          user: {
            id: 'u-stale',
            email: 'ghost@opspilot.local',
            name: 'Ghost',
            role: 'ADMIN',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        }),
      );
      await new Promise((r) => setTimeout(r, 20));
      ch.close();
    });

    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('signed-out');
    });
  });

  it('ModalDialog prefers focusing the first form field when inputs are present', () => {
    render(
      <ModalDialog title="Form Focus Test" onClose={() => undefined}>
        <label htmlFor="sku-field">SKU</label>
        <input id="sku-field" type="text" />
      </ModalDialog>,
    );
    expect(screen.getByLabelText('SKU')).toHaveFocus();
  });

  it('AuditLogsPage rejects malformed 409 responses instead of showing a fake mismatch banner', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).includes('/api/audit-logs/verify')) {
        return jsonResponse({ error: { code: 'CONFLICT', message: 'Proxy conflict' } }, 409);
      }
      return jsonResponse({
        items: [],
        pagination: { page: 1, pageSize: 20, total: 0, totalPages: 1 },
      });
    });

    render(
      <MemoryRouter>
        <AuditLogsPage />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole('button', { name: /verify hash chain/i }));
    expect(await screen.findByText(/unexpected audit verification response/i)).toBeInTheDocument();
    expect(screen.queryByText(/integrity failure/i)).not.toBeInTheDocument();
  });

  it('streamSsePost clears tokens and fires session-expired on 401 when CSRF cookie is missing', async () => {
    const expiredSpy = vi.fn();
    setSessionExpiredHandler(expiredSpy);
    setAuthTokens('expired-access', 'old-csrf', false);
    document.cookie = 'opspilot_csrf=; Max-Age=0; path=/';
    // Force missing document.cookie CSRF; readCsrfToken falls back to memoryCsrfToken unless cleared.
    clearAuthTokens(false);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }, 401),
    );

    await expect(
      streamSsePost('/api/ai/ops-assistant', { message: 'hi' }, { onEvent: () => undefined }),
    ).rejects.toThrow(/Expired/i);
    expect(expiredSpy).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBeNull();
  });
});
