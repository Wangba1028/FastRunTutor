-- 管理員後台第二階段：需求管理、評價管理、每週接單上限設定
-- 只新增：資料表 admin_content_actions、app_settings；函式 admin_list_requests / admin_set_request_status /
--        admin_list_reviews / admin_set_review_status / admin_set_weekly_limit；兩個保護觸發器。
-- 修改：apply_weekly_limit() 改成讀 app_settings（預設 10，行為與現在相同）。
-- 不修改任何現有資料表欄位、不刪除任何資料。所有管理函式都在資料庫內用 is_admin() 檢查權限。

-- 0) 執行前檢查（唯讀）：確認 teacher_reviews.status 與 tutoring_requests.status 允許 'hidden'
-- select conrelid::regclass, conname, pg_get_constraintdef(oid) from pg_constraint
--  where conrelid in ('public.tutoring_requests'::regclass, 'public.teacher_reviews'::regclass) and contype = 'c';

-- 1) 需求／評價／設定的管理操作紀錄（只有管理員能讀，只能透過函式寫入）
create table if not exists public.admin_content_actions (
  id bigint generated always as identity primary key,
  admin_id uuid not null default auth.uid(),
  target_type text not null check (target_type in ('request','review','setting')),
  target_id bigint not null,
  action text not null check (action in ('hide','restore','set_weekly_limit')),
  from_value text,
  to_value text not null,
  reason text not null default '' check (char_length(reason) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists admin_content_actions_target_idx on public.admin_content_actions (target_type, target_id, created_at desc);
alter table public.admin_content_actions enable row level security;
drop policy if exists admin_content_actions_admin_read on public.admin_content_actions;
create policy admin_content_actions_admin_read on public.admin_content_actions for select to authenticated using (public.is_admin());
revoke all on public.admin_content_actions from anon;
revoke insert, update, delete on public.admin_content_actions from authenticated;
grant select on public.admin_content_actions to authenticated;

-- 2) 營運設定（目前只有每週接單上限）
create table if not exists public.app_settings (
  key text primary key,
  int_value int not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
insert into public.app_settings (key, int_value) values ('weekly_apply_limit', 10) on conflict (key) do nothing;

-- 原本固定回傳 10；改成讀設定（讀不到時仍是 10）。apply_to_request、my_apply_quota 都呼叫它，不用改。
create or replace function public.apply_weekly_limit() returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select int_value from public.app_settings where key = 'weekly_apply_limit'), 10)
$$;

create or replace function public.admin_set_weekly_limit(p_limit int) returns int
language plpgsql security definer set search_path = '' as $function$
declare cur int := public.apply_weekly_limit();
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'ERR_BAD_LIMIT'; end if;
  insert into public.app_settings (key, int_value, updated_at, updated_by) values ('weekly_apply_limit', p_limit, now(), auth.uid())
    on conflict (key) do update set int_value = excluded.int_value, updated_at = now(), updated_by = auth.uid();
  insert into public.admin_content_actions (target_type, target_id, action, from_value, to_value)
    values ('setting', 0, 'set_weekly_limit', cur::text, p_limit::text);
  return p_limit;
end $function$;
revoke execute on function public.admin_set_weekly_limit(int) from public, anon;
grant execute on function public.admin_set_weekly_limit(int) to authenticated;

-- 3) 需求管理：清單（含發布者 Email 與媒合統計；不含家長電話、LINE 等私人聯絡資料）
create or replace function public.admin_list_requests() returns setof jsonb
language plpgsql stable security definer set search_path = '' as $function$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return query
  select to_jsonb(r) || jsonb_build_object(
      'poster_email', u.email,
      'apply_count', (select count(*) from public.tutoring_applications a where a.request_id = r.id and a.status = 'active'),
      'selected_teacher', (select t.name from public.tutoring_selections s join public.teachers t on t.id = s.teacher_id
                            where s.request_id = r.id and s.status = 'active' limit 1),
      'unlock_count', (select count(*) from public.request_unlocks k where k.request_id = r.id and k.status = 'unlocked'),
      'last_action_at', (select max(x.created_at) from public.admin_content_actions x where x.target_type = 'request' and x.target_id = r.id))
  from public.tutoring_requests r
  left join auth.users u on u.id = r.user_id
  order by r.created_at desc;
end $function$;
revoke execute on function public.admin_list_requests() from public, anon;
grant execute on function public.admin_list_requests() to authenticated;

