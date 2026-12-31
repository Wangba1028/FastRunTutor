-- 老師邀請卡（後台「邀請卡」）：管理者貼上老師的公開貼文，先做好介紹，老師同意加入才公開
-- teacher_invites：做好的介紹，7 天沒加入就刪除，只有下面的函式能存取
-- teacher_invite_log：有沒有傳過。不存姓名，只存用密鑰算出來的代碼＋日期＋結果
create table if not exists public.teacher_invites(
  id bigint generated always as identity primary key,
  code text not null unique check (code ~ '^[A-HJKMNP-Z2-9]{6}$'),
  fp text not null,
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 24000),
  group_name text not null default '' check (char_length(group_name) <= 60),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  expires_at timestamptz not null default now() + interval '7 days',
  created_by uuid
);
create unique index if not exists teacher_invites_fp on public.teacher_invites(fp);
create table if not exists public.teacher_invite_log(
  fp text primary key,
  sent_at timestamptz not null default now(),
  times integer not null default 1,
  result text not null default 'sent' check (result in ('sent','expired','declined','deleted','joined')),
  result_at timestamptz
);
create table if not exists public.teacher_invite_key(id integer primary key default 1 check (id = 1), k bytea not null);
insert into public.teacher_invite_key(id, k) values (1, extensions.gen_random_bytes(32)) on conflict (id) do nothing;
alter table public.teacher_invites enable row level security;
alter table public.teacher_invite_log enable row level security;
alter table public.teacher_invite_key enable row level security;
revoke all on public.teacher_invites, public.teacher_invite_log, public.teacher_invite_key from public, anon, authenticated;

-- 學校名稱整理：去空白、臺＝台、去掉「國立」，常見簡稱換成全名，只留到「大學」
create or replace function public.invite_uni(p text) returns text language plpgsql immutable set search_path to '' as $$
declare s text := replace(regexp_replace(coalesce(p,''), '\s', '', 'g'), '臺', '台'); m text; a text[];
begin
  s := regexp_replace(s, '^(國立|私立|市立|台北市立)', '');
  m := substring(s from '^(.*?大學)');
  if m is not null then return m; end if;
  foreach a slice 1 in array array[['台師大','台灣師範大學'],['師大','台灣師範大學'],['台科大','台灣科技大學'],['台科','台灣科技大學'],['北科大','台北科技大學'],['北科','台北科技大學'],
    ['國北教','台北教育大學'],['北教大','台北教育大學'],['台大','台灣大學'],['政大','政治大學'],['北大','台北大學'],['陽明交大','陽明交通大學'],['交大','陽明交通大學'],['清大','清華大學'],
    ['成大','成功大學'],['東吳','東吳大學'],['淡江','淡江大學'],['輔大','輔仁大學'],['北醫','台北醫學大學']] loop
    if left(s, char_length(a[1])) = a[1] then return a[2]; end if;
  end loop;
  return s;
end $$;
create or replace function public.invite_fp(p_name text, p_uni text) returns text language sql stable security definer set search_path to '' as $$
  select encode(extensions.hmac(convert_to(regexp_replace(coalesce(p_name,''), '\s', '', 'g') || '|' || public.invite_uni(p_uni), 'UTF8'), k, 'sha256'), 'hex')
  from public.teacher_invite_key where id = 1;
$$;

-- 過期的刪掉；傳過的在紀錄上寫「沒有加入」
create or replace function public.invite_purge() returns void language plpgsql security definer set search_path to '' as $$
begin
  update public.teacher_invite_log l set result = 'expired', result_at = now()
    from public.teacher_invites i where i.fp = l.fp and i.expires_at <= now() and i.sent_at is not null and l.result = 'sent';
  delete from public.teacher_invites where expires_at <= now();
end $$;

create or replace function public.invite_row(i public.teacher_invites) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('id', i.id, 'code', i.code, 'data', i.data, 'group_name', i.group_name, 'created_at', i.created_at, 'sent_at', i.sent_at, 'expires_at', i.expires_at);
$$;

-- 這位是不是已經加入／傳過／說過不需要
create or replace function public.admin_invite_check(p_name text, p_uni text) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare f text; i public.teacher_invites; l public.teacher_invite_log; t record;
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  if btrim(coalesce(p_name,'')) = '' or btrim(coalesce(p_uni,'')) = '' then return jsonb_build_object('kind','none'); end if;
  select id, status, created_at into t from public.teachers
    where regexp_replace(name, '\s', '', 'g') = regexp_replace(p_name, '\s', '', 'g') and public.invite_uni(university) = public.invite_uni(p_uni) order by id limit 1;
  if found then return jsonb_build_object('kind','teacher','teacher_id',t.id,'status',t.status,'at',t.created_at); end if;
  f := public.invite_fp(p_name, p_uni);
  select * into i from public.teacher_invites where fp = f and expires_at > now();
  if found then return jsonb_build_object('kind', case when i.sent_at is null then 'draft' else 'active' end, 'at', coalesce(i.sent_at, i.created_at), 'invite', public.invite_row(i)); end if;
  select * into l from public.teacher_invite_log where fp = f;
  if found then return jsonb_build_object('kind', case when l.result = 'sent' then 'expired' else l.result end, 'at', l.sent_at, 'result_at', l.result_at, 'times', l.times); end if;
  return jsonb_build_object('kind','none');
end $$;

