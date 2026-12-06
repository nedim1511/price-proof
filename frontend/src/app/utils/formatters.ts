export function formatUsdPrice(price: number | null | undefined): string {
  if (price === null || price === undefined || !Number.isFinite(price)) {
    return '—';
  }
  if (price === 0) return '$0.00';
  if (price >= 1) {
    return '$' + price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  }
  if (price >= 0.01) {
    return '$' + price.toFixed(6);
  }
  // Sub-cent tokens: show up to 6 significant digits cleanly without scientific notation
  const str = price.toFixed(12);
  const match = str.match(/^0\.(0*)(\d{1,6})/);
  if (match) {
    const trimmed = `0.${match[1]}${match[2]}`.replace(/0+$/, '');
    return `$${trimmed}`;
  }
  return `$${price.toPrecision(5)}`;
}

export function formatUsdValue(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  if (value >= 0.01) {
    return '$' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  if (value > 0) {
    return formatUsdPrice(value);
  }
  return '$0.00';
}

export function formatUsdCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(2)}K`;
  return formatUsdValue(value);
}

export function formatTokenUi(amountUi: string | null | undefined): string {
  if (!amountUi) return '—';
  const [whole, frac] = amountUi.split('.');
  const wholeFormatted = BigInt(whole).toLocaleString('en-US');
  return frac ? `${wholeFormatted}.${frac}` : wholeFormatted;
}

export function shortAddress(value: string | null | undefined, head = 6, tail = 5): string {
  if (!value) return '—';
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function formatDurationSeconds(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return '—';
  }
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return remS > 0 ? `${m}m ${remS}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return remM > 0 ? `${h}h ${remM}m` : `${h}h`;
}

export function formatUtcReadable(iso: string | null | undefined): string {
  if (!iso) return '—';
  return iso.replace('T', ' ').replace('.000Z', ' UTC').replace('Z', ' UTC');
}

export function formatSignedPct(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return '—';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(2)}%`;
}
