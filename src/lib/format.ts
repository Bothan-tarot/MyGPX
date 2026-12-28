const nf = (digits: number) =>
  new Intl.NumberFormat('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

export function formatDistance(m: number): string {
  if (m < 1000) return `${nf(0).format(m)} m`;
  const km = m / 1000;
  return `${nf(km < 10 ? 2 : 1).format(km)} km`;
}

export function formatElevation(m: number | undefined): string {
  return m === undefined ? '—' : `${nf(0).format(m)} m`;
}

export function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined) return '—';
  const total = Math.round(seconds / 60);
  const h = Math.floor(total / 60);
  const min = total % 60;
  if (h === 0) return `${min} min`;
  return `${h} h ${String(min).padStart(2, '0')}`;
}

export function formatInt(n: number): string {
  return nf(0).format(n);
}
