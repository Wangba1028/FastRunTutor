-- 老師送出履歷的同意紀錄＋檢舉功能（2026-12-25）。同意文字各版本見 consent_versions.md
create table if not exists public.teacher_consents (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  version text,                 -- null＝只變更社群宣傳意願
  items text[] not null default '{}',
  social_ok boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists teacher_consents_user on public.teacher_consents(user_id, created_at desc);
alter table public.teacher_consents enable row level security;
revoke all on public.teacher_consents from anon, authenticated;   -- 只能透過下面的函式讀寫，不能改舊紀錄

create or replace function public.teacher_consent_version() returns text language sql immutable set search_path to '' as $$ select 't1-2026-12-25'::text $$;

create or replace function public.record_teacher_consent(p_version text, p_items text[], p_social boolean default false)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if auth.uid() is null then raise exception 'ERR_AUTH'; end if;
  if p_version is distinct from public.teacher_consent_version() then raise exception 'ERR_TCONSENT_OLD'; end if;
  if not (coalesce(p_items,'{}') @> array['terms','public','truth','role','privacy','conduct']) then raise exception 'ERR_TCONSENT_ITEMS'; end if;
  insert into public.teacher_consents(user_id, version, items, social_ok)
    values (auth.uid(), p_version, array['terms','public','truth','role','privacy','conduct'], coalesce(p_social,false));
end $$;

create or replace function public.set_teacher_social(p_on boolean)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if auth.uid() is null then raise exception 'ERR_AUTH'; end if;
  if not exists (select 1 from public.teachers where user_id = auth.uid()) then raise exception 'ERR_FORBIDDEN'; end if;
  insert into public.teacher_consents(user_id, social_ok) values (auth.uid(), coalesce(p_on,false));
end $$;

create or replace function public.my_teacher_consent()
returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'agreed', exists(select 1 from public.teacher_consents c where c.user_id = auth.uid() and c.version = public.teacher_consent_version()),
    'social', coalesce((select c.social_ok from public.teacher_consents c where c.user_id = auth.uid() order by c.id desc limit 1), false))
$$;

create or replace function public.admin_list_teacher_consents()
returns setof jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return query select jsonb_build_object('teacher_id', t.id,
      'version', v.version, 'agreed_at', v.created_at, 'current', v.version is not distinct from public.teacher_consent_version(),
      'social', coalesce((select c.social_ok from public.teacher_consents c where c.user_id = t.user_id order by c.id desc limit 1), false))
    from public.teachers t
    left join lateral (select c.version, c.created_at from public.teacher_consents c where c.user_id = t.user_id and c.version is not null order by c.id desc limit 1) v on true;
end $$;

-- 檢舉
create table if not exists public.reports (
  id bigint generated always as identity primary key,
  direction text not null check (direction in ('p2t','t2p')),
  reporter_id uuid references auth.users(id) on delete set null,
  target_user_id uuid references auth.users(id) on delete set null,
  teacher_id bigint references public.teachers(id) on delete set null,          -- 家長檢舉老師：被檢舉的老師；老師檢舉家長：檢舉人的老師履歷
  request_id bigint references public.tutoring_requests(id) on delete set null, -- 老師檢舉家長的案件
  target_name text not null default '',
  reason text not null,
  detail text not null check (char_length(detail) between 5 and 1000),
  status text not null default 'pending' check (status in ('pending','done','invalid')),
  handled_at timestamptz,
  handled_by uuid,
  created_at timestamptz not null default now(),
  check ((direction='p2t' and reason in ('false_info','harass','impersonate','other')) or (direction='t2p' and reason in ('fake_contact','harass','mismatch','unpaid','other')))
);
create index if not exists reports_status on public.reports(status, created_at desc);
create index if not exists reports_reporter on public.reports(reporter_id, created_at desc);
alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;

