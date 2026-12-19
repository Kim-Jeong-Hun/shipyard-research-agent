/** 비교용으로 공백·따옴표·대소문자를 맞춘다 */
export function normalize(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/[‘’`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐‑‒–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** 근거 문장이 원문 안에 실제로 있는지 확인한다 */
export function evidenceIn(evidence: string | null | undefined, ...sources: (string | undefined)[]): boolean {
  if (!evidence) return false;
  const e = normalize(evidence).replace(/^["']|["']$/g, '');
  if (e.length < 15) return false;
  return sources.some((s) => !!s && normalize(s).includes(e));
}

export function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = '';
    for (const p of [...u.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|ref$)/i.test(p)) u.searchParams.delete(p);
    }
    if (u.pathname.length > 1 && u.pathname.endsWith('/')) u.pathname = u.pathname.slice(0, -1);
    let s = u.toString();
    if (s.endsWith('/')) s = s.slice(0, -1);
    return s.replace(/^http:/, 'https:');
  } catch {
    return raw.trim();
  }
}

export function dedupeKeyFor(c: { doi?: string; url: string; arxivId?: string }): string {
  if (c.doi) return `doi:${c.doi.toLowerCase().replace(/^https?:\/\/doi\.org\//, '')}`;
  if (c.arxivId) return `arxiv:${c.arxivId.replace(/v\d+$/, '')}`;
  const arxiv = c.url.match(/arxiv\.org\/(?:abs|pdf)\/([\d.]+)/);
  if (arxiv) return `arxiv:${arxiv[1]}`;
  return `url:${normalizeUrl(c.url)}`;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
