import { searchAcademic } from './academic.js';
import { judgeCandidates, webResearch } from './claude.js';
import { config, pastEndDate } from './config.js';
import { dueKeywords, finishRun, knownForKeyword, markKeywordRun, saveFindings, startRun } from './db.js';
import { addUsage, emptyUsage, type Keyword } from './types.js';

async function processKeyword(k: Keyword, runId: string, usage: ReturnType<typeof emptyUsage>): Promise<number> {
  const onUsage = (u: Parameters<typeof addUsage>[1]) => addUsage(usage, u);
  const known = await knownForKeyword(k.id);
  // 두 번째 실행부터는 마지막 실행 2주 전 이후에 나온 논문만 (색인이 늦게 되는 경우를 감안)
  const since = k.last_run_at ? new Date(new Date(k.last_run_at).getTime() - 14 * 86_400_000) : null;
  let added = 0;

  if (k.sources.includes('academic')) {
    const queries = [k.query_en, k.query_ko].filter((q): q is string => !!q?.trim());
    const candidates = (await searchAcademic(queries, since)).filter((c) => !known.keys.has(c.dedupeKey));
    console.log(`  학술 후보 ${candidates.length}건`);
    if (candidates.length) {
      const findings = await judgeCandidates(k, candidates, onUsage);
      const n = await saveFindings(k.id, runId, findings);
      console.log(`  학술 저장 ${n}건 (판정 통과 ${findings.length}건)`);
      added += n;
      findings.forEach((f) => known.urls.push(f.candidate.url));
    }
  }

  if (k.sources.includes('web')) {
    const findings = (await webResearch(k, known.urls, onUsage)).filter((f) => !known.keys.has(f.candidate.dedupeKey));
    const n = await saveFindings(k.id, runId, findings);
    console.log(`  웹 저장 ${n}건`);
    added += n;
  }

  await markKeywordRun(k.id);
  return added;
}

async function main() {
  if (pastEndDate()) {
    console.log(`검색 기간(${config.endDate}까지, KST)이 끝나 실행하지 않습니다.`);
    return;
  }
  const keywords = await dueKeywords();
  console.log(`실행할 키워드 ${keywords.length}개 (최대 ${config.maxKeywordsPerRun}개)`);
  if (keywords.length === 0) return;

  const runId = await startRun();
  const usage = emptyUsage();
  let newFindings = 0;
  let done = 0;
  const errors: string[] = [];

  for (const k of keywords) {
    console.log(`\n▶ ${k.category} > ${k.subcategory ?? ''} : ${k.query_en}`);
    try {
      newFindings += await processKeyword(k, runId, usage);
      done++;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`  실패: ${msg}`);
      errors.push(`${k.query_en}: ${msg}`);
    }
  }

  const status = done === 0 && errors.length ? 'failed' : 'success';
  await finishRun(runId, status, {
    keywords: done,
    newFindings,
    usage,
    error: errors.length ? errors.join('\n').slice(0, 4000) : undefined,
  });
  console.log(
    `\n완료: 키워드 ${done}/${keywords.length}, 새 결과 ${newFindings}건, ` +
      `토큰 입력 ${usage.inputTokens} / 출력 ${usage.outputTokens}, 웹 검색 ${usage.webSearches}회, 원문 읽기 ${usage.webFetches}회`,
  );
  if (status === 'failed') process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