create or replace function public.submit_report(p_direction text, p_target bigint, p_reason text, p_detail text)
returns void language plpgsql security definer set search_path to '' as $$
declare me uuid := auth.uid(); tu uuid; tn text; tid bigint; rid bigint; d text := btrim(coalesce(p_detail,''));
begin
  if me is null then raise exception 'ERR_AUTH'; end if;
  if char_length(d) not between 5 and 1000 then raise exception 'ERR_REPORT_DETAIL'; end if;
  if p_direction = 'p2t' and p_reason in ('false_info','harass','impersonate','other') then
    select t.user_id, t.name, t.id into tu, tn, tid from public.teachers t where t.id = p_target and t.status = 'approved';
    if tid is null then raise exception 'ERR_REPORT_TARGET'; end if;
  elsif p_direction = 't2p' and p_reason in ('fake_contact','harass','mismatch','unpaid','other') then
    -- 只有解鎖過這筆需求的老師可以檢舉家長
    select r.user_id, p.parent_name, r.id, t.id into tu, tn, rid, tid
      from public.tutoring_requests r
      join public.request_unlocks k on k.request_id = r.id and k.status = 'unlocked'
      join public.teachers t on t.id = k.teacher_id and t.user_id = me
      left join public.tutoring_request_private p on p.request_id = r.id
      where r.id = p_target limit 1;
    if rid is null then raise exception 'ERR_REPORT_TARGET'; end if;
  else raise exception 'ERR_REPORT_REASON'; end if;
  if tu = me then raise exception 'ERR_REPORT_SELF'; end if;
  perform pg_advisory_xact_lock(hashtext('report:'||me::text));
  if exists (select 1 from public.reports x where x.reporter_id = me and x.status = 'pending' and x.direction = p_direction
             and case when p_direction = 'p2t' then x.teacher_id = tid else x.request_id = rid end) then raise exception 'ERR_REPORT_DUP'; end if;
  if (select count(*) from public.reports x where x.reporter_id = me and x.created_at > now() - interval '1 day') >= 5 then raise exception 'ERR_REPORT_LIMIT'; end if;
  insert into public.reports(direction, reporter_id, target_user_id, teacher_id, request_id, target_name, reason, detail)
    values (p_direction, me, tu, tid, rid, coalesce(tn,''), p_reason, d);
end $$;

create or replace function public.admin_list_reports()
returns setof jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return query select to_jsonb(x) - 'reporter_id' - 'target_user_id' - 'handled_by' || jsonb_build_object(
      'reporter_email', u.email,
      'reporter_teacher', case when x.direction = 't2p' then t.name end,
      'teacher_status', case when x.direction = 'p2t' then t.status end,
      'case_no', r.case_no, 'request_status', r.status,
      -- 同一個人被幾位不同的人檢舉（不成立的不算）
      'reporters', (select count(distinct y.reporter_id) from public.reports y where y.status <> 'invalid' and y.direction = x.direction and y.target_user_id = x.target_user_id))
    from public.reports x
    left join auth.users u on u.id = x.reporter_id
    left join public.teachers t on t.id = x.teacher_id
    left join public.tutoring_requests r on r.id = x.request_id
    order by x.created_at desc limit 500;
end $$;

create or replace function public.admin_set_report_status(p_id bigint, p_status text)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  if p_status not in ('pending','done','invalid') then raise exception 'ERR_BAD_TRANSITION'; end if;
  update public.reports set status = p_status, handled_at = case when p_status = 'pending' then null else now() end,
    handled_by = case when p_status = 'pending' then null else auth.uid() end where id = p_id;
  if not found then raise exception 'ERR_NOT_FOUND'; end if;
end $$;

revoke all on function public.record_teacher_consent(text,text[],boolean), public.set_teacher_social(boolean), public.my_teacher_consent(), public.admin_list_teacher_consents(),
  public.submit_report(text,bigint,text,text), public.admin_list_reports(), public.admin_set_report_status(bigint,text) from public, anon;
grant execute on function public.record_teacher_consent(text,text[],boolean), public.set_teacher_social(boolean), public.my_teacher_consent(), public.admin_list_teacher_consents(),
  public.submit_report(text,bigint,text,text), public.admin_list_reports(), public.admin_set_report_status(bigint,text) to authenticated;
