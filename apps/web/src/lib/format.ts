const COIN = 100_000_000n;

export function formatPudim(satsInput: string | bigint, maxDecimals = 8): string {
  const sats = typeof satsInput === 'bigint' ? satsInput : BigInt(satsInput);
  const neg = sats < 0n;
  const abs = neg ? -sats : sats;
  const whole = abs / COIN;
  const frac = (abs % COIN).toString().padStart(8, '0').slice(0, maxDecimals).replace(/0+$/, '');
  const formattedWhole = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg ? '-' : ''}${formattedWhole}${frac ? `,${frac}` : ''}`;
}

export function formatHashrate(hps: number): string {
  if (!Number.isFinite(hps) || hps <= 0) return '0 H/s';
  const units = ['H/s', 'kH/s', 'MH/s', 'GH/s', 'TH/s', 'PH/s'];
  let idx = 0;
  let val = hps;
  while (val >= 1000 && idx < units.length - 1) {
    val /= 1000;
    idx += 1;
  }
  return `${val.toFixed(val >= 100 ? 0 : val >= 10 ? 1 : 2)} ${units[idx]}`;
}

export function formatDifficulty(diff: number): string {
  if (!Number.isFinite(diff) || diff <= 0) return '0';
  if (diff >= 1_000_000) return `${(diff / 1_000_000).toFixed(2)} M`;
  if (diff >= 1_000) return `${(diff / 1_000).toFixed(2)} K`;
  if (diff >= 1) return diff.toFixed(2);
  return diff.toExponential(2);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function shorten(value: string, head = 8, tail = 6): string {
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}...${value.slice(-tail)}`;
}

export function formatTimeAgo(ts: number | null): string {
  if (!ts) return '—';
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - ts);
  if (diff < 60) return `${diff}s`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
  return `${Math.floor(diff / 86400)}d`;
}

export function formatDateTime(ts: number | null): string {
  if (!ts) return '—';
  return new Date(ts * 1000).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}
