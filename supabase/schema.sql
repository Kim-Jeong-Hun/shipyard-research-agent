-- 자료 서치 에이전트 DB 스키마
-- Supabase 대시보드 > SQL Editor에 통째로 붙여 넣고 Run 하세요.

create extension if not exists pgcrypto;

-- 1. 검색 키워드 ----------------------------------------------------------
create table if not exists keywords (
  id            uuid primary key default gen_random_uuid(),
  category      text not null check (category in ('조선소', '배치 알고리즘', '딥러닝', '강화학습')),
  subcategory   text,
  query_ko      text,
  query_en      text not null,
  sources       text[] not null default '{web,academic}',  -- web, academic 중 선택
  interval_days int  not null default 1 check (interval_days between 1 and 30),
  active        boolean not null default true,
  created_by    uuid references auth.users(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  last_run_at   timestamptz
);

-- 2. 자료 (같은 자료는 한 번만 저장) --------------------------------------
create table if not exists documents (
  id             uuid primary key default gen_random_uuid(),
  dedupe_key     text not null unique,          -- doi:..., arxiv:..., url:...
  title          text not null,
  url            text not null,
  doi            text,
  doc_type       text not null default '기타'
                 check (doc_type in ('논문', '데이터셋', '기술 문서', '기사', '기타')),
  source         text not null,                 -- openalex, arxiv, web
  authors        text[],
  year           int,
  venue          text,
  citation_count int,
  abstract       text,
  created_at     timestamptz not null default now()
);

-- 3. 실행 기록 -------------------------------------------------------------
create table if not exists runs (
  id                 uuid primary key default gen_random_uuid(),
  started_at         timestamptz not null default now(),
  finished_at        timestamptz,
  status             text not null default 'running' check (status in ('running', 'success', 'failed')),
  trigger            text not null default 'schedule',   -- schedule, manual
  keywords_processed int not null default 0,
  new_findings       int not null default 0,
  input_tokens       bigint not null default 0,
  output_tokens      bigint not null default 0,
  web_searches       int not null default 0,
  web_fetches        int not null default 0,
  error              text
);

-- 4. 키워드별 검색 결과 ----------------------------------------------------
create table if not exists findings (
  id                uuid primary key default gen_random_uuid(),
  keyword_id        uuid not null references keywords(id) on delete cascade,
  document_id       uuid not null references documents(id) on delete cascade,
  run_id            uuid references runs(id) on delete set null,
  summary_ko        text not null,
  evidence          text,                       -- 원문에서 가져온 근거 문장
  evidence_verified boolean not null default false,  -- 근거 문장이 원문에 실제로 있는지 확인됨
  relevance         int check (relevance between 0 and 5),
  status            text not null default '검토 전' check (status in ('검토 전', '채택', '제외')),
  note              text,
  reviewed_by       uuid references auth.users(id) on delete set null,
  reviewed_at       timestamptz,
  first_seen_at     timestamptz not null default now(),
  unique (keyword_id, document_id)
);

create index if not exists findings_keyword_idx on findings (keyword_id, first_seen_at desc);
create index if not exists findings_status_idx  on findings (status);

-- 5. 웹 화면용 요약 뷰 -----------------------------------------------------
create or replace view keyword_stats with (security_invoker = true) as
select
  k.*,
  count(f.id)                                                         as total,
  count(f.id) filter (where f.status = '검토 전')                     as unreviewed,
  count(f.id) filter (where f.first_seen_at > now() - interval '7 days') as new_7d
from keywords k
left join findings f on f.keyword_id = k.id
group by k.id;

-- 6. 권한 (RLS) ------------------------------------------------------------
-- 로그인한 팀원: 모든 결과 조회, 키워드 추가·수정, 결과 상태 변경
-- 워커: service_role 키를 쓰므로 RLS를 거치지 않음
alter table keywords  enable row level security;
alter table documents enable row level security;
alter table runs      enable row level security;
alter table findings  enable row level security;

drop policy if exists "team read keywords"   on keywords;
drop policy if exists "team add keywords"    on keywords;
drop policy if exists "team edit keywords"   on keywords;
drop policy if exists "owner delete keyword" on keywords;
drop policy if exists "team read documents"  on documents;
drop policy if exists "team read runs"       on runs;
drop policy if exists "team read findings"   on findings;
drop policy if exists "team review findings" on findings;

create policy "team read keywords"   on keywords  for select to authenticated using (true);
create policy "team add keywords"    on keywords  for insert to authenticated with check (true);
create policy "team edit keywords"   on keywords  for update to authenticated using (true) with check (true);
create policy "owner delete keyword" on keywords  for delete to authenticated using (created_by = auth.uid());
create policy "team read documents"  on documents for select to authenticated using (true);
create policy "team read runs"       on runs      for select to authenticated using (true);
create policy "team read findings"   on findings  for select to authenticated using (true);
create policy "team review findings" on findings  for update to authenticated using (true) with check (true);

-- 팀원은 결과의 검토 칸(상태, 메모)만 바꿀 수 있게 제한
revoke update on findings from authenticated;
grant  update (status, note, reviewed_by, reviewed_at) on findings to authenticated;

-- 7. 초기 키워드 -----------------------------------------------------------
insert into keywords (category, subcategory, query_ko, query_en, sources, created_by) values
  ('조선소', '블록',       '선박 블록 제원 중량',         'ship hull block dimensions weight',                 '{web,academic}', null),
  ('조선소', '생산 일정',  '블록 선행탑재 생산 일정',     'shipbuilding block erection scheduling',            '{web,academic}', null),
  ('조선소', '환경',       '조선소 기상 작업 중지 기준',  'weather impact shipyard outdoor operations',        '{web,academic}', null),
  ('조선소', '연구',       '조선소 블록 적치장',          'shipyard block stockyard',                          '{web,academic}', null),
  ('조선소', '장비',       '블록 트랜스포터 골리앗 크레인', 'shipyard block transporter goliath crane',       '{web,academic}', null),
  ('배치 알고리즘', '적치 배치',     '블록 적치 계획 알고리즘', 'spatial arrangement planning block stockyard',  '{academic}',     null),
  ('배치 알고리즘', '재취급 최소화', '블록 재배치 문제',        'block relocation problem stacking yard',        '{academic}',     null),
  ('딥러닝', '인식',   '항공 이미지 객체 분할 적치장', 'aerial image instance segmentation storage yard', '{academic}',     null),
  ('강화학습', '배치·스케줄링', '강화학습 적치 배치', 'reinforcement learning stacking yard allocation', '{academic}', null),
  ('강화학습', '배치·스케줄링', '강화학습 조선 일정', 'reinforcement learning shipbuilding scheduling',  '{academic}', null);
