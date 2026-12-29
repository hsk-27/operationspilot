const USD_FORMATTER = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function formatCents(cents: number): string {
  return USD_FORMATTER.format(cents / 100);
}

export function formatDollars(dollars: number): string {
  return USD_FORMATTER.format(dollars);
}

export function formatDateTime(iso: string): string {
  return DATE_TIME_FORMATTER.format(new Date(iso));
}

export function generateIdempotencyKey(prefix = 'ord'): string {
  const random = crypto.randomUUID().replaceAll('-', '').slice(0, 16);
  return `${prefix}-${random}`;
}
