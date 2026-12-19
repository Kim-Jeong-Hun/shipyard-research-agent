import { XMLParser } from 'fast-xml-parser';
import { config } from './config.js';
import { dedupeKeyFor, sleep } from './text.js';
import type { Candidate, DocType } from './types.js';

const UA = `research-agent/1.0${config.contactEmail ? ` (mailto:${config.contactEmail})` : ''}`;

async function getJson(url: string, headers: Record<string, string> = {}): Promise<any> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers } });
    if (res.ok) return res.json();
    if (res.status === 429 || res.status >= 500) {
      await sleep(2000 * (attempt + 1));
      continue;
    }
    throw new Error(`${res.status} ${res.statusText}: ${url}`);
  }
  throw new Error(`요청 실패(재시도 초과): ${url}`);
}

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

// ---------------------------------------------------------------- OpenAlex
function openAlexAbstract(inv: Record<string, number[]> | null | undefined): string | undefined {
  if (!inv) return undefined;
  const words: string[] = [];
  for (const [word, positions] of Object.entries(inv)) for (const p of positions) words[p] = word;
  return words.filter(Boolean).join(' ') || undefined;
}

function openAlexType(t: string | undefined): DocType {
  if (t === 'dataset') return '데이터셋';
  if (t === 'article' || t === 'preprint' || t === 'review' || t === 'book-chapter' || t === 'dissertation') return '논문';
  if (t === 'report' || t === 'standard') return '기술 문서';
  return '기타';
}

export async function searchOpenAlex(query: string, since: Date | null, n: number): Promise<Candidate[]> {
  const params = new URLSearchParams({
    search: query,
    'per-page': String(n),
    select:
      'id,doi,display_name,publication_year,cited_by_count,authorships,primary_location,abstract_inverted_index,type',
  });
  if (since) params.set('filter', `from_publication_date:${isoDate(since)}`);
  if (config.contactEmail) params.set('mailto', config.contactEmail);
  const data = await getJson(`https://api.openalex.org/works?${params}`);

  return (data.results ?? [])
    .filter((w: any) => w.display_name)
    .map((w: any): Candidate => {
      const doi = w.doi ? String(w.doi).replace(/^https?:\/\/doi\.org\//, '') : undefined;
      const url = w.doi ?? w.primary_location?.landing_page_url ?? w.id;
      return {
        dedupeKey: dedupeKeyFor({ doi, url }),
        title: w.display_name,
        url,
        doi,
        docType: openAlexType(w.type),
        source: 'openalex',
        authors: (w.authorships ?? []).slice(0, 8).map((a: any) => a.author?.display_name).filter(Boolean),
        year: w.publication_year ?? undefined,
        venue: w.primary_location?.source?.display_name ?? undefined,
        citationCount: w.cited_by_count ?? undefined,
        abstract: openAlexAbstract(w.abstract_inverted_index),
      };
    });
}

// ---------------------------------------------------------------- arXiv
const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '' });
const asArray = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

export function parseArxivFeed(body: string, since: Date | null): Candidate[] {
  const feed = xml.parse(body)?.feed;
  return asArray<any>(feed?.entry)
    .filter((e) => e?.title && e?.id)
    .filter((e) => !since || new Date(e.published) >= since)
    .map((e): Candidate => {
      const absUrl = String(e.id).replace(/^http:/, 'https:');
      const arxivId = absUrl.split('/abs/')[1];
      const doi = typeof e['arxiv:doi'] === 'string' ? e['arxiv:doi'] : e['arxiv:doi']?.['#text'];
      return {
        dedupeKey: dedupeKeyFor({ doi, url: absUrl, arxivId }),
        title: String(e.title).replace(/\s+/g, ' ').trim(),
        url: absUrl,
        doi,
        docType: '논문',
        source: 'arxiv',
        authors: asArray<any>(e.author).map((a) => a.name).filter(Boolean).slice(0, 8),
        year: e.published ? new Date(e.published).getUTCFullYear() : undefined,
        venue: 'arXiv',
        abstract: String(e.summary ?? '').replace(/\s+/g, ' ').trim() || undefined,
      };
    });
}

