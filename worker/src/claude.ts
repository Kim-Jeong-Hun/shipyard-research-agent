import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { config, PROJECT_CONTEXT } from './config.js';
import { dedupeKeyFor, evidenceIn, normalizeUrl } from './text.js';
import type { Candidate, DocType, Finding, Keyword, Usage } from './types.js';

const client = new Anthropic(); // ANTHROPIC_API_KEY 환경 변수 사용

const RELEVANCE_RUBRIC = `관련도 점수 기준:
5 = 프로젝트에 바로 인용하거나 방법을 가져다 쓸 수 있음
4 = 같은 문제를 다룸, 비교 근거로 쓸 만함
3 = 관련 분야, 배경 설명에 쓸 수 있음
2 = 일부 겹침, 참고 정도
1 = 거의 무관
0 = 무관`;

function keywordLabel(k: Keyword): string {
  const parts = [k.category, k.subcategory].filter(Boolean).join(' > ');
  return `[${parts}] ${k.query_ko ?? ''} / ${k.query_en}`.trim();
}

function usageOf(res: Anthropic.Message): Partial<Usage> {
  const u: any = res.usage ?? {};
  return {
    inputTokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
    outputTokens: u.output_tokens ?? 0,
    webSearches: u.server_tool_use?.web_search_requests ?? 0,
    webFetches: u.server_tool_use?.web_fetch_requests ?? 0,
  };
}

// ------------------------------------------------------------ 1. 학술 후보 판정
const JudgeSchema = z.object({
  items: z.array(
    z.object({
      index: z.number().int(),
      relevance: z.number().int().min(0).max(5),
      summary_ko: z.string(),
      evidence: z.string(),
    }),
  ),
});

export async function judgeCandidates(
  keyword: Keyword,
  candidates: Candidate[],
  onUsage: (u: Partial<Usage>) => void,
): Promise<Finding[]> {
  const findings: Finding[] = [];
  for (let start = 0; start < candidates.length; start += 12) {
    const batch = candidates.slice(start, start + 12);
    const list = batch
      .map((c, i) =>
        [
          `### ${i}`,
          `제목: ${c.title}`,
          `연도: ${c.year ?? '?'} · 게재처: ${c.venue ?? '?'} · 인용 수: ${c.citationCount ?? '?'}`,
          `초록: ${c.abstract ? c.abstract.slice(0, 1800) : '(초록 없음)'}`,
        ].join('\n'),
      )
      .join('\n\n');

    const res = await client.messages.parse({
      model: config.judgeModel,
      max_tokens: 4000,
      system: `너는 팀 프로젝트용 자료를 고르는 연구 조교다.\n${PROJECT_CONTEXT}\n\n${RELEVANCE_RUBRIC}`,
      messages: [
        {
          role: 'user',
          content: `검색 키워드: ${keywordLabel(keyword)}

아래 논문 후보마다 다음을 채워라.
- relevance: 위 기준의 점수
- summary_ko: 이 자료가 무엇을 다루고 우리 프로젝트에 어떻게 쓸 수 있는지 한국어 2~3문장. 초록에 없는 내용을 지어내지 않는다.
- evidence: 초록에서 핵심을 보여 주는 문장 하나를 글자 그대로 복사한다(번역하지 않음). 초록이 없으면 빈 문자열.

모든 후보에 대해 index를 빠짐없이 돌려준다.

${list}`,
        },
      ],
      output_config: { format: zodOutputFormat(JudgeSchema) },
    });
    onUsage(usageOf(res));

    for (const item of res.parsed_output?.items ?? []) {
      const c = batch[item.index];
      if (!c || item.relevance < config.minRelevance) continue;
      const evidence = item.evidence.trim() || null;
      findings.push({
        candidate: c,
        summaryKo: item.summary_ko.trim(),
        evidence,
        evidenceVerified: evidenceIn(evidence, c.abstract),
        relevance: item.relevance,
      });
    }
  }
  return findings;
}

// ------------------------------------------------------------ 2. 웹 조사
const WebResultsSchema = z.object({
  results: z.array(
    z.object({
      url: z.string(),
      title: z.string(),
      doc_type: z.enum(['논문', '데이터셋', '기술 문서', '기사', '기타']),
      year: z.number().int().nullable(),
      relevance: z.number().int().min(0).max(5),
      summary_ko: z.string(),
      evidence: z.string(),
    }),
  ),
});

const saveResultsTool: Anthropic.Tool = {
  name: 'save_results',
  description: '조사를 마친 뒤 찾은 자료를 저장한다. 마지막에 꼭 한 번 호출한다. 쓸 만한 자료가 없으면 빈 배열로 호출한다.',
  input_schema: (({ $schema, ...rest }) => rest)(z.toJSONSchema(WebResultsSchema) as Record<string, unknown>) as Anthropic.Tool.InputSchema,
};

