import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  CATEGORIES,
  STATUSES,
  configured,
  supabase,
  type FindingRow,
  type KeywordStat,
  type Run,
  type Status,
} from './lib/supabase'

const NEW_DAYS = 7
// 자동 검색 마지막 날 (KST). 워커·워크플로의 RESEARCH_END_DATE와 같게 맞춤
const END_DATE = (import.meta.env.VITE_RESEARCH_END_DATE as string | undefined) || '2026-12-23'
const ended = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10) > END_DATE
const endLabel = `${Number(END_DATE.slice(5, 7))}월 ${Number(END_DATE.slice(8, 10))}일`
const isNew = (iso: string) => Date.now() - new Date(iso).getTime() < NEW_DAYS * 86_400_000
const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '아직 없음'

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  if (!configured) return <Notice title="설정이 필요해요" body=".env 파일에 VITE_SUPABASE_URL과 VITE_SUPABASE_ANON_KEY를 넣어 주세요." />
  if (!ready) return null
  return session ? <Dashboard session={session} /> : <Login />
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className="center">
      <div className="card narrow">
        <h1>{title}</h1>
        <p className="muted">{body}</p>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ 로그인
function Login() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  const validEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())

  function explain(raw: string, during: 'send' | 'verify'): string {
    const m = raw.toLowerCase()
    if (m.includes('api key')) return '웹 설정 오류예요(Supabase 키). 관리자에게 알려 주세요.'
    if (m.includes('signups not allowed') || m.includes('not allowed for otp') || m.includes('user not found'))
      return '초대받은 팀원 이메일만 로그인할 수 있어요.'
    if (m.includes('rate limit') || m.includes('security purposes')) return '로그인 메일을 너무 자주 요청했어요. 1분 뒤에 다시 시도해 주세요.'
    if (during === 'verify' && (m.includes('expired') || m.includes('invalid')))
      return '코드가 틀렸거나 만료됐어요. 가장 최근에 받은 메일의 코드를 넣어 주세요.'
    return raw
  }

  async function sendCode(e: FormEvent) {
    e.preventDefault()
    if (!validEmail(email)) return setError('이메일 주소를 확인해 주세요.')
    setBusy(true)
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: false, emailRedirectTo: window.location.origin },
    })
    setBusy(false)
    if (error) return setError(explain(error.message, 'send'))
    setInfo('메일로 보낸 6자리 코드를 넣어 주세요. 메일이 안 보이면 스팸함도 확인해 주세요.')
    setStep('code')
  }

  async function verify(e: FormEvent) {
    e.preventDefault()
    if (!validEmail(email)) return setError('이메일 주소를 확인해 주세요.')
    const token = code.replace(/\s/g, '')
    if (!/^\d{6,10}$/.test(token)) return setError('메일에 있는 숫자 코드를 넣어 주세요.')
    setBusy(true)
    // 로그인 메일의 코드와 초대 메일의 코드를 모두 받는다
    let res = await supabase.auth.verifyOtp({ email: email.trim(), token, type: 'email' })
    if (res.error) {
      const invite = await supabase.auth.verifyOtp({ email: email.trim(), token, type: 'invite' })
      if (!invite.error) res = invite
    }
    setBusy(false)
    if (res.error) setError(explain(res.error.message, 'verify'))
  }

  const clear = () => error && setError('')

  return (
    <div className="center">
      <form className="card narrow" onSubmit={step === 'email' ? sendCode : verify} onChange={clear}>
        <p className="eyebrow">오차와 편향</p>
        <h1>자료 서치</h1>
        <p className="muted">
          {step === 'email' ? '팀원 이메일로 6자리 로그인 코드를 보내 드려요.' : info || '받은 메일의 6자리 코드를 넣어 주세요.'}
        </p>
        <label className="field">
          이메일
          <input type="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} disabled={step === 'code'} />
        </label>
        {step === 'code' && (
          <label className="field">
            6자리 코드 (메일에 있는 숫자)
            <input inputMode="numeric" autoComplete="one-time-code" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
          </label>
        )}
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? '확인 중…' : step === 'email' ? '로그인 메일 받기' : '로그인'}
        </button>
        {step === 'email' ? (
          <button
            type="button"
            className="link"
            onClick={() => (validEmail(email) ? (setError(''), setInfo('받은 메일(초대 메일 포함)의 6자리 코드를 넣어 주세요.'), setStep('code')) : setError('이메일을 먼저 넣어 주세요.'))}
          >
            이미 받은 메일에 코드가 있어요
          </button>
        ) : (
          <button type="button" className="link" onClick={() => { setStep('email'); setCode(''); setError('') }}>
            이메일 다시 입력
          </button>
        )}
      </form>
    </div>
  )
}

