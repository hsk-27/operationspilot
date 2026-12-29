import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Boxes,
  ExternalLink,
  FileScan,
  LogOut,
  MessageSquareText,
  ScrollText,
  ShieldOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { API_BASE, getApiDocsUrl } from '../lib/api';
import type { HealthResponse } from '../types/api';
import { RoleBadge } from './Badge';

export function BrandMark({
  size = 'md',
  surface = 'dark',
}: {
  size?: 'sm' | 'md' | 'lg';
  surface?: 'dark' | 'light';
}) {
  const dims = size === 'lg' ? 'h-10 w-10' : size === 'sm' ? 'h-7 w-7' : 'h-8 w-8';
  const ring =
    surface === 'dark'
      ? 'ring-1 ring-[#2B3945]'
      : 'ring-1 ring-[#13191E]/10 shadow-[0_1px_2px_rgba(19,25,30,0.12)]';
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={`${dims} shrink-0 rounded-[7px] ${ring}`}
    >
      <rect width="64" height="64" rx="10" fill="#13191E" />
      <path d="M11 18H29V46H11V18ZM17 24V40H23V24H17Z" fill="#FFFFFF" fillRule="evenodd" />
      <path d="M35 18H53V34H41V46H35V18ZM41 23.5V28.5H47V23.5H41Z" fill="#FFFFFF" fillRule="evenodd" />
      <rect x="35" y="40" width="6" height="6" fill="#2AA8AE" />
    </svg>
  );
}