export async function webResearch(
  keyword: Keyword,
  knownUrls: string[],
  onUsage: (u: Partial<Usage>) => void,
): Promise<Finding[]> {
  const system = `너는 팀 프로젝트용 자료를 찾는 연구 조교다.
${PROJECT_CONTEXT}

${RELEVANCE_RUBRIC}

규칙:
- web_search로 최대 ${config.webMaxSearches}번 검색한다. 한국어와 영어 검색어를 모두 써 본다.
- 믿을 만한 출처를 고른다: 공식 기관·기업 기술 자료, 학회·학술지, 정부·공공 자료, 전문 매체. 블로그·커뮤니티는 다른 출처가 없을 때만.
- 조선소 관련 주제는 국내 조선 3사(삼성중공업, HD현대중공업, 한화오션)의 공개 자료를 먼저 찾는다.
- 저장할 자료는 web_fetch로 원문을 직접 읽는다(최대 ${config.webMaxFetches}번).
- evidence는 web_fetch로 읽은 원문에서 문장 하나를 글자 그대로 복사한다(번역하지 않음). 읽지 못한 자료는 빈 문자열로 둔다.
- summary_ko는 무엇이 들어 있고 프로젝트에 어떻게 쓸 수 있는지 한국어 2~3문장. 원문에 없는 내용을 지어내지 않는다.
- 관련도 ${config.minRelevance}점 이상인 자료만, 최대 ${config.webMaxResults}건 저장한다.
- 마지막에 save_results를 한 번 호출하고 끝낸다.`;

  const known = knownUrls.slice(-60);
  const messages: Anthropic.MessageParam[] = [
    {
      role: 'user',
      content: `검색 키워드: ${keywordLabel(keyword)}

${known.length ? `이미 저장된 자료(다시 저장하지 말 것):\n${known.map((u) => `- ${u}`).join('\n')}\n\n` : ''}새로운 자료를 찾아 save_results로 저장해 줘.`,
    },
  ];

  const tools: Anthropic.ToolUnion[] = [
    { type: 'web_search_20260318', name: 'web_search', max_uses: config.webMaxSearches },
    { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: config.webMaxFetches, max_content_tokens: 8000 },
    saveResultsTool,
  ];

  const fetchedText = new Map<string, string>(); // 정규화 URL -> 원문
  let toolChoice: Anthropic.ToolChoice = { type: 'auto' };

  for (let step = 0; step < 6; step++) {
    const res = await client.messages.create({
      model: config.researchModel,
      max_tokens: 8000,
      system,
      tools,
      tool_choice: toolChoice,
      messages,
    });
    onUsage(usageOf(res));

    for (const block of res.content) {
      if (block.type === 'web_fetch_tool_result' && block.content.type === 'web_fetch_result') {
        const src = block.content.content.source;
        if (src.type === 'text') fetchedText.set(normalizeUrl(block.content.url), src.data);
      }
    }

    const save = res.content.find(
      (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use' && b.name === 'save_results',
    );
    if (save) {
      const parsed = WebResultsSchema.safeParse(save.input);
      if (!parsed.success) throw new Error(`save_results 형식 오류: ${parsed.error.message}`);
      return toFindings(parsed.data.results, fetchedText, new Set(known.map(normalizeUrl)));
    }

    messages.push({ role: 'assistant', content: res.content });
    if (res.stop_reason === 'pause_turn') continue; // 서버 도구가 길어져 잠시 멈춤 → 그대로 이어서
    // 결과를 저장하지 않고 끝냈으면 저장하도록 강제
    messages.push({ role: 'user', content: '지금까지 찾은 자료를 save_results로 저장해 줘.' });
    toolChoice = { type: 'tool', name: 'save_results' };
  }
  throw new Error('웹 조사가 save_results 없이 끝났습니다.');
}

function toFindings(
  results: z.infer<typeof WebResultsSchema>['results'],
  fetchedText: Map<string, string>,
  known: Set<string>,
): Finding[] {
  const out: Finding[] = [];
  for (const r of results.slice(0, config.webMaxResults)) {
    if (r.relevance < config.minRelevance) continue;
    let url: string;
    try {
      url = new URL(r.url).toString();
    } catch {
      continue; // 주소가 아니면 버림
    }
    if (known.has(normalizeUrl(url))) continue;
    const evidence = r.evidence.trim() || null;
    const candidate: Candidate = {
      dedupeKey: dedupeKeyFor({ url }),
      title: r.title.trim(),
      url,
      docType: r.doc_type as DocType,
      source: 'web',
      year: r.year ?? undefined,
    };
    out.push({
      candidate,
      summaryKo: r.summary_ko.trim(),
      evidence,
      evidenceVerified: evidenceIn(evidence, fetchedText.get(normalizeUrl(url))),
      relevance: r.relevance,
    });
  }
  return out;
}
