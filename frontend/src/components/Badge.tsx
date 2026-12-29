import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import type { OrderStatus, Role } from '../types/api';

type BadgeTone = 'slate' | 'emerald' | 'amber' | 'red' | 'blue' | 'teal';

const toneClasses: Record<BadgeTone, string> = {
  slate: 'bg-surface-sunk text-ink-secondary ring-line-strong/80',
  emerald: 'bg-ok-soft text-ok ring-ok-border',
  amber: 'bg-warn-soft text-warn ring-warn-border',
  red: 'bg-danger-soft text-danger ring-danger-border',
  blue: 'bg-info-soft text-info ring-info-border',
  teal: 'bg-accent-soft text-accent-strong ring-accent-border',
};

const dotClasses: Record<BadgeTone, string> = {
  slate: 'bg-ink-muted',
  emerald: 'bg-ok',
  amber: 'bg-warn',
  red: 'bg-danger',
  blue: 'bg-info',
  teal: 'bg-accent',
};

const ROLE_DARK_CLASSES: Record<Role, string> = {
  ADMIN: 'bg-[#0f5e63]/35 text-[#9ee0e3] ring-[#2c8c92]/60',
  OPERATOR: 'bg-[#1d4e89]/35 text-[#b5d4f7] ring-[#3b72b4]/60',
  VIEWER: 'bg-white/10 text-rail-text ring-white/20',
};

const ROLE_TONE: Record<Role, BadgeTone> = {
  ADMIN: 'teal',
  OPERATOR: 'blue',
  VIEWER: 'slate',
};

const ORDER_STATUS_TONE: Record<OrderStatus, BadgeTone> = {
  PENDING: 'amber',
  CONFIRMED: 'blue',
  FULFILLED: 'emerald',
  CANCELLED: 'red',
};

export function Badge({
  tone = 'slate',
  dot = false,
  className = '',
  children,
}: {
  tone?: BadgeTone;
  dot?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold tracking-tight ring-1 ring-inset ${toneClasses[tone]} ${className}`}
    >
      {dot ? <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClasses[tone]}`} /> : null}
      {children}
    </span>
  );
}

export function RoleBadge({ role, onDark = false }: { role: Role; onDark?: boolean }) {
  if (onDark) {
    return (
      <span
        className={`inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider ring-1 ring-inset ${ROLE_DARK_CLASSES[role]}`}
      >
        {role}
      </span>
    );
  }

  return (
    <Badge tone={ROLE_TONE[role]} className="font-mono text-[10px] tracking-wider">
      {role}
    </Badge>
  );
}

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return (
    <Badge tone={ORDER_STATUS_TONE[status]} dot>
      {status}
    </Badge>
  );
}

export function StockBadge({ stock, threshold }: { stock: number; threshold: number }) {
  if (stock === 0) {
    return (
      <Badge tone="red">
        <XCircle aria-hidden="true" className="h-3 w-3 shrink-0" />
        Out of stock
      </Badge>
    );
  }
  if (stock <= threshold) {
    return (
      <Badge tone="amber">
        <AlertTriangle aria-hidden="true" className="h-3 w-3 shrink-0" />
        Low stock
      </Badge>
    );
  }
  return (
    <Badge tone="emerald">
      <CheckCircle2 aria-hidden="true" className="h-3 w-3 shrink-0" />
      Healthy
    </Badge>
  );
}