create or replace function public.admin_invite_save(p_id bigint, p_data jsonb, p_group text default '') returns jsonb language plpgsql security definer set search_path to '' as $$
declare f text; c text; i public.teacher_invites; ab constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; b bytea; n integer; k record;
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  perform public.invite_purge();
  if btrim(coalesce(p_data->>'name','')) = '' or btrim(coalesce(p_data->>'university','')) = '' or char_length(coalesce(p_data->>'intro','')) not between 20 and 2000
     or coalesce(p_data->>'grade','') not in ('現役學生','社會人士') or char_length(coalesce(p_data->>'scores','')) > 2000 or char_length(coalesce(p_data->>'gsat','')) > 40
     or coalesce(p_data->>'cap_score','') not in ('','5A 以上','4A 以上','不提供')
     or jsonb_typeof(p_data->'subjects') is distinct from 'array' or jsonb_array_length(p_data->'subjects') = 0
     or jsonb_typeof(p_data->'districts') is distinct from 'array' or jsonb_array_length(p_data->'districts') = 0
     or jsonb_typeof(p_data->'slots') is distinct from 'array' or jsonb_array_length(p_data->'slots') = 0
     or jsonb_typeof(p_data->'rates') is distinct from 'object' or p_data->'rates' = '{}'::jsonb then raise exception 'ERR_INVITE_DATA'; end if;
  for k in select x.key, x.value from jsonb_each_text(p_data->'rates') x loop
    if k.key not in ('國小','國中','高中') or k.value !~ '^[1-9][0-9]{2,3}$' then raise exception 'ERR_INVITE_DATA'; end if;
  end loop;
  f := public.invite_fp(p_data->>'name', p_data->>'university');
  if exists (select 1 from public.teacher_invite_log where fp = f and result = 'declined') then raise exception 'ERR_INVITE_DECLINED'; end if;
  if exists (select 1 from public.teacher_invites where fp = f and id is distinct from p_id) then raise exception 'ERR_INVITE_DUP'; end if;
  if p_id is not null then
    update public.teacher_invites set data = p_data, fp = f, group_name = left(btrim(coalesce(p_group,'')), 60) where id = p_id returning * into i;
    if not found then raise exception 'ERR_INVITE_GONE'; end if;
    return public.invite_row(i);
  end if;
  loop
    c := ''; b := extensions.gen_random_bytes(24);   -- 31 個字，超過 247 的位元組丟掉，每個字機率才會一樣
    for n in 0..23 loop
      if char_length(c) < 6 and get_byte(b, n) < 248 then c := c || substr(ab, get_byte(b, n) % 31 + 1, 1); end if;
    end loop;
    exit when char_length(c) = 6 and not exists (select 1 from public.teacher_invites where code = c);
  end loop;
  insert into public.teacher_invites(code, fp, data, group_name, created_by) values (c, f, p_data, left(btrim(coalesce(p_group,'')), 60), auth.uid()) returning * into i;
  return public.invite_row(i);
end $$;

-- 按「複製文字」＝傳出去了：第一次按才開始算 7 天，並留下傳過的紀錄
create or replace function public.admin_invite_sent(p_id bigint) returns jsonb language plpgsql security definer set search_path to '' as $$
declare i public.teacher_invites;
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  select * into i from public.teacher_invites where id = p_id and expires_at > now() for update;
  if not found then raise exception 'ERR_INVITE_GONE'; end if;
  if i.sent_at is null then
    update public.teacher_invites set sent_at = now(), expires_at = now() + interval '7 days' where id = p_id returning * into i;
    insert into public.teacher_invite_log(fp) values (i.fp)
      on conflict (fp) do update set sent_at = now(), times = public.teacher_invite_log.times + 1, result = 'sent', result_at = null;
  end if;
  return public.invite_row(i);
end $$;

-- 刪除：p_declined＝老師說不需要（以後會提醒不要再傳）
create or replace function public.admin_invite_delete(p_id bigint, p_declined boolean) returns void language plpgsql security definer set search_path to '' as $$
declare i public.teacher_invites;
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  delete from public.teacher_invites where id = p_id returning * into i;
  if not found then raise exception 'ERR_INVITE_GONE'; end if;
  if p_declined then
    insert into public.teacher_invite_log(fp, sent_at, result, result_at) values (i.fp, coalesce(i.sent_at, now()), 'declined', now())
      on conflict (fp) do update set result = 'declined', result_at = now();
  else
    update public.teacher_invite_log set result = 'deleted', result_at = now() where fp = i.fp and result = 'sent';
  end if;
end $$;

create or replace function public.admin_invite_list() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return jsonb_build_object(
    'list', coalesce((select jsonb_agg(public.invite_row(i) order by i.created_at desc) from public.teacher_invites i where i.expires_at > now()), '[]'::jsonb),
    'sent', (select count(*) from public.teacher_invite_log), 'joined', (select count(*) from public.teacher_invite_log where result = 'joined'),
    'founder', exists (select 1 from public.founder_program where start_at <= now() and (end_at is null or end_at > now())));
end $$;

revoke all on function public.invite_uni(text), public.invite_fp(text,text), public.invite_purge(), public.invite_row(public.teacher_invites) from public, anon, authenticated;
revoke all on function public.admin_invite_check(text,text), public.admin_invite_save(bigint,jsonb,text), public.admin_invite_sent(bigint), public.admin_invite_delete(bigint,boolean), public.admin_invite_list() from public, anon;
grant execute on function public.admin_invite_check(text,text), public.admin_invite_save(bigint,jsonb,text), public.admin_invite_sent(bigint), public.admin_invite_delete(bigint,boolean), public.admin_invite_list() to authenticated;
select cron.schedule('teacher-invite-purge', '7 * * * *', 'select public.invite_purge()');