// ------------------------------------------------------------------ 대시보드
type View = { kind: 'new' } | { kind: 'keyword'; id: string }

function Dashboard({ session }: { session: Session }) {
  const [keywords, setKeywords] = useState<KeywordStat[]>([])
  const [lastRun, setLastRun] = useState<Run | null>(null)
  const [view, setView] = useState<View>({ kind: 'new' })
  const [adding, setAdding] = useState(false)
  const [loadError, setLoadError] = useState('')

  const loadKeywords = useCallback(async () => {
    const [kw, run] = await Promise.all([
      supabase.from('keyword_stats').select('*').order('category').order('created_at'),
      supabase.from('runs').select('*').order('started_at', { ascending: false }).limit(1).maybeSingle(),
    ])
    if (kw.error) setLoadError(kw.error.message)
    else setKeywords(kw.data as KeywordStat[])
    if (!run.error) setLastRun(run.data as Run | null)
  }, [])

  useEffect(() => {
    loadKeywords()
  }, [loadKeywords])

  const grouped = useMemo(() => {
    const map = new Map<string, KeywordStat[]>()
    for (const c of CATEGORIES) map.set(c, [])
    for (const k of keywords) map.set(k.category, [...(map.get(k.category) ?? []), k])
    return [...map.entries()]
  }, [keywords])

  const totalNew = keywords.reduce((s, k) => s + k.new_7d, 0)
  const selected = view.kind === 'keyword' ? keywords.find((k) => k.id === view.id) : undefined

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <p className="eyebrow">오차와 편향</p>
          <h1>자료 서치</h1>
        </div>
        <button className={`nav ${view.kind === 'new' ? 'active' : ''}`} onClick={() => setView({ kind: 'new' })}>
          <span>최근 {NEW_DAYS}일 새 자료</span>
          {totalNew > 0 && <span className="pill accent">{totalNew}</span>}
        </button>
        {grouped.map(([cat, list]) => (
          <section key={cat} className="group">
            <h2>{cat}</h2>
            {list.length === 0 && <p className="muted small">키워드 없음</p>}
            {list.map((k) => (
              <button
                key={k.id}
                className={`nav ${view.kind === 'keyword' && view.id === k.id ? 'active' : ''} ${k.active ? '' : 'inactive'}`}
                onClick={() => setView({ kind: 'keyword', id: k.id })}
                title={k.query_en}
              >
                <span className="nav-label">
                  {k.subcategory && <span className="sub">{k.subcategory}</span>}
                  {k.query_ko || k.query_en}
                </span>
                <span className="counts">
                  {k.new_7d > 0 && <span className="pill accent">+{k.new_7d}</span>}
                  <span className="pill">{k.total}</span>
                </span>
              </button>
            ))}
          </section>
        ))}
        {ended() ? (
          <p className="small muted ended">자동 검색이 {endLabel}에 끝났어요. 지금까지 모은 자료는 계속 볼 수 있어요.</p>
        ) : (
          <button className="add" onClick={() => setAdding(true)}>
            + 키워드 추가
          </button>
        )}
        <footer className="sidebar-foot">
          <p className="small muted">자동 검색: {endLabel}까지</p>
          <p className="small muted">
            마지막 실행: {lastRun ? fmtDate(lastRun.started_at) : '아직 없음'}
            {lastRun && (
              <>
                <br />
                {lastRun.status === 'failed' ? '실패' : lastRun.status === 'running' ? '실행 중' : `새 자료 ${lastRun.new_findings}건`}
              </>
            )}
          </p>
          <p className="small muted">
            {session.user.email} · <button className="link" onClick={() => supabase.auth.signOut()}>로그아웃</button>
          </p>
        </footer>
      </aside>

      <main className="main">
        {loadError && <p className="error">불러오기 실패: {loadError}</p>}
        {view.kind === 'keyword' && selected ? (
          <KeywordHeader keyword={selected} onChanged={loadKeywords} />
        ) : (
          <header className="page-head">
            <h1>최근 {NEW_DAYS}일 새 자료</h1>
            <p className="muted">모든 키워드에서 새로 찾은 자료예요. 검토하고 채택·제외를 골라 주세요.</p>
          </header>
        )}
        <Findings key={view.kind === 'keyword' ? view.id : 'new'} keywordId={view.kind === 'keyword' ? view.id : null} userId={session.user.id} onReviewed={loadKeywords} />
      </main>

      {adding && (
        <AddKeyword
          onClose={() => setAdding(false)}
          onAdded={async (id) => {
            setAdding(false)
            await loadKeywords()
            setView({ kind: 'keyword', id })
          }}
        />
      )}
    </div>
  )
}