let lastArxivCall = 0;

export async function searchArxiv(query: string, since: Date | null, n: number): Promise<Candidate[]> {
  // arXiv는 요청 사이 3초 간격을 요구합니다.
  const wait = lastArxivCall + 3100 - Date.now();
  if (wait > 0) await sleep(wait);
  lastArxivCall = Date.now();

  const terms = query
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}-]/gu, ''))
    .filter((w) => w.length > 1)
    .slice(0, 6);
  if (terms.length === 0) return [];
  const params = new URLSearchParams({
    search_query: terms.map((t) => `all:${t}`).join(' AND '),
    start: '0',
    max_results: String(n),
    sortBy: since ? 'submittedDate' : 'relevance',
    sortOrder: 'descending',
  });
  const res = await fetch(`https://export.arxiv.org/api/query?${params}`, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`arXiv ${res.status}`);
  return parseArxivFeed(await res.text(), since);
}

// ---------------------------------------------------------------- Semantic Scholar (키가 있을 때만)
export async function searchSemanticScholar(query: string, since: Date | null, n: number): Promise<Candidate[]> {
  const key = process.env.S2_API_KEY;
  if (!key) return [];
  const params = new URLSearchParams({
    query,
    limit: String(n),
    fields: 'title,url,abstract,year,venue,citationCount,authors,externalIds,publicationTypes',
  });
  if (since) params.set('publicationDateOrYear', `${isoDate(since)}:`);
  const data = await getJson(`https://api.semanticscholar.org/graph/v1/paper/search?${params}`, { 'x-api-key': key });
  return (data.data ?? [])
    .filter((p: any) => p.title && p.url)
    .map((p: any): Candidate => {
      const doi = p.externalIds?.DOI;
      const arxivId = p.externalIds?.ArXiv;
      return {
        dedupeKey: dedupeKeyFor({ doi, url: p.url, arxivId }),
        title: p.title,
        url: doi ? `https://doi.org/${doi}` : p.url,
        doi,
        docType: (p.publicationTypes ?? []).includes('Dataset') ? '데이터셋' : '논문',
        source: 'openalex', // 화면에서는 학술 자료로 묶어 보여 줌
        authors: (p.authors ?? []).slice(0, 8).map((a: any) => a.name),
        year: p.year ?? undefined,
        venue: p.venue || undefined,
        citationCount: p.citationCount ?? undefined,
        abstract: p.abstract ?? undefined,
      };
    });
}

/** 세 소스를 모두 찾아 중복을 없앤 후보 목록 */
export async function searchAcademic(queries: string[], since: Date | null): Promise<Candidate[]> {
  const n = config.academicPerSource;
  const byKey = new Map<string, Candidate>();
  for (const q of queries) {
    // 한국어 검색어는 OpenAlex만 (국내 학술지 일부가 들어 있음), 영어는 세 곳 모두
    const korean = /[가-힣]/.test(q);
    const results = await Promise.allSettled([
      searchOpenAlex(q, since, n),
      korean ? Promise.resolve([]) : searchArxiv(q, since, n),
      korean ? Promise.resolve([]) : searchSemanticScholar(q, since, n),
    ]);
    for (const r of results) {
      if (r.status === 'rejected') {
        console.warn(`  학술 검색 일부 실패: ${r.reason}`);
        continue;
      }
      for (const c of r.value) {
        const prev = byKey.get(c.dedupeKey);
        // 초록이 있는 쪽, 인용 수가 있는 쪽을 남긴다
        if (!prev || (!prev.abstract && c.abstract)) byKey.set(c.dedupeKey, { ...c, citationCount: c.citationCount ?? prev?.citationCount });
      }
    }
  }
  return [...byKey.values()];
}