export function Layout() {
  const { user, logout, logoutAll, hasRole } = useAuth();
  const navigate = useNavigate();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    let active = true;
    async function checkHealth() {
      try {
        const res = await fetch(`${API_BASE}/health`);
        const data = (await res.json()) as HealthResponse;
        if (active) setHealth(data);
      } catch {
        if (active) setHealth(null);
      }
    }
    void checkHealth();
    return () => {
      active = false;
    };
  }, []);

  async function handleLogout(allDevices = false) {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      if (allDevices) {
        await logoutAll();
      } else {
        await logout();
      }
      navigate('/login', { replace: true });
    } finally {
      setLoggingOut(false);
    }
  }

  const navItems = [
    { to: '/inventory', label: 'Inventory & Checkout', shortLabel: 'Inventory', icon: Boxes, visible: true },
    { to: '/extractions', label: 'Document Extraction', shortLabel: 'Docs', icon: FileScan, visible: true },
    { to: '/assistant', label: 'Ops Assistant', shortLabel: 'Assistant', icon: MessageSquareText, visible: true },
    {
      to: '/audit-logs',
      label: 'Audit Log',
      shortLabel: 'Audit',
      icon: ScrollText,
      visible: hasRole('ADMIN', 'OPERATOR'),
    },
  ].filter((item) => item.visible);

  const dbUp = health?.database === 'up';

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-rail focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Desktop Graphite Command Rail */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[240px] flex-col border-r border-rail-border bg-rail text-rail-text lg:flex">
        <div className="flex h-16 items-center gap-3 border-b border-rail-border px-5">
          <BrandMark />
          <div className="min-w-0">
            <div className="truncate text-[14px] font-semibold tracking-tight text-white">
              OperationsPilot
            </div>
            <div className="truncate font-mono text-[10px] uppercase tracking-[0.14em] text-rail-muted">
              Control Console
            </div>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 space-y-1 px-3 py-4">
          <div className="px-2.5 pb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-rail-muted">
            Workspace
          </div>
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `group relative flex min-h-[40px] items-center gap-2.5 rounded-[7px] px-3 py-2 text-[13px] font-medium transition-colors ${
                  isActive
                    ? 'bg-rail-raised text-white'
                    : 'text-rail-muted hover:bg-rail-raised/70 hover:text-white'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-[#36b0b6]"
                    />
                  ) : null}
                  <Icon
                    aria-hidden="true"
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? 'text-[#5cd0d5]' : 'text-rail-muted group-hover:text-white'
                    }`}
                  />
                  <span className="truncate">{label}</span>
                </>
              )}
            </NavLink>
          ))}

          <div className="pt-5">
            <div className="px-2.5 pb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-rail-muted">
              Reference
            </div>
            <a
              href={getApiDocsUrl()}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-[40px] items-center justify-between gap-2 rounded-[7px] px-3 py-2 text-[13px] font-medium text-rail-muted transition-colors hover:bg-rail-raised/70 hover:text-white"
            >
              <span className="truncate">OpenAPI Docs</span>
              <ExternalLink aria-hidden="true" className="h-3.5 w-3.5 shrink-0 opacity-75" />
            </a>
          </div>
        </nav>

        {/* System Status Telemetry */}
        <div className="border-t border-rail-border px-4 py-3">
          {health ? (
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-[7px] border border-rail-border bg-rail-raised px-2.5 py-2 text-[11px]"
            >
              <span className="inline-flex items-center gap-2 font-medium text-rail-text">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${dbUp ? 'bg-[#34d399]' : 'bg-[#f87171]'}`}
                />
                {dbUp ? 'DB Online' : 'DB Offline'}
              </span>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                  health.mockAiMode
                    ? 'bg-amber-400/15 text-amber-300'
                    : 'bg-emerald-400/15 text-emerald-300'
                }`}
              >
                {health.mockAiMode ? 'MOCK AI' : 'GEMINI'}
              </span>
            </div>
          ) : (
            <div className="rounded-[7px] border border-rail-border bg-rail-raised px-2.5 py-2 font-mono text-[10px] text-rail-muted">
              Status unavailable
            </div>
          )}
        </div>

        {/* User Footer */}
        {user ? (
          <div className="border-t border-rail-border p-3">
            <div className="rounded-[7px] bg-rail-raised/80 p-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-white">{user.name}</div>
                  <div className="truncate font-mono text-[10px] text-rail-muted">{user.email}</div>
                </div>
                <RoleBadge role={user.role} onDark />
              </div>
              <div className="mt-2.5 flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={loggingOut}
                  onClick={() => void handleLogout(false)}
                  aria-label="Sign out"
                  className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-md border border-rail-border bg-rail px-2.5 text-xs font-medium text-rail-text transition-colors hover:border-rail-muted hover:text-white disabled:opacity-50"
                >
                  <LogOut aria-hidden="true" className="h-3.5 w-3.5" />
                  {loggingOut ? 'Signing out...' : 'Sign out'}
                </button>
                <button
                  type="button"
                  disabled={loggingOut}
                  onClick={() => void handleLogout(true)}
                  title="Sign out from all devices"
                  aria-label="Sign out from all devices"
                  className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-rail-border bg-rail text-rail-muted transition-colors hover:border-[#f87171]/60 hover:text-[#fca5a5] disabled:opacity-50"
                >
                  <ShieldOff aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </aside>

      {/* Mobile / Tablet Header */}
      <header className="sticky top-0 z-30 border-b border-rail-border bg-rail text-rail-text lg:hidden">
        <div className="flex h-14 items-center justify-between gap-2 px-3 sm:px-5">
          <NavLink to="/inventory" className="flex min-h-[40px] min-w-0 items-center gap-2.5">
            <BrandMark size="sm" />
            <span className="truncate text-sm font-semibold tracking-tight text-white">
              OperationsPilot
            </span>
          </NavLink>

          <div className="flex shrink-0 items-center gap-2">
            {health ? (
              <span
                className="hidden items-center gap-1.5 rounded border border-rail-border bg-rail-raised px-2 py-1 font-mono text-[10px] font-semibold text-rail-text sm:inline-flex"
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${dbUp ? 'bg-[#34d399]' : 'bg-[#f87171]'}`}
                />
                {health.mockAiMode ? 'MOCK AI' : 'GEMINI'}
              </span>
            ) : null}
            {user ? <RoleBadge role={user.role} onDark /> : null}
            <a
              href={getApiDocsUrl()}
              target="_blank"
              rel="noreferrer"
              aria-label="OpenAPI Docs"
              title="OpenAPI Docs"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md border border-rail-border bg-rail-raised text-rail-muted hover:text-white"
            >
              <ExternalLink aria-hidden="true" className="h-4 w-4" />
            </a>
            {user ? (
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => void handleLogout(true)}
                aria-label="Sign out from all devices"
                title="Sign out from all devices"
                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md border border-rail-border bg-rail-raised text-rail-muted hover:border-[#f87171]/60 hover:text-[#fca5a5] disabled:opacity-50"
              >
                <ShieldOff aria-hidden="true" className="h-4 w-4" />
              </button>
            ) : null}
            {user ? (
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => void handleLogout(false)}
                aria-label="Sign out"
                title="Sign out"
                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md border border-rail-border bg-rail-raised text-rail-text hover:text-white disabled:opacity-50"
              >
                <LogOut aria-hidden="true" className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        </div>

        <nav
          aria-label="Mobile navigation"
          className="grid auto-cols-fr grid-flow-col gap-1 border-t border-rail-border bg-rail-raised px-1.5 py-1.5 sm:flex sm:px-4"
        >
          {navItems.map(({ to, shortLabel, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `inline-flex min-h-[40px] min-w-0 items-center justify-center gap-1 rounded-md px-1.5 text-[11px] font-medium transition-colors sm:shrink-0 sm:justify-start sm:gap-1.5 sm:px-3 sm:text-xs ${
                  isActive
                    ? 'bg-accent text-white'
                    : 'text-rail-muted hover:bg-rail hover:text-white'
                }`
              }
            >
              <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{shortLabel}</span>
            </NavLink>
          ))}
        </nav>
      </header>

      {/* Main Content Area */}
      <main id="main-content" className="lg:pl-[240px]">
        <div className="mx-auto max-w-[1440px] px-3 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-7">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
