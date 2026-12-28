export function formatNumber(value: number | null | undefined, maximumFractionDigits = 1) {
  if (value == null || !Number.isFinite(value)) return null;
  const text = new Intl.NumberFormat('en-US', { maximumFractionDigits, minimumFractionDigits: 0 }).format(value);
  return text === '-0' ? '0' : text;
}

export function formatValue(value: number | null | undefined, unit = '', maximumFractionDigits = 1) {
  const number = formatNumber(value, maximumFractionDigits);
  return number == null ? 'Unknown' : `${number}${unit ? ` ${unit}` : ''}`;
}

export function formatTime(ms: number) {
  const safe = Math.max(0, ms);
  return `${Math.floor(safe / 60000)
    .toString()
    .padStart(2, '0')}:${((safe % 60000) / 1000).toFixed(1).padStart(4, '0')}`;
}

export function humanize(value: string) {
  return value.replace(/_/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());
}