function KeywordHeader({ keyword: k, onChanged }: { keyword: KeywordStat; onChanged: () => void }) {
  async function toggle() {
    await supabase.from('keywords').update({ active: !k.active }).eq('id', k.id)
    onChanged()
  }
  return (
    <header className="page-head">
      <p className="eyebrow">
        {k.category}
        {k.subcategory ? ` · ${k.subcategory}` : ''}
      </p>
      <h1>{k.query_ko || k.query_en}</h1>
      <p className="muted">
        {k.query_ko && <>영어 검색어: {k.query_en} · </>}
        소스: {k.sources.map((s) => (s === 'web' ? '웹' : '학술')).join(', ')} · {k.interval_days}일마다 · 마지막 검색 {fmtDate(k.last_run_at)}
      </p>
      <div className="row">
        <span className="small muted">
          전체 {k.total}건 · 검토 전 {k.unreviewed}건
        </span>
        <button className="ghost" onClick={toggle}>
          {k.active ? '자동 검색 멈추기' : '자동 검색 다시 켜기'}
        </button>
      </div>
    </header>
  )
}

// ------------------------------------------------------------------ 결과 목록
type Sort = 'new' | 'relevance' | 'year' | 'citations'

function Findings({ keywordId, userId, onReviewed }: { keywordId: string | null; userId: string; onReviewed: () => void }) {
  const [rows, setRows] = useState<FindingRow[] | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState<Status | '전체'>(keywordId ? '전체' : '검토 전')
  const [type, setType] = useState('전체')
  const [minRel, setMinRel] = useState(0)
  const [verifiedOnly, setVerifiedOnly] = useState(false)
  const [text, setText] = useState('')
  const [sort, setSort] = useState<Sort>('new')

  useEffect(() => {
    let q = supabase.from('findings').select('*, documents(*), keywords(query_en, query_ko, category)')
    if (keywordId) q = q.eq('keyword_id', keywordId)
    else q = q.gte('first_seen_at', new Date(Date.now() - NEW_DAYS * 86_400_000).toISOString())
    q.order('first_seen_at', { ascending: false })
      .limit(500)
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setRows(data as FindingRow[])
      })
  }, [keywordId])

  const types = useMemo(() => ['전체', ...new Set((rows ?? []).map((r) => r.documents?.doc_type).filter(Boolean) as string[])], [rows])

  const visible = useMemo(() => {
    const t = text.trim().toLowerCase()
    const list = (rows ?? []).filter(
      (r) =>
        (status === '전체' || r.status === status) &&
        (type === '전체' || r.documents?.doc_type === type) &&
        (r.relevance ?? 0) >= minRel &&
        (!verifiedOnly || r.evidence_verified) &&
        (!t || `${r.documents?.title} ${r.summary_ko} ${r.evidence ?? ''} ${r.note ?? ''}`.toLowerCase().includes(t)),
    )
    const by: Record<Sort, (a: FindingRow, b: FindingRow) => number> = {
      new: (a, b) => b.first_seen_at.localeCompare(a.first_seen_at),
      relevance: (a, b) => (b.relevance ?? 0) - (a.relevance ?? 0),
      year: (a, b) => (b.documents?.year ?? 0) - (a.documents?.year ?? 0),
      citations: (a, b) => (b.documents?.citation_count ?? -1) - (a.documents?.citation_count ?? -1),
    }
    return [...list].sort(by[sort])
  }, [rows, status, type, minRel, verifiedOnly, text, sort])

  async function review(id: string, patch: { status?: Status; note?: string }) {
    const { error } = await supabase
      .from('findings')
      .update({ ...patch, reviewed_by: userId, reviewed_at: new Date().toISOString() })
      .eq('id', id)
    if (error) {
      setError(error.message)
      return
    }
    setRows((prev) => prev?.map((r) => (r.id === id ? { ...r, ...patch } : r)) ?? prev)
    if (patch.status) onReviewed()
  }

  if (error) return <p className="error">{error}</p>
  if (!rows) return <p className="muted">불러오는 중…</p>

  return (
    <>
      <div className="filters">
        <div className="segmented">
          {(['전체', ...STATUSES] as const).map((s) => (
            <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>
              {s}
            </button>
          ))}
        </div>
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="자료 유형">
          {types.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select value={minRel} onChange={(e) => setMinRel(Number(e.target.value))} aria-label="최소 관련도">
          <option value={0}>관련도 전체</option>
          <option value={4}>관련도 4 이상</option>
          <option value={5}>관련도 5만</option>
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="정렬">
          <option value="new">최근 발견순</option>
          <option value="relevance">관련도순</option>
          <option value="year">최신 연도순</option>
          <option value="citations">인용 많은 순</option>
        </select>
        <label className="check">
          <input type="checkbox" checked={verifiedOnly} onChange={(e) => setVerifiedOnly(e.target.checked)} />
          원문 확인된 근거만
        </label>
        <input className="search" placeholder="제목·요약 검색" value={text} onChange={(e) => setText(e.target.value)} />
      </div>

      <p className="small muted">{visible.length}건</p>
      {visible.length === 0 && (
        <div className="empty">
          {rows.length === 0 ? '아직 찾은 자료가 없어요. 다음 자동 실행 때 채워져요.' : '조건에 맞는 자료가 없어요.'}
        </div>
      )}
      <ul className="list">
        {visible.map((r) => (
          <FindingCard key={r.id} row={r} showKeyword={!keywordId} onReview={(p) => review(r.id, p)} />
        ))}
      </ul>
    </>
  )
}

