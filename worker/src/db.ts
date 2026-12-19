import { createClient } from '@supabase/supabase-js';
import { config } from './config.js';
import type { Finding, Keyword, Usage } from './types.js';

const db = createClient(config.supabaseUrl, config.supabaseServiceKey, {
  auth: { persistSession: false },
});

function check<T>(res: { data: T; error: any }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

/** 실행 주기가 돌아온 키워드 (오래 안 돌린 순) */
export async function dueKeywords(): Promise<Keyword[]> {
  let q = db.from('keywords').select('*').eq('active', true);
  if (config.onlyKeywordId) q = q.eq('id', config.onlyKeywordId);
  const rows = check(await q.order('last_run_at', { ascending: true, nullsFirst: true }), '키워드 조회') as Keyword[];
  if (config.onlyKeywordId) return rows;
  const now = Date.now();
  return rows
    .filter((k) => !k.last_run_at || now - new Date(k.last_run_at).getTime() >= k.interval_days * 86_400_000 - 3_600_000)
    .slice(0, config.maxKeywordsPerRun);
}

export async function startRun(): Promise<string> {
  const row = check(await db.from('runs').insert({ trigger: config.trigger }).select('id').single(), '실행 기록 생성');
  return (row as { id: string }).id;
}

export async function finishRun(
  runId: string,
  status: 'success' | 'failed',
  stats: { keywords: number; newFindings: number; usage: Usage; error?: string },
): Promise<void> {
  check(
    await db
      .from('runs')
      .update({
        status,
        finished_at: new Date().toISOString(),
        keywords_processed: stats.keywords,
        new_findings: stats.newFindings,
        input_tokens: stats.usage.inputTokens,
        output_tokens: stats.usage.outputTokens,
        web_searches: stats.usage.webSearches,
        web_fetches: stats.usage.webFetches,
        error: stats.error ?? null,
      })
      .eq('id', runId),
    '실행 기록 갱신',
  );
}

/** 이 키워드로 이미 저장된 자료의 dedupe_key와 URL */
export async function knownForKeyword(keywordId: string): Promise<{ keys: Set<string>; urls: string[] }> {
  const rows = check(
    await db
      .from('findings')
      .select('documents(dedupe_key, url)')
      .eq('keyword_id', keywordId)
      .order('first_seen_at', { ascending: true }),
    '기존 결과 조회',
  ) as unknown as { documents: { dedupe_key: string; url: string } | null }[];
  const docs = rows.map((r) => r.documents).filter((d): d is { dedupe_key: string; url: string } => !!d);
  return { keys: new Set(docs.map((d) => d.dedupe_key)), urls: docs.map((d) => d.url) };
}

/** 자료를 저장(이미 있으면 재사용)하고 결과를 붙인다. 새로 붙은 결과 수를 돌려준다. */
export async function saveFindings(keywordId: string, runId: string, findings: Finding[]): Promise<number> {
  let added = 0;
  for (const f of findings) {
    const c = f.candidate;
    const existing = check(
      await db.from('documents').select('id').eq('dedupe_key', c.dedupeKey).maybeSingle(),
      '자료 조회',
    ) as { id: string } | null;
    const doc =
      existing ??
      (check(
        await db
          .from('documents')
          .insert({
            dedupe_key: c.dedupeKey,
            title: c.title,
            url: c.url,
            doi: c.doi ?? null,
            doc_type: c.docType,
            source: c.source,
            authors: c.authors ?? null,
            year: c.year ?? null,
            venue: c.venue ?? null,
            citation_count: c.citationCount ?? null,
            abstract: c.abstract ?? null,
          })
          .select('id')
          .single(),
        '자료 저장',
      ) as { id: string });

    const res = await db
      .from('findings')
      .upsert(
        {
          keyword_id: keywordId,
          document_id: doc.id,
          run_id: runId,
          summary_ko: f.summaryKo,
          evidence: f.evidence,
          evidence_verified: f.evidenceVerified,
          relevance: f.relevance,
        },
        { onConflict: 'keyword_id,document_id', ignoreDuplicates: true },
      )
      .select('id');
    check(res, '결과 저장');
    added += res.data?.length ?? 0;
  }
  return added;
}

export async function markKeywordRun(keywordId: string): Promise<void> {
  check(await db.from('keywords').update({ last_run_at: new Date().toISOString() }).eq('id', keywordId), '키워드 갱신');
}
