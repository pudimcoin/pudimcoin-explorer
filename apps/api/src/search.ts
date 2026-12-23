export function normalizeSearchText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim();
}

export function tokenizeSearchText(input: string): string[] {
  return normalizeSearchText(input)
    .split(/[^a-z0-9@._-]+/i)
    .map((t) => t.replace(/^@+/, ''))
    .filter((t) => t.length > 0);
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + cost);
    }
    for (let j = 0; j <= n; j += 1) prev[j] = curr[j]!;
  }
  return prev[n]!;
}

function fuzzyTokenScore(queryToken: string, words: string[]): number {
  let best = 0;
  const maxDist = queryToken.length >= 6 ? 2 : queryToken.length >= 4 ? 1 : 0;
  for (const w of words) {
    if (w === queryToken) return 1;
    if (w.startsWith(queryToken)) {
      best = Math.max(best, 0.85);
      continue;
    }
    if (w.includes(queryToken)) {
      best = Math.max(best, 0.65);
      continue;
    }
    if (maxDist > 0 && Math.abs(w.length - queryToken.length) <= maxDist && w.length <= 40 && queryToken.length <= 40) {
      const dist = levenshtein(queryToken, w);
      if (dist <= maxDist) {
        best = Math.max(best, 0.55 - dist * 0.12);
      }
    }
  }
  return best;
}

export function scoreField(queryNorm: string, queryTokens: string[], rawText: string, weight: number): number {
  if (!rawText || !queryNorm) return 0;
  const cleanQuery = queryNorm.replace(/^@+/, '');
  if (!cleanQuery) return 0;
  const textNorm = normalizeSearchText(rawText).replace(/^@+/, '');
  if (!textNorm) return 0;

  if (textNorm === cleanQuery) return weight + 100;
  if (textNorm.startsWith(cleanQuery)) return weight + 72;
  if (textNorm.includes(cleanQuery)) return weight + 52;

  const words = textNorm.split(/[^a-z0-9._-]+/i).filter((w) => w.length > 0);
  if (queryTokens.length === 0) return 0;

  let total = 0;
  let matched = 0;
  for (const tok of queryTokens) {
    const s = fuzzyTokenScore(tok, words);
    if (s > 0) {
      matched += 1;
      total += s;
    }
  }
  if (matched === 0) return 0;

  const ratio = matched / queryTokens.length;
  const avg = total / queryTokens.length;
  if (ratio === 1) return Math.round(weight + 25 + avg * 20);
  if (ratio >= 0.5) return Math.round(weight * 0.55 + avg * 18);
  return 0;
}
