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

export function formatInt(n: number): string {
  return nf(0).format(n);
}
