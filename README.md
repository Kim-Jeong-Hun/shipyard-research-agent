# 조선소 자료 서치 에이전트

> 삼성중공업 스마트조선소 AI전문가 양성과정 · 팀 **오차와 편향**

팀 프로젝트(조선소 블록 적치장 배치 최적화 + Vision AI)에 쓸 근거 자료를 **매일 자동으로** 찾아 모으는 도구입니다.
키워드마다 논문과 웹 자료를 검색하고, Claude가 관련도를 매기고 한국어로 요약한 뒤 원문 근거 문장까지 붙여 DB에 쌓습니다.
팀원은 웹 대시보드에서 결과를 보고 **채택 / 제외**를 고르고 메모를 남깁니다.

- PC를 켜 두지 않아도 됩니다. **지금은 Claude 예약 작업(Max 플랜)**이 12/20~12/23 매일 새벽 01:17~05:17(KST)에 한 시간마다 키워드를 최대 3개씩 검색합니다. 아래 [지금 쓰는 실행 방식](#지금-쓰는-실행-방식-claude-예약-작업)을 보세요.
- 웹: https://shipyard-research-agent.vercel.app (초대받은 팀원만 6자리 이메일 코드로 로그인)
- **자동 검색은 2026년 12월 23일(KST)까지만 돕니다.** 프로젝트 마감(12/24)이 지나면 쓸 일이 없어서, 그 뒤에는 워크플로가 패키지 설치 전에 바로 끝나고 토큰을 쓰지 않습니다. 웹에서 모아 둔 자료는 계속 볼 수 있습니다.
- 같은 자료는 두 번 저장하지 않습니다. 다음 날부터는 새로 나온 자료만 쌓입니다.
- 근거 문장이 원문에 **글자 그대로** 있는지 코드로 확인해 **원문에서 확인됨** 표시를 붙입니다. 기획서에 인용할 때 이 표시로 거를 수 있습니다.

---

## 지금 쓰는 실행 방식: Claude 예약 작업

Max 플랜의 월간 API 크레딧은 플랜 사용 7일 뒤부터 받을 수 있어 마감 전에 쓰기 어려웠습니다. 그래서 검색은 **claude.ai의 예약 작업**이 맡고, `worker/`와 GitHub Actions는 API 키로 돌릴 때를 위한 대안으로 남겨 두었습니다(Actions 자동 실행은 꺼져 있음).

| 항목 | 내용 |
|---|---|
| 실행 | 12/20~12/23, 매일 01:17·02:17·03:17·04:17·05:17 KST (새벽 5시간 사용량 안에서) |
| 한 번에 | 주기가 된 키워드 최대 3개. 없으면 바로 종료 |
| DB 연결 | Claude의 Supabase 커넥터(`execute_sql`)로 `save_finding()` 함수 호출 |
| 검색 | 논문: OpenAlex·arXiv API를 WebFetch로 읽음 / 웹: WebSearch 최대 4회 + WebFetch 최대 4회 |
| 근거 확인 | WebFetch가 원문 그대로라고 돌려준 120자 이내 인용과 같을 때만 "원문에서 확인됨" |
| 종료 | 12/23 이후 첫 실행에서 스스로 꺼짐 |

DB 쪽 도우미 함수(`make_dedupe_key`, `save_finding`, `known_urls`)는 `supabase/helpers.sql`에 있고, 웹·API 사용자에게는 실행 권한이 없습니다.

### 로그인 메일
Supabase 기본 메일 서버는 시간당 2통만 보내서, Gmail(SMTP, 앱 비밀번호)을 연결했습니다. 로그인·초대 메일에는 링크 대신 **6자리 코드**가 들어갑니다(메일 보안 검사기가 링크를 먼저 열어 버리는 문제 방지).

## 목차
1. [전체 구성](#1-전체-구성)
2. [폴더 구조](#2-폴더-구조)
3. [동작 원리](#3-동작-원리)
4. [DB 구조](#4-db-구조)
5. [웹 대시보드](#5-웹-대시보드)
6. [처음 설정하기](#6-처음-설정하기)
7. [환경 변수와 비용 조절](#7-환경-변수와-비용-조절)
8. [내 PC에서 개발하기](#8-내-pc에서-개발하기)
9. [문제 해결](#9-문제-해결)
10. [한계와 다음 할 일](#10-한계와-다음-할-일)

---

## 1. 전체 구성

```mermaid
flowchart LR
  subgraph GH["GitHub Actions 러너 (매일 03:17 KST)"]
    CI["npm ci<br/>패키지 설치"] --> T["npm test<br/>오프라인 점검"] --> W["npm start<br/>워커 실행"]
  end
  S[("GitHub Secrets<br/>API 키 3개")] -.-> GH
  W -->|웹 검색·원문 읽기·판정| C["Claude API<br/>Sonnet 5.5 · Haiku 5.5"]
  W -->|논문 정보| A["학술 API<br/>OpenAlex · arXiv · Semantic Scholar"]
  W -->|저장| DB[("Supabase<br/>PostgreSQL")]
  DB --> WEB["웹 대시보드<br/>Vercel"]
  WEB <--> U["팀원 4명<br/>이메일 링크 로그인"]
  U -->|키워드 추가| DB
```

| 부분 | 기술 | 하는 일 |
|---|---|---|
| 워커 | Node.js 22, TypeScript, `@anthropic-ai/sdk`, `@supabase/supabase-js` | 검색, 판정, 저장 |
| 자동 실행 | GitHub Actions (`schedule` + 수동 실행) | 매일 워커 실행 |
| DB | Supabase (PostgreSQL + Auth + RLS) | 키워드, 자료, 결과, 실행 기록 |
| 웹 | Vite + React 19 + TypeScript, Vercel 배포 | 결과 검토, 키워드 추가 |
| AI | Claude API (Sonnet 5.5: 웹 조사, Haiku 5.5: 논문 판정) | 검색, 요약, 관련도 |
| 논문 | OpenAlex, arXiv (무료·키 없음), Semantic Scholar (선택) | 논문 메타데이터·초록 |

### Claude는 API 키로 씁니다
Max 플랜 구독 로그인(OAuth)으로 팀이 쓰는 서비스를 돌리면 Anthropic 이용 약관에 어긋날 수 있습니다. 그래서 워커는 **Claude Console API 키**를 씁니다.
Max 플랜에는 매달 API 크레딧(Max 5x $100, Max 20x $200)이 포함돼 있어서, claude.ai **Settings > Billing**에서 Console 조직을 연결하면 따로 결제하지 않고 쓸 수 있습니다. 남은 크레딧은 다음 달로 넘어가지 않습니다.

---

## 2. 폴더 구조

```
.
├── .github/workflows/research.yml   # 매일 자동 실행 (GitHub Actions)
├── supabase/schema.sql              # 테이블·뷰·권한·초기 키워드 (SQL Editor에 붙여 넣기)
├── worker/                          # 서치 워커
│   ├── src/index.ts                 # 진입점: 키워드 고르기 → 키워드별 처리 → 실행 기록
│   ├── src/academic.ts              # OpenAlex · arXiv · Semantic Scholar 검색, 중복 합치기
│   ├── src/claude.ts                # Claude 호출: 논문 판정(Haiku), 웹 조사(Sonnet)
│   ├── src/db.ts                    # Supabase 읽기·쓰기
│   ├── src/text.ts                  # URL 정리, 중복 키 만들기, 근거 문장 대조
│   ├── src/config.ts                # 환경 변수, 프로젝트 설명(관련도 판단 기준)
│   ├── src/types.ts                 # 공통 타입
│   ├── src/selftest.ts              # 네트워크 없이 도는 점검 (npm test)
│   └── .env.example                 # 로컬 실행용 환경 변수 예시
└── web/                             # 웹 대시보드
    ├── src/App.tsx                  # 로그인, 키워드 목록, 결과 목록, 키워드 추가
    ├── src/lib/supabase.ts          # Supabase 클라이언트와 타입
    ├── src/index.css                # 화면 스타일 (밝은/어두운 모드)
    └── .env.example                 # 웹 환경 변수 예시
```

---

## 3. 동작 원리

### 3-1. 한 번 실행의 흐름 (`worker/src/index.ts`)

```mermaid
flowchart TD
  A["1. 매일 자동 실행<br/>GitHub Actions"] --> B["2. 검색할 키워드 고르기<br/>주기가 된 키워드, 최대 10개"]
  B --> P["3a. 논문 경로"]
  B --> Q["3b. 웹 경로"]
  P --> R["근거 문장 대조"]
  Q --> R
  R --> S["Supabase에 저장<br/>중복 제외, 3점 이상만"]
  S --> T["팀 웹에서 검토"]
  S -.->|다음 날은 새 자료만| B
```

1. `runs` 테이블에 실행 기록을 하나 만듭니다.
2. **키워드 고르기**: `active = true`인 키워드 중 마지막 검색 후 `interval_days`일이 지난 것만 고릅니다. 오래 안 돌린 키워드부터, 최대 `MAX_KEYWORDS_PER_RUN`개(기본 10개)까지. 남은 키워드는 다음 날로 넘어갑니다.
3. 키워드마다 검색 소스(`sources`)에 따라 **논문 경로**, **웹 경로**를 차례로 돕니다. 키워드 하나가 실패해도 나머지는 계속 진행하고, 실패 내용은 `runs.error`에 남깁니다.
4. 끝나면 `runs`에 처리한 키워드 수, 새 결과 수, 토큰 수, 웹 검색·원문 읽기 횟수를 적습니다.

### 3-2. 논문 경로 (`academic.ts` → `claude.ts`의 `judgeCandidates`)

```mermaid
flowchart TD
  K1["1. 기존 결과 불러오기<br/>이 키워드로 이미 저장한 자료"] --> K2["2. 검색 기간 정하기<br/>첫 실행은 전체 · 이후 마지막 실행 2주 전부터"]
  K2 --> K3["3. 검색어 두 개로 조회<br/>영어는 세 곳 · 한국어는 OpenAlex만"]
  K3 --> OA["OpenAlex<br/>8건 · 초록 복원"]
  K3 --> AX["arXiv<br/>8건 · 3초 간격"]
  K3 --> S2["Semantic Scholar<br/>키가 있을 때만"]
  OA --> K4["4. 중복 합치기<br/>DOI → arXiv ID → URL"]
  AX --> K4
  S2 --> K4
  K4 --> K5["5. 이미 저장된 자료 빼기"]
  K5 --> K6["6. Haiku로 판정<br/>12건씩 · 점수·요약·근거 JSON"]
  K6 --> K7["7. 3점 미만 버리기 + 근거 대조<br/>초록에 그대로 있으면 확인됨"]
```

| 단계 | 자세한 동작 |
|---|---|
| 검색 기간 | 첫 실행은 기간 제한 없이 관련도순. 두 번째부터는 `마지막 실행 - 14일` 이후 출판된 논문만. 색인이 늦게 되는 논문을 놓치지 않으려고 2주 여유를 둡니다. |
| 검색어 | 키워드의 `query_en`과 `query_ko`를 모두 씁니다. 한국어 검색어는 OpenAlex에만 보냅니다(국내 학술지 일부가 들어 있음). arXiv와 Semantic Scholar는 영어만 씁니다. |
| OpenAlex | `/works?search=` API. 초록은 단어 위치 색인(`abstract_inverted_index`) 형태로 오기 때문에 원래 문장으로 다시 조립합니다. `CONTACT_EMAIL`이 있으면 `mailto`로 붙입니다(OpenAlex 권장). |
| arXiv | Atom XML API. 검색어 단어를 `AND`로 묶어 찾고, arXiv 요청 규칙에 맞춰 호출 사이에 3초 이상 쉽니다. |
| Semantic Scholar | `S2_API_KEY`가 있을 때만 씁니다. 키 없이 쓰면 요청 제한이 심해서 기본으로는 끕니다. |
| 중복 합치기 | 같은 논문이 여러 곳에서 나오면 **DOI → arXiv ID → 정리된 URL** 순서로 같은 자료인지 판단합니다(`text.ts`의 `dedupeKeyFor`). 초록이 있는 쪽을 남깁니다. |
| 판정 | Haiku 5.5에 후보를 12건씩 보내 **구조화 출력(JSON Schema)**으로 받습니다. 항목마다 관련도(0~5), 한국어 요약 2~3문장, 초록에서 그대로 복사한 근거 문장 하나. |
| 거르기 | 관련도가 `MIN_RELEVANCE`(기본 3) 미만이면 저장하지 않습니다. |

**관련도 기준** (프롬프트에 그대로 들어감)

| 점수 | 뜻 |
|---|---|
| 5 | 프로젝트에 바로 인용하거나 방법을 가져다 쓸 수 있음 |
| 4 | 같은 문제를 다룸, 비교 근거로 쓸 만함 |
| 3 | 관련 분야, 배경 설명에 쓸 수 있음 |
| 2 | 일부 겹침, 참고 정도 |
| 1 | 거의 무관 |
| 0 | 무관 |

판정 기준이 되는 프로젝트 설명은 `config.ts`의 `PROJECT_CONTEXT`에 있고, 같은 이름의 환경 변수로 바꿀 수 있습니다.

### 3-3. 웹 경로 (`claude.ts`의 `webResearch`)

```mermaid
flowchart TD
  W1["1. Sonnet에 조사 요청<br/>키워드 + 이미 저장된 URL 최대 60개"] --> W2["2. web_search 최대 4회<br/>한·영 검색어, 조선 3사 자료 먼저"]
  W2 --> W3["3. web_fetch 최대 4회<br/>원문을 읽고 워커가 따로 보관"]
  W3 --> W4["4. save_results 도구 호출<br/>URL·유형·점수·요약·근거"]
  W4 -.->|중간에 멈추면 이어서, 최대 6번| W2
  W4 --> W5["5. 결과 거르기<br/>3점 미만·잘못된 URL·기존 URL 제외, 최대 5건"]
  W5 --> W6["6. 근거 대조<br/>3단계에서 읽은 원문에 그대로 있는지"]
```

| 단계 | 자세한 동작 |
|---|---|
| 도구 | Claude API의 서버 도구 `web_search`(검색)와 `web_fetch`(원문 읽기), 우리가 정의한 도구 `save_results`(결과 제출)를 함께 줍니다. 검색과 읽기는 Anthropic 서버에서 실행됩니다. |
| 지시문 | 공식 기관·기업 기술 자료, 학회·학술지, 정부·공공 자료, 전문 매체를 우선하고, 조선소 주제는 국내 조선 3사(삼성중공업, HD현대중공업, 한화오션) 공개 자료를 먼저 찾게 합니다. 저장할 자료는 반드시 `web_fetch`로 원문을 읽게 합니다. |
| 이어서 실행 | 서버 도구 작업이 길어지면 응답이 `pause_turn`으로 멈춥니다. 워커가 받은 내용을 그대로 다시 보내 이어 가게 합니다. `save_results` 없이 끝나면 한 번 더 요청하면서 `save_results`를 강제로 호출하게 합니다. 최대 6번까지 주고받습니다. |
| 원문 보관 | 응답에 들어 있는 `web_fetch` 결과(페이지 본문)를 URL별로 따로 모아 둡니다. 근거 대조에 씁니다. |
| 거르기 | 관련도 3점 미만, URL 형식이 아닌 것, 이 키워드로 이미 저장된 URL은 버리고 최대 `WEB_MAX_RESULTS`(5)건만 남깁니다. |

### 3-4. 근거 문장 대조 (`text.ts`의 `evidenceIn`)
Claude가 낸 근거 문장이 **원문 안에 실제로 있는지** 코드로 확인합니다.
- 비교할 원문: 논문은 초록, 웹은 `web_fetch`로 읽은 본문
- 공백, 따옴표 모양(“ ” ‘ ’), 대시(– —), 대소문자, 유니코드 형태(NFKC)를 맞춘 뒤 부분 문자열인지 봅니다.
- 15자 미만인 근거는 확인하지 않습니다(우연히 겹치는 것을 막기 위해).
- 확인되면 `evidence_verified = true` → 웹에 **원문에서 확인됨**, 아니면 **원문 대조 안 됨**으로 표시됩니다.

번역하거나 바꿔 쓴 문장은 통과하지 못하므로, 지시문에서 "글자 그대로 복사, 번역하지 않음"을 요구합니다.

### 3-5. 저장과 중복 방지 (`db.ts`)

```mermaid
flowchart TD
  F["논문 경로 결과 + 웹 경로 결과"] --> D1["7. 자료 저장 (documents)<br/>dedupe_key로 한 번만"]
  D1 --> D2["8. 결과 연결 (findings)<br/>키워드+자료 쌍은 한 번만 · 상태 '검토 전'"]
  D2 --> D3["9. 실행 기록<br/>keywords.last_run_at · runs에 토큰과 횟수"]
```

- `documents.dedupe_key`(예: `doi:10.1016/...`, `arxiv:2401.01234`, `url:https://...`)가 고유 값이라, 다른 키워드에서 같은 자료를 찾아도 자료는 한 번만 저장되고 결과만 키워드별로 붙습니다.
- `findings`는 `(keyword_id, document_id)` 쌍이 고유해서 같은 키워드에 같은 자료가 두 번 붙지 않습니다. 이미 팀원이 채택·제외한 결과도 덮어쓰지 않습니다.

---

## 4. DB 구조

`supabase/schema.sql` 한 파일로 만들어집니다.

```mermaid
erDiagram
  keywords ||--o{ findings : "검색 결과"
  documents ||--o{ findings : "자료"
  runs ||--o{ findings : "찾은 실행"
  keywords {
    uuid id PK
    text category "조선소, 배치 알고리즘, 딥러닝, 강화학습"
    text subcategory
    text query_ko
    text query_en
    text_arr sources "web, academic"
    int interval_days
    bool active
    timestamptz last_run_at
  }
  documents {
    uuid id PK
    text dedupe_key UK
    text title
    text url
    text doi
    text doc_type "논문, 데이터셋, 기술 문서, 기사, 기타"
    text source "openalex, arxiv, web"
    int year
    int citation_count
    text abstract
  }
  findings {
    uuid id PK
    uuid keyword_id FK
    uuid document_id FK
    uuid run_id FK
    text summary_ko
    text evidence
    bool evidence_verified
    int relevance "0-5"
    text status "검토 전, 채택, 제외"
    text note
  }
  runs {
    uuid id PK
    timestamptz started_at
    text status "running, success, failed"
    int new_findings
    bigint input_tokens
    bigint output_tokens
    int web_searches
    int web_fetches
    text error
  }
```

- **`keyword_stats` 뷰**: 키워드마다 전체 결과 수, 검토 전 수, 최근 7일 새 결과 수를 붙여 웹 왼쪽 목록에 씁니다.
- **초기 키워드 10개**: 조선소(블록, 생산 일정, 환경, 연구, 장비), 배치 알고리즘(적치 배치, 재취급 최소화), 딥러닝(인식), 강화학습(배치·스케줄링 2개).

### 권한 (Row Level Security)
| 누가 | 할 수 있는 것 |
|---|---|
| 로그인한 팀원 | 모든 키워드·자료·결과·실행 기록 보기, 키워드 추가·수정, 자기가 만든 키워드 삭제, 결과의 **상태·메모만** 수정 |
| 로그인 안 한 사람 | 아무것도 못 봄 |
| 워커 (service_role 키) | RLS를 거치지 않고 모두 읽고 씀 |

결과의 요약·근거·점수는 팀원이 바꿀 수 없게 열 단위로 막았습니다(`grant update (status, note, reviewed_by, reviewed_at)`).

---

## 5. 웹 대시보드

- **로그인**: 이메일을 넣으면 로그인 링크가 옵니다. Supabase에서 회원가입을 끄고 팀원만 초대하므로, 초대받지 않은 이메일은 로그인할 수 없습니다.
- **왼쪽 목록**: 대분류별 키워드, 키워드별 전체 결과 수와 최근 7일 새 결과 수(+N). 자동 검색을 멈춘 키워드는 줄이 그어져 보입니다.
- **최근 7일 새 자료**: 모든 키워드의 새 결과를 한곳에서 검토합니다. 처음에는 "검토 전"만 보여 줍니다.
- **키워드 화면**: 검색어, 소스, 주기, 마지막 검색 시각, 자동 검색 멈추기/다시 켜기.
- **결과 카드**: 제목(원문 링크), 유형·연도·게재처·인용 수·저자, 관련도, 신규 표시, 한국어 요약, 근거 문장과 확인 여부, 채택/제외 버튼, 메모.
- **필터·정렬**: 상태, 자료 유형, 최소 관련도, 원문 확인된 근거만, 제목·요약 검색 / 최근 발견순, 관련도순, 최신 연도순, 인용 많은 순.
- **키워드 추가**: 대분류, 소분류, 한국어·영어 검색어, 소스(웹/학술), 실행 주기(1~30일). 다음 자동 실행 때 검색됩니다.
- 휴대폰 화면, 어두운 모드도 지원합니다.

---

## 6. 처음 설정하기

약 30분 걸립니다. 순서대로 하세요.

### 6-1. Supabase
1. [supabase.com](https://supabase.com)에서 새 프로젝트를 만듭니다. 지역은 **Northeast Asia (Seoul)**.
2. 왼쪽 **SQL Editor**에서 `supabase/schema.sql` 내용을 통째로 붙여 넣고 **Run**.
3. **Authentication > Sign In / Providers**에서 **Allow new users to sign up**을 끕니다.
4. **Authentication > Users > Invite user**로 팀원 이메일을 초대합니다.
5. **Project Settings > API Keys**에서 복사해 둡니다.
   - **Project URL**
   - **anon(또는 publishable) 키** → 웹에 넣음
   - **service_role(또는 secret) 키** → 워커에만 넣음. **웹 코드나 저장소 파일에 절대 넣지 마세요.**

### 6-2. Claude API 키
1. claude.ai **Settings > Billing**의 **API credits**에서 Claude Console 조직을 연결합니다(Max 구독 7일 이후 가능).
2. [platform.claude.com](https://platform.claude.com)에서 **API 키**를 만듭니다.
3. Console에서 **월 사용 한도**를 크레딧 금액 이하로 걸어 두면, 크레딧을 넘겨 과금되는 일을 막을 수 있습니다.

### 6-3. GitHub Actions
1. 저장소 **Settings > Secrets and variables > Actions**
   - **Secrets**: `ANTHROPIC_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, (선택) `S2_API_KEY`
   - **Variables** (선택): `CONTACT_EMAIL`, `MAX_KEYWORDS_PER_RUN`
2. **Actions** 탭 > **자료 서치** > **Run workflow**로 한 번 직접 돌려 봅니다.
   - 키워드 하나만 시험하려면 Supabase **Table Editor > keywords**에서 id를 복사해 `keyword_id` 칸에 넣습니다.
3. 로그 마지막 줄에 `완료: 키워드 n/n, 새 결과 n건, 토큰 …`이 나오면 성공입니다.

> 비공개 저장소는 GitHub 무료 플랜 기준 Actions를 월 2,000분 쓸 수 있습니다. 하루 한 번 실행에 보통 10~20분 정도 듭니다. 공개 저장소는 표준 러너가 무료입니다.

### 6-4. 웹 배포 (Vercel)
1. [vercel.com](https://vercel.com) > **Add New > Project**에서 이 저장소를 가져옵니다.
2. **Root Directory**: `web` / Framework: **Vite**(자동 인식)
3. **Environment Variables**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
4. **Deploy**. 배포가 끝나면 `https://○○○.vercel.app` 주소가 나옵니다. **이 주소를 팀원에게 공유합니다.**
5. Supabase **Authentication > URL Configuration**에 배포 주소를 넣습니다.
   - **Site URL**: `https://○○○.vercel.app`
   - **Redirect URLs**: `https://○○○.vercel.app/**`

---

## 7. 환경 변수와 비용 조절

### 워커 (`worker/`, GitHub Secrets·Variables)
| 변수 | 필수 | 기본값 | 뜻 |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | ✅ | | Claude Console API 키 |
| `SUPABASE_URL` | ✅ | | Supabase 프로젝트 URL |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | | Supabase service_role 키 |
| `S2_API_KEY` | | | Semantic Scholar 키 (없으면 그 소스는 건너뜀) |
| `CONTACT_EMAIL` | | | OpenAlex 요청에 붙일 연락 이메일 |
| `MAX_KEYWORDS_PER_RUN` | | 10 | 한 번 실행에 처리할 키워드 수 |
| `ACADEMIC_PER_SOURCE` | | 8 | 논문 소스별 후보 수 |
| `WEB_MAX_SEARCHES` | | 4 | 키워드당 웹 검색 횟수 |
| `WEB_MAX_FETCHES` | | 4 | 키워드당 원문 읽기 횟수 |
| `WEB_MAX_RESULTS` | | 5 | 키워드당 저장할 웹 자료 수 |
| `MIN_RELEVANCE` | | 3 | 이 점수 미만은 저장하지 않음 |
| `RESEARCH_MODEL` | | `claude-sonnet-5-5` | 웹 조사 모델 |
| `JUDGE_MODEL` | | `claude-haiku-5-5` | 논문 판정 모델 |
| `PROJECT_CONTEXT` | | 테트리스 프로젝트 설명 | 관련도 판단 기준이 되는 프로젝트 설명 |
| `RESEARCH_END_DATE` | | `2026-12-23` | 이 날짜(KST)가 지나면 실행하지 않음. 워크플로 파일의 `env:`에 적혀 있음 |

워크플로에서 새 변수를 쓰려면 `.github/workflows/research.yml`의 `env:`에 `변수명: ${{ vars.변수명 }}` 줄을 더하세요.

### 웹 (`web/`, Vercel 환경 변수)
| 변수 | 뜻 |
|---|---|
| `VITE_SUPABASE_URL` | Supabase 프로젝트 URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase anon(publishable) 키 |
| `VITE_RESEARCH_END_DATE` | (선택) 화면에 보여 줄 자동 검색 마지막 날. 기본 `2026-12-23` |

### 검색 기간
자동 검색은 **2026-12-23(KST)까지**입니다. 두 곳에서 막습니다.
1. `.github/workflows/research.yml`의 첫 단계 **검색 기간 확인**: 날짜가 지났으면 나머지 단계를 모두 건너뜁니다(Actions 시간도 거의 안 씀).
2. `worker/src/index.ts`: 혹시 워커가 실행돼도 날짜가 지났으면 DB나 API를 부르기 전에 끝납니다.

기간을 늘리려면 워크플로의 `RESEARCH_END_DATE`(와 웹의 `VITE_RESEARCH_END_DATE`)를 바꾸세요. 완전히 끄려면 GitHub **Actions > 자료 서치 > ⋯ > Disable workflow**를 누르면 됩니다.

### 비용 보는 법
Supabase **Table Editor > runs**에 실행마다 `input_tokens`, `output_tokens`, `web_searches`, `web_fetches`가 남습니다. 첫 주 기록을 보고 크레딧 안에 들어오는지 확인한 뒤, 넘칠 것 같으면 다음 순서로 줄이세요.
1. 웹이 꼭 필요 없는 키워드는 소스를 **학술**만 남기기 (웹 경로가 가장 비쌈)
2. 자주 볼 필요 없는 키워드는 `interval_days`를 3~7일로 늘리기
3. `WEB_MAX_SEARCHES`, `WEB_MAX_FETCHES` 줄이기
4. `RESEARCH_MODEL`을 `claude-haiku-5-5`로 바꾸기

---

## 8. 내 PC에서 개발하기

```bash
# 워커
cd worker
cp .env.example .env      # 값 채우기
npm install
npm test                  # 네트워크 없이 점검 (URL 정리, 중복 키, 근거 대조, arXiv 파싱)
npm run typecheck         # 타입 검사
npm run local             # .env를 읽어 실제 실행

# 웹
cd web
cp .env.example .env      # 값 채우기
npm install
npm run dev               # http://localhost:5173
```

로컬에서 웹 로그인을 시험하려면 Supabase **Redirect URLs**에 `http://localhost:5173/**`도 넣으세요.

---

## 9. 문제 해결

| 증상 | 확인할 것 |
|---|---|
| 로그인 링크가 안 와요 | Supabase에서 그 이메일을 초대했는지. 스팸함. Supabase 기본 메일은 시간당 보낼 수 있는 수가 적습니다. |
| "초대받은 팀원 이메일만 로그인할 수 있어요" | 회원가입을 꺼 둔 상태에서 초대 안 된 이메일입니다. **Invite user**로 초대하세요. |
| 링크를 누르면 localhost로 가요 | **URL Configuration**의 Site URL을 Vercel 주소로 바꾸세요. |
| 웹에 "설정이 필요해요" | Vercel 환경 변수 두 개를 넣고 **다시 배포(Redeploy)**하세요. Vite는 빌드할 때 값을 넣습니다. |
| Actions가 `환경 변수 … 가 없습니다`로 실패 | Secrets 이름이 정확한지 확인하세요. |
| Actions가 401/403으로 실패 | API 키가 맞는지, Console에 크레딧이 들어왔는지(연결 후 며칠 걸릴 수 있음) 확인하세요. |
| `실행할 키워드 0개` | 모든 키워드가 아직 주기가 안 됐습니다. 정상입니다. 바로 돌리려면 `keyword_id`를 넣어 수동 실행하세요. |
| 결과가 너무 적어요 | `MIN_RELEVANCE`를 2로 낮추거나, 영어 검색어를 더 일반적인 표현으로 바꿔 보세요. |
| 12/24 이후 Actions 로그에 "검색 기간이 끝나 실행하지 않습니다" | 정상입니다. 마감일 이후 자동 종료된 상태입니다. |
| 예약 시간이 조금 늦어요 | GitHub 예약 실행은 서버가 붐비면 몇 분~수십 분 늦게 시작할 수 있습니다. |

---

## 10. 한계와 다음 할 일

- **실제 API로는 아직 검증 전입니다.** 개발 환경에서 외부 API에 접속할 수 없어, 타입 검사·오프라인 테스트·웹 빌드·가짜 데이터 화면 확인까지만 했습니다. 첫 실행 로그를 보고 조정이 필요할 수 있습니다.
- **부족하면 다시 검색하는 루프는 뺐습니다.** 비용을 줄이려는 선택입니다. 대신 매일 실행하면서 새 자료를 이어서 찾습니다.
- **국내 논문(KCI, RISS)은 직접 연동하지 않았습니다.** 지금은 OpenAlex에 들어 있는 국내 학술지만 잡힙니다.
- **웹 근거 대조는 `web_fetch`로 읽은 페이지만** 확인할 수 있습니다. 검색 결과만 보고 저장한 자료는 "원문 대조 안 됨"으로 나옵니다.
- 다음 후보: Notion으로 채택 자료 내보내기, 채택 자료로 마크다운 보고서 만들기, KCI Open API 연동.
