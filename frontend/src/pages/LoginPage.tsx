import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { API_BASE, ApiError } from '../lib/api';
import type { HealthResponse } from '../types/api';
import { AuthShell } from '../components/AuthShell';
import { RoleBadge } from '../components/Badge';
import { ErrorBanner } from '../components/StateViews';

const SHOW_DEMO_ACCOUNTS =
  import.meta.env.DEV || import.meta.env.VITE_SHOW_DEMO_ACCOUNTS === 'true';

const DEMO_ACCOUNTS = [
  { role: 'ADMIN', email: 'admin@opspilot.local', password: 'AdminPass123!' },
  { role: 'OPERATOR', email: 'operator@opspilot.local', password: 'OperatorPass123!' },
  { role: 'VIEWER', email: 'viewer@opspilot.local', password: 'ViewerPass123!' },
] as const;

export function LoginPage() {
  const { login, user, loading, authNotice, clearAuthNotice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const rawFrom = (location.state as { from?: string } | null)?.from;
  const from =
    rawFrom && rawFrom.startsWith('/') && !rawFrom.startsWith('//') && !rawFrom.startsWith('/\\')
      ? rawFrom
      : '/inventory';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE}/health`)
      .then((r) => r.json() as Promise<HealthResponse>)
      .then((d) => {
        if (active) setHealth(d);
      })
      .catch(() => {
        if (active) setHealth(null);
      });
    return () => {
      active = false;
    };
  }, []);

  if (!loading && user) {
    return <Navigate to={from} replace />;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate(from, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ code: err.code, message: err.message });
      } else {
        setError({ message: 'Unable to reach the server. Please try again.' });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell>
      <div className="rounded-[10px] border border-line bg-surface p-6 shadow-[var(--shadow-panel)] sm:p-7">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-ink">Sign in</h1>
            <p className="mt-1 text-sm text-ink-muted">
              Enter your workspace credentials to continue.
            </p>
          </div>
          {health ? (
            <span
              role="status"
              title={`Database: ${health.database}`}
              className={`mt-1 inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ring-1 ring-inset ${
                health.database === 'up'
                  ? 'bg-ok-soft text-ok ring-ok-border'
                  : 'bg-danger-soft text-danger ring-danger-border'
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  health.database === 'up' ? 'bg-ok' : 'bg-danger'
                }`}
              />
              {health.database === 'up' ? 'ONLINE' : 'DB DOWN'}
            </span>
          ) : null}
        </div>

        {authNotice && !error ? (
          <div className="mt-4">
            <ErrorBanner
              title="Session notice"
              message={authNotice}
              onDismiss={clearAuthNotice}
            />
          </div>
        ) : null}

        {error ? (
          <div className="mt-4">
            <ErrorBanner title="Sign in failed" code={error.code} message={error.message} />
          </div>
        ) : null}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="email" className="block text-xs font-semibold text-ink-secondary">
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="operator@opspilot.local"
              className="mt-1.5 min-h-[44px] w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-sm text-ink transition-colors placeholder:text-ink-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-semibold text-ink-secondary">
              Password
            </label>
            <div className="relative mt-1.5">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="min-h-[44px] w-full rounded-md border border-line-strong bg-surface py-2 pl-3 pr-11 text-sm text-ink transition-colors placeholder:text-ink-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
              />
              <button
                type="button"
                aria-pressed={showPassword}
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-1 top-1 flex min-h-[36px] min-w-[36px] items-center justify-center rounded text-ink-muted hover:bg-surface-sunk hover:text-ink"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[44px] w-full rounded-md bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className="mt-5 border-t border-line pt-3 text-center text-xs text-ink-muted">
          Need a VIEWER account?{' '}
          <Link to="/register" className="inline-flex min-h-[36px] items-center font-semibold text-accent hover:text-accent-strong hover:underline">
            Create an account
          </Link>
        </p>
      </div>

      {SHOW_DEMO_ACCOUNTS ? (
        <div className="mt-4 rounded-[10px] border border-line bg-surface p-4 shadow-[var(--shadow-panel)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
              Local Demo Accounts
            </span>
            {health ? (
              <span className="font-mono text-[10px] font-semibold text-ink-muted">
                {health.mockAiMode ? 'MOCK AI' : 'LIVE GEMINI'}
              </span>
            ) : null}
          </div>
          <div className="mt-2.5 space-y-1.5">
            {DEMO_ACCOUNTS.map((acct) => (
              <button
                key={acct.email}
                type="button"
                onClick={() => {
                  setEmail(acct.email);
                  setPassword(acct.password);
                  setError(null);
                }}
                className="flex min-h-[40px] w-full min-w-0 items-center justify-between gap-2 rounded-md border border-line bg-surface-hover px-3 py-1.5 text-left text-xs transition-colors hover:border-accent-border hover:bg-accent-soft/50"
              >
                <span className="truncate font-mono text-ink-secondary">{acct.email}</span>
                <RoleBadge role={acct.role} />
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </AuthShell>
  );
}
