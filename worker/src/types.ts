export type Keyword = {
  id: string;
  category: string;
  subcategory: string | null;
  query_ko: string | null;
  query_en: string;
  sources: string[];
  interval_days: number;
  last_run_at: string | null;
};

export type DocType = '논문' | '데이터셋' | '기술 문서' | '기사' | '기타';

/** 검색 단계에서 나온 후보 자료 */
export type Candidate = {
  dedupeKey: string;
  title: string;
  url: string;
  doi?: string;
  docType: DocType;
  source: 'openalex' | 'arxiv' | 'web';
  authors?: string[];
  year?: number;
  venue?: string;
  citationCount?: number;
  abstract?: string;
};

/** 판정을 거쳐 저장할 결과 */
export type Finding = {
  candidate: Candidate;
  summaryKo: string;
  evidence: string | null;
  evidenceVerified: boolean;
  relevance: number;
};

export type Usage = {
  inputTokens: number;
  outputTokens: number;
  webSearches: number;
  webFetches: number;
};

export const emptyUsage = (): Usage => ({ inputTokens: 0, outputTokens: 0, webSearches: 0, webFetches: 0 });

export function addUsage(target: Usage, u: Partial<Usage>): void {
  target.inputTokens += u.inputTokens ?? 0;
  target.outputTokens += u.outputTokens ?? 0;
  target.webSearches += u.webSearches ?? 0;
  target.webFetches += u.webFetches ?? 0;
}
