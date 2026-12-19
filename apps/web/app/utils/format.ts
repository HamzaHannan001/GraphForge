const numberFormat = new Intl.NumberFormat('en-US');
const decimalFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** 15000 -> "15,000" */
export function formatCount(value: number): string {
  return numberFormat.format(value);
}

/** 1.2345 -> "1.23"; integers stay integers. */
export function formatDecimal(value: number): string {
  return decimalFormat.format(value);
}

/** ISO timestamp -> "19 Dec 2026, 11:45" in the viewer's time zone. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateFormat.format(date);
}

/**
 * Distance of a makespan above its lower bound, as text. Exactly 0 is
 * "optimal" (proven); a positive gap too small to print is shown as
 * "+<0.01%" rather than "+0%", which would read as optimal.
 */
export function formatGap(fraction: number): string {
  if (fraction === 0) return 'optimal';
  const percent = fraction * 100;
  return percent < 0.005 ? '+<0.01%' : `+${decimalFormat.format(percent)}%`;
}
