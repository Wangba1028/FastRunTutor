-- 老師時薪分國小／國中／高中（2026-12-30）
-- rates：{"國小":550,"國中":650,"高中":750}，只放有教的階段；rate 保留＝最低價，由觸發器自動算（排序、舊版網頁沿用）
alter table public.teachers add column if not exists rates jsonb not null default '{}'::jsonb;

create or replace function public.sync_teacher_rates() returns trigger
language plpgsql set search_path to '' as $f$
declare l text; v text; o jsonb := '{}'::jsonb; src jsonb := coalesce(new.rates, '{}'::jsonb);
begin
  if jsonb_typeof(src) <> 'object' then raise exception 'ERR_RATES'; end if;
  -- 舊版網頁只會送 rate：每個階段都用同一個價錢
  if tg_op = 'UPDATE' and new.rate is distinct from old.rate and new.rates is not distinct from old.rates then src := '{}'::jsonb; end if;
  foreach l in array new.levels loop
    v := coalesce(src ->> l, new.rate::text);
    if v is null or v !~ '^[1-9][0-9]{2,3}$' then raise exception 'ERR_RATES'; end if;
    o := o || jsonb_build_object(l, v::integer);
  end loop;
  new.rates := o;
  select min(x.value::integer) into new.rate from jsonb_each_text(o) x;
  return new;
end $f$;
revoke all on function public.sync_teacher_rates() from public, anon, authenticated;

drop trigger if exists teachers_rates on public.teachers;
create trigger teachers_rates before insert or update of rate, rates, levels on public.teachers
  for each row execute function public.sync_teacher_rates();

-- 已登記的老師：原本的時薪填進每個有教的階段
update public.teachers set rates = (select jsonb_object_agg(l, rate) from unnest(levels) l) where rates = '{}'::jsonb;

-- 家長看得到的兩個檢視表最後面加上 rates（其餘內容不變）
do $m$
declare d text; n text;
begin
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='teachers_public' and column_name='rates') then
    d := pg_get_viewdef('public.teachers_public'::regclass);
    n := regexp_replace(d, '(t\.photos)(\s+FROM \(teachers t)', E'\\1,\n    t.rates\\2');
    if n = d then raise exception 'teachers_public 對不上'; end if;
    execute 'create or replace view public.teachers_public with (security_invoker=false) as ' || n;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='request_applicants' and column_name='rates') then
    d := pg_get_viewdef('public.request_applicants'::regclass);
    n := regexp_replace(d, '(is_founder\(t\.id\) AS is_founder)(\s+FROM \()', E'\\1,\n    t.rates\\2');
    if n = d then raise exception 'request_applicants 對不上'; end if;
    execute 'create or replace view public.request_applicants as ' || n;
  end if;
  -- 通知家長的信：老師時薪用那筆需求的階段
  d := pg_get_functiondef('public.email_claim(integer)'::regprocedure);
  if position('t.rates' in d) = 0 then
    n := replace(d, '''rate'', t.rate)', '''rate'', coalesce((t.rates ->> r.level)::integer, t.rate))');
    if n = d then raise exception 'email_claim 對不上'; end if;
    execute n;
  end if;
end $m$;
