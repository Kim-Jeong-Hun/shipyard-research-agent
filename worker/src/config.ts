function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`환경 변수 ${name}가 없습니다.`);
  return value;
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
  supabaseUrl: required('SUPABASE_URL'),
  supabaseServiceKey: required('SUPABASE_SERVICE_ROLE_KEY'),
  // ANTHROPIC_API_KEY는 SDK가 직접 읽습니다.

  // 모델: 웹 조사는 큰 모델, 논문 판정은 작은 모델
  researchModel: process.env.RESEARCH_MODEL ?? 'claude-sonnet-5-5',
  judgeModel: process.env.JUDGE_MODEL ?? 'claude-haiku-5-5',

  // 비용 조절
  maxKeywordsPerRun: num('MAX_KEYWORDS_PER_RUN', 10),
  academicPerSource: num('ACADEMIC_PER_SOURCE', 8),   // 소스별 후보 수
  webMaxSearches: num('WEB_MAX_SEARCHES', 4),          // 키워드당 웹 검색 횟수
  webMaxFetches: num('WEB_MAX_FETCHES', 4),            // 키워드당 원문 읽기 횟수
  webMaxResults: num('WEB_MAX_RESULTS', 5),            // 키워드당 저장할 웹 자료 수
  minRelevance: num('MIN_RELEVANCE', 3),               // 이 점수 미만은 저장하지 않음

  // OpenAlex 권장: 연락 이메일을 붙이면 더 안정적인 요청 풀을 씁니다
  contactEmail: process.env.CONTACT_EMAIL ?? '',
  trigger: process.env.RUN_TRIGGER ?? 'schedule',
  // 키워드 하나만 시험할 때: KEYWORD_ID=<uuid>
  onlyKeywordId: process.env.KEYWORD_ID || undefined,
  // 이 날짜(KST)가 지나면 실행하지 않음. 프로젝트 마감(12/24) 전날까지만 검색
  endDate: process.env.RESEARCH_END_DATE || '2026-12-23',
};

/** 오늘(KST)이 마감일 이후인지 */
export function pastEndDate(now = new Date()): boolean {
  const todayKst = new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
  return todayKst > config.endDate;
}

export const PROJECT_CONTEXT = process.env.PROJECT_CONTEXT?.trim() || `
이 자료는 삼성중공업 스마트조선소 AI전문가 양성과정 팀 프로젝트에 쓰인다.
프로젝트: 조선소 블록 적치장의 블록 배치 최적화와 Vision AI 인식.
- 적치장에 블록을 빈틈 없이 배치하고, 선행탑재에 먼저 필요한 블록을 꺼내기 쉬운 곳에 두는 알고리즘을 만든다.
- 위에서 찍은 이미지로 블록 위치, 모양·면적, 빈 공간을 인식하는 딥러닝 모델을 만든다.
- 생산 일정(조립→도장→적치장→선행탑재), 날씨, 운반 장비(트랜스포터, 골리앗 크레인)를 시뮬레이션한다.
기획서의 모든 내용은 근거 자료나 논문으로 뒷받침해야 한다.
`.trim();
