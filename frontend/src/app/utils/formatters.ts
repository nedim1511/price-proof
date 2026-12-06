export function formatUsdPrice(price: number | null | undefined): string {
  if (price === null || price === undefined || !Number.isFinite(price)) {
    return '—';
  }
  if (price === 0) return '$0.00';
  if (price >= 1) {
    return '$' + price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  }
  if (price >= 0.01) {
    const fixed = price.toFixed(6);
    if (Number(fixed) >= 1) return '$1.00';
    return '$' + fixed.replace(/\.?0+$/, '');
  }
  // Sub-cent tokens: show up to 6 significant digits without scientific notation down to 1e-15
  if (price >= 1e-15) {
    const str = price.toFixed(18);
    const match = str.match(/^0\.(0*)([1-9]\d{0,5})/);
    if (match) {
      const trimmed = `0.${match[1]}${match[2]}`.replace(/0+$/, '');
      return `$${trimmed}`;
    }
  }
  return `$${price.toPrecision(4)}`;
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
  if (!/^-?\d+$/.test(whole)) return amountUi;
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
  if (h < 24) return remM > 0 ? `${h}h ${remM}m` : `${h}h`;
  const d = Math.floor(h / 24);
  const remH = h % 24;
  return remH > 0 ? `${d}d ${remH}h` : `${d}d`;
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