-- 下架（open/closed → hidden，原因必填，只記在後台）；恢復（hidden → 下架前的狀態）
-- 下架不取消接單、不收回已解鎖的聯絡資料；老師端會顯示「需求已被下架」，家長端會顯示「已被管理者下架」。
create or replace function public.admin_set_request_status(p_request_id bigint, p_status text, p_reason text default '')
returns text language plpgsql security definer set search_path = '' as $function$
declare cur text; act text; target text := p_status; why text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  select status into cur from public.tutoring_requests where id = p_request_id for update;
  if not found then raise exception 'ERR_NOT_FOUND'; end if;
  if char_length(why) > 200 then raise exception 'ERR_REASON_LONG'; end if;
  if p_status = 'hidden' and cur in ('open','closed') then
    act := 'hide';
    if why = '' then raise exception 'ERR_REASON_REQUIRED'; end if;
  elsif p_status = 'restore' and cur = 'hidden' then
    act := 'restore';
    select coalesce((select x.from_value from public.admin_content_actions x
      where x.target_type = 'request' and x.target_id = p_request_id and x.action = 'hide'
      order by x.created_at desc limit 1), 'closed') into target;
    if target not in ('open','closed') then target := 'closed'; end if;
  else
    raise exception 'ERR_BAD_TRANSITION';
  end if;
  update public.tutoring_requests set status = target where id = p_request_id;
  if (select status from public.tutoring_requests where id = p_request_id) is distinct from target then
    raise exception 'ERR_STATUS_BLOCKED';
  end if;
  insert into public.admin_content_actions (target_type, target_id, action, from_value, to_value, reason)
    values ('request', p_request_id, act, cur, target, why);
  return target;
end $function$;
revoke execute on function public.admin_set_request_status(bigint, text, text) from public, anon;
grant execute on function public.admin_set_request_status(bigint, text, text) to authenticated;

-- 家長不能自己下架或把被下架的需求改回來（只有管理員能動 hidden）
create or replace function public.protect_request_hidden() returns trigger
language plpgsql security definer set search_path = '' as $function$
begin
  if new.status is distinct from old.status and (old.status = 'hidden' or new.status = 'hidden') and not public.is_admin() then
    raise exception 'ERR_HIDDEN_BY_ADMIN';
  end if;
  return new;
end $function$;
drop trigger if exists protect_request_hidden on public.tutoring_requests;
create trigger protect_request_hidden before update of status on public.tutoring_requests
  for each row execute function public.protect_request_hidden();

-- 4) 評價管理：清單（含老師姓名、評價者 Email）
create or replace function public.admin_list_reviews() returns setof jsonb
language plpgsql stable security definer set search_path = '' as $function$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return query
  select to_jsonb(v) || jsonb_build_object(
      'teacher_name', t.name,
      'teacher_status', t.status,
      'reviewer_email', u.email,
      'last_action_at', (select max(x.created_at) from public.admin_content_actions x where x.target_type = 'review' and x.target_id = v.id))
  from public.teacher_reviews v
  left join public.teachers t on t.id = v.teacher_id
  left join auth.users u on u.id = v.reviewer_id
  order by v.id desc;
end $function$;
revoke execute on function public.admin_list_reviews() from public, anon;
grant execute on function public.admin_list_reviews() to authenticated;

-- 隱藏（visible → hidden，原因必填）；恢復顯示（hidden → visible）。隱藏後不會出現在老師頁面，也不算進平均分數。
create or replace function public.admin_set_review_status(p_review_id bigint, p_status text, p_reason text default '')
returns text language plpgsql security definer set search_path = '' as $function$
declare cur text; act text; why text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  select status into cur from public.teacher_reviews where id = p_review_id for update;
  if not found then raise exception 'ERR_NOT_FOUND'; end if;
  if char_length(why) > 200 then raise exception 'ERR_REASON_LONG'; end if;
  act := case when p_status = 'hidden' and cur = 'visible' then 'hide'
              when p_status = 'visible' and cur = 'hidden' then 'restore' else null end;
  if act is null then raise exception 'ERR_BAD_TRANSITION'; end if;
  if act = 'hide' and why = '' then raise exception 'ERR_REASON_REQUIRED'; end if;
  update public.teacher_reviews set status = p_status where id = p_review_id;
  if (select status from public.teacher_reviews where id = p_review_id) is distinct from p_status then
    raise exception 'ERR_STATUS_BLOCKED';
  end if;
  insert into public.admin_content_actions (target_type, target_id, action, from_value, to_value, reason)
    values ('review', p_review_id, act, cur, p_status, why);
  return p_status;
end $function$;
revoke execute on function public.admin_set_review_status(bigint, text, text) from public, anon;
grant execute on function public.admin_set_review_status(bigint, text, text) to authenticated;

-- 評價者不能自己改評價的顯示狀態
create or replace function public.protect_review_status() returns trigger
language plpgsql security definer set search_path = '' as $function$
begin
  if new.status is distinct from old.status and not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return new;
end $function$;
drop trigger if exists protect_review_status on public.teacher_reviews;
create trigger protect_review_status before update of status on public.teacher_reviews
  for each row execute function public.protect_review_status();
