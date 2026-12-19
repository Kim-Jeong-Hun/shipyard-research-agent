import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const configured = Boolean(url && anonKey)
export const supabase = createClient(url ?? 'https://placeholder.supabase.co', anonKey ?? 'placeholder')

export const CATEGORIES = ['조선소', '배치 알고리즘', '딥러닝', '강화학습'] as const
export const STATUSES = ['검토 전', '채택', '제외'] as const
export type Status = (typeof STATUSES)[number]

export type KeywordStat = {
  id: string
  category: string
  subcategory: string | null
  query_ko: string | null
  query_en: string
  sources: string[]
  interval_days: number
  active: boolean
  created_by: string | null
  created_at: string
  last_run_at: string | null
  total: number
  unreviewed: number
  new_7d: number
}

export type Doc = {
  id: string
  title: string
  url: string
  doi: string | null
  doc_type: string
  source: string
  authors: string[] | null
  year: number | null
  venue: string | null
  citation_count: number | null
}

export type FindingRow = {
  id: string
  keyword_id: string
  summary_ko: string
  evidence: string | null
  evidence_verified: boolean
  relevance: number | null
  status: Status
  note: string | null
  first_seen_at: string
  documents: Doc | null
  keywords?: { query_en: string; query_ko: string | null; category: string } | null
}

export type Run = {
  id: string
  started_at: string
  finished_at: string | null
  status: string
  keywords_processed: number
  new_findings: number
  input_tokens: number
  output_tokens: number
  web_searches: number
  error: string | null
}
