import { Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { Role } from '../types/api';
import { LoadingState } from './StateViews';

export function ProtectedRoute({
  children,
  allowedRoles,
}: {
  children: ReactNode;
  allowedRoles?: Role[];
}) {
  const { user, loading, hasRole } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-md items-center justify-center px-4 py-16">
        <div className="w-full">
          <LoadingState label="Verifying active session..." />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        state={{ from: `${location.pathname}${location.search}` }}
        replace
      />
    );
  }

  if (allowedRoles && !hasRole(...allowedRoles)) {
    return (
      <div className="mx-auto max-w-lg py-16">
        <div className="rounded-[10px] border border-warn-border bg-warn-soft p-8 text-center shadow-[var(--shadow-panel)]">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-warn-border bg-surface text-warn">
            <ShieldAlert aria-hidden="true" className="h-6 w-6" />
          </div>
          <p className="mt-4 font-mono text-[11px] font-semibold uppercase tracking-widest text-warn">
            HTTP 403
          </p>
          <h1 className="mt-1 text-lg font-semibold tracking-tight text-ink">
            Access restricted
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
            Your current role (<code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs font-semibold text-ink">{user.role}</code>) does not permit viewing this section. Contact an administrator if elevated access is required.
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