function FindingCard({ row: r, showKeyword, onReview }: { row: FindingRow; showKeyword: boolean; onReview: (p: { status?: Status; note?: string }) => void }) {
  const d = r.documents
  const [note, setNote] = useState(r.note ?? '')
  if (!d) return null
  const meta = [d.doc_type, d.year, d.venue, d.citation_count != null ? `인용 ${d.citation_count}` : null, d.source === 'web' ? '웹' : '학술 DB']
    .filter((x) => x !== null && x !== undefined && x !== '')
    .join(' · ')

  return (
    <li className={`item status-${r.status}`}>
      <div className="item-head">
        <div>
          {showKeyword && r.keywords && <p className="eyebrow">{r.keywords.category} · {r.keywords.query_ko || r.keywords.query_en}</p>}
          <a href={d.url} target="_blank" rel="noreferrer" className="title">
            {d.title}
          </a>
          <p className="small muted">
            {meta}
            {d.authors?.length ? ` · ${d.authors.slice(0, 3).join(', ')}${d.authors.length > 3 ? ' 외' : ''}` : ''}
          </p>
        </div>
        <div className="badges">
          {isNew(r.first_seen_at) && <span className="pill accent">신규</span>}
          <span className="rel" title="관련도 (0~5)">
            관련도 {r.relevance ?? '-'}
          </span>
        </div>
      </div>
      <p className="summary">{r.summary_ko}</p>
      {r.evidence && (
        <blockquote className="evidence">
          {r.evidence}
          <span className={`tag ${r.evidence_verified ? 'ok' : 'warn'}`}>{r.evidence_verified ? '원문에서 확인됨' : '원문 대조 안 됨'}</span>
        </blockquote>
      )}
      <div className="item-foot">
        <div className="segmented small">
          {STATUSES.map((s) => (
            <button key={s} className={r.status === s ? 'on' : ''} onClick={() => onReview({ status: s })}>
              {s}
            </button>
          ))}
        </div>
        <input
          className="note"
          placeholder="메모 (예: 기획서 3장 근거)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => note !== (r.note ?? '') && onReview({ note })}
        />
        <span className="small muted">발견 {fmtDate(r.first_seen_at)}</span>
      </div>
    </li>
  )
}

