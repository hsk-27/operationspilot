import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/api';
import { AuthShell } from '../components/AuthShell';
import { ErrorBanner } from '../components/StateViews';

export function RegisterPage() {
  const { register, user, loading } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{
    code?: string;
    message: string;
    details?: unknown;
  } | null>(null);

  if (!loading && user) {
    return <Navigate to="/inventory" replace />;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await register(name.trim(), email.trim(), password);
      navigate('/inventory', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ code: err.code, message: err.message, details: err.details });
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
        <h1 className="text-xl font-semibold tracking-tight text-ink">Create account</h1>
        <p className="mt-1 text-sm text-ink-muted">
          New self-registered accounts are assigned the read-only{' '}
          <code className="rounded bg-surface-sunk px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink">
            VIEWER
          </code>{' '}
          role.
        </p>

        {error ? (
          <div className="mt-4">
            <ErrorBanner
              title="Registration failed"
              code={error.code}
              message={error.message}
              details={error.details}
            />
          </div>
        ) : null}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="name" className="block text-xs font-semibold text-ink-secondary">
              Full name
            </label>
            <input
              id="name"
              type="text"
              required
              minLength={2}
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Alex Rivera"
              className="mt-1.5 min-h-[44px] w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-sm text-ink transition-colors placeholder:text-ink-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
            />
          </div>

          <div>
            <label htmlFor="reg-email" className="block text-xs font-semibold text-ink-secondary">
              Email
            </label>
            <input
              id="reg-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="alex@company.com"
              className="mt-1.5 min-h-[44px] w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-sm text-ink transition-colors placeholder:text-ink-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
            />
          </div>

          <div>
            <label htmlFor="reg-password" className="block text-xs font-semibold text-ink-secondary">
              Password
            </label>
            <div className="relative mt-1.5">
              <input
                id="reg-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                aria-describedby="reg-password-hint"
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
            <p id="reg-password-hint" className="mt-1 text-[11px] text-ink-muted">
              Use at least 8 characters.
            </p>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[44px] w-full rounded-md bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? 'Creating account...' : 'Register'}
          </button>
        </form>

        <p className="mt-5 border-t border-line pt-3 text-center text-xs text-ink-muted">
          Already have an account?{' '}
          <Link to="/login" className="inline-flex min-h-[36px] items-center font-semibold text-accent hover:text-accent-strong hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}
