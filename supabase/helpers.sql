-- 예약 작업(Claude)이 결과를 안전하게 저장할 때 쓰는 함수 (Supabase에 적용됨: migration save_finding_helpers)

create or replace function public.make_dedupe_key(p_url text, p_doi text)
returns text language sql immutable as $$
  select case
    when nullif(trim(p_doi), '') is not null
      then 'doi:' || lower(regexp_replace(trim(p_doi), '^https?://(dx\.)?doi\.org/', ''))
    when p_url ~* 'arxiv\.org/(abs|pdf)/[0-9]+\.[0-9]+'
      then 'arxiv:' || substring(p_url from '(?i)arxiv\.org/(?:abs|pdf)/([0-9]+\.[0-9]+)')
    else 'url:' || regexp_replace(regexp_replace(regexp_replace(trim(p_url), '#.*$', ''), '^http:', 'https:'), '/+$', '')
  end
$$;

create or replace function public.save_finding(p_keyword uuid, p_run uuid, item jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_key text := make_dedupe_key(item->>'url', item->>'doi');
  v_doc uuid;
  v_type text := coalesce(nullif(item->>'doc_type', ''), '기타');
  v_rel int := (item->>'relevance')::int;
  v_rows int;
begin
  if coalesce(trim(item->>'title'), '') = '' or coalesce(trim(item->>'url'), '') = '' then
    return 'skipped: title/url 없음';
  end if;
  if v_rel is null or v_rel < 3 then
    return 'skipped: 관련도 3 미만';
  end if;
  if v_type not in ('논문', '데이터셋', '기술 문서', '기사', '기타') then v_type := '기타'; end if;

  select id into v_doc from documents where dedupe_key = v_key;
  if v_doc is null then
    insert into documents (dedupe_key, title, url, doi, doc_type, source, authors, year, venue, citation_count, abstract)
    values (
      v_key, trim(item->>'title'), trim(item->>'url'), nullif(item->>'doi', ''), v_type,
      coalesce(nullif(item->>'source', ''), 'web'),
      case when jsonb_typeof(item->'authors') = 'array'
           then array(select jsonb_array_elements_text(item->'authors')) end,
      nullif(item->>'year', '')::int, nullif(item->>'venue', ''),
      nullif(item->>'citation_count', '')::int, nullif(item->>'abstract', '')
    )
    on conflict (dedupe_key) do nothing
    returning id into v_doc;
    if v_doc is null then select id into v_doc from documents where dedupe_key = v_key; end if;
  end if;

  insert into findings (keyword_id, document_id, run_id, summary_ko, evidence, evidence_verified, relevance)
  values (p_keyword, v_doc, p_run, coalesce(item->>'summary_ko', ''), nullif(item->>'evidence', ''),
          coalesce((item->>'evidence_verified')::boolean, false), least(greatest(v_rel, 0), 5))
  on conflict (keyword_id, document_id) do nothing;
  get diagnostics v_rows = row_count;
  return case when v_rows = 1 then 'new' else 'duplicate' end;
end
$$;

revoke all on function public.save_finding(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.make_dedupe_key(text, text) from public, anon, authenticated;

create or replace function public.known_urls(p_keyword uuid)
returns table (dedupe_key text, url text) language sql stable security definer set search_path = public as $$
  select d.dedupe_key, d.url from findings f join documents d on d.id = f.document_id where f.keyword_id = p_keyword
$$;
revoke all on function public.known_urls(uuid) from public, anon, authenticated;