// ------------------------------------------------------------------ 키워드 추가
function AddKeyword({ onClose, onAdded }: { onClose: () => void; onAdded: (id: string) => void }) {
  const [category, setCategory] = useState<string>(CATEGORIES[0])
  const [subcategory, setSubcategory] = useState('')
  const [queryKo, setQueryKo] = useState('')
  const [queryEn, setQueryEn] = useState('')
  const [web, setWeb] = useState(true)
  const [academic, setAcademic] = useState(true)
  const [interval, setIntervalDays] = useState(1)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!queryEn.trim()) return setError('영어 검색어를 넣어 주세요. 논문 검색에 꼭 필요해요.')
    if (!web && !academic) return setError('검색 소스를 하나 이상 골라 주세요.')
    if (!Number.isInteger(interval) || interval < 1 || interval > 30) return setError('실행 주기는 1~30일 사이로 넣어 주세요.')
    setSaving(true)
    const { data, error } = await supabase
      .from('keywords')
      .insert({
        category,
        subcategory: subcategory.trim() || null,
        query_ko: queryKo.trim() || null,
        query_en: queryEn.trim(),
        sources: [...(web ? ['web'] : []), ...(academic ? ['academic'] : [])],
        interval_days: interval,
      })
      .select('id')
      .single()
    setSaving(false)
    if (error) return setError(error.message)
    onAdded(data.id)
  }

  const clear = () => error && setError('')

  return (
    <div className="overlay" onClick={onClose}>
      <form className="card modal" onClick={(e) => e.stopPropagation()} onSubmit={submit} onChange={clear}>
        <h2>키워드 추가</h2>
        <p className="muted small">다음 자동 실행 때 검색돼요. 자동 검색은 {endLabel}까지만 돌아요.</p>
        <label>
          대분류
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          소분류 (선택)
          <input value={subcategory} onChange={(e) => setSubcategory(e.target.value)} placeholder="예: 장비" />
        </label>
        <label>
          한국어 검색어 (선택)
          <input value={queryKo} onChange={(e) => setQueryKo(e.target.value)} placeholder="예: 블록 트랜스포터 적재 중량" />
        </label>
        <label>
          영어 검색어
          <input value={queryEn} onChange={(e) => setQueryEn(e.target.value)} placeholder="예: shipyard block transporter capacity" />
        </label>
        <fieldset>
          <legend>검색 소스</legend>
          <label className="check">
            <input type="checkbox" checked={web} onChange={(e) => setWeb(e.target.checked)} /> 웹
          </label>
          <label className="check">
            <input type="checkbox" checked={academic} onChange={(e) => setAcademic(e.target.checked)} /> 학술 (논문)
          </label>
        </fieldset>
        <label>
          실행 주기 (일)
          <input type="number" min={1} max={30} value={interval} onChange={(e) => setIntervalDays(Number(e.target.value))} />
        </label>
        {error && <p className="error">{error}</p>}
        <div className="row end">
          <button type="button" className="ghost" onClick={onClose}>
            취소
          </button>
          <button className="primary" disabled={saving}>
            {saving ? '저장 중…' : '추가'}
          </button>
        </div>
      </form>
    </div>
  )
}
