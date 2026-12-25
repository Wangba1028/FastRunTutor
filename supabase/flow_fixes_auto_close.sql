-- 流程修正：1 家長可撤回確認；2 選擇取消時一併取消確認；3 重新邀請時案件回到進行中；4 14 天沒有動靜自動關閉
begin;
-- 1
grant execute on function public.parent_withdraw_match(bigint) to authenticated;

-- 2 選擇被取消（改邀、改選、關閉、停權…）→ 還沒完成的家長確認一併取消，舊老師不能再按「媒合成功」
create or replace function public.clear_confirm_on_cancel() returns trigger language plpgsql security definer set search_path to '' as $f$
begin
  if old.status = 'active' and new.status = 'cancelled' then
    update public.request_matches set parent_confirmed_at = null, updated_at = now()
     where request_id = new.request_id and teacher_id = new.teacher_id and matched_at is null and parent_confirmed_at is not null;
  end if;
  return new;
end $f$;
revoke all on function public.clear_confirm_on_cancel() from public, anon, authenticated;
drop trigger if exists sel_clear_confirm on public.tutoring_selections;
create trigger sel_clear_confirm after update of status on public.tutoring_selections for each row execute function public.clear_confirm_on_cancel();

-- 3 重新邀請曾經結束的老師：清掉「已結束」「不同意」，案件回到老師的進行中
do $d$ declare s text := pg_get_functiondef('public.invite_teacher(bigint,bigint)'::regprocedure);
  k text := 'insert into public.tutoring_selections (request_id, teacher_id) values (p_request_id, p_teacher_id) returning id into sel;';
begin
  if position('teacher_closed_at = null' in s) = 0 then
    if position(k in s) = 0 then raise exception 'invite_teacher not patched'; end if;
    s := replace(s, k, 'update public.request_unlocks set teacher_closed_at = null where request_id = p_request_id and teacher_id = p_teacher_id and teacher_closed_at is not null;
  update public.request_matches set teacher_rejected_at = null, updated_at = now() where request_id = p_request_id and teacher_id = p_teacher_id and matched_at is null;
  ' || k);
    execute s;
  end if;
end $d$;

-- 4 自動關閉
alter table public.tutoring_requests add column if not exists extended_at timestamptz;
alter table public.tutoring_requests add column if not exists auto_closed_at timestamptz;
update public.tutoring_requests set extended_at = now() where status = 'open' and extended_at is null;   -- 上線當天重新起算，舊需求不會馬上被關
create or replace function public.auto_close_days() returns integer language sql immutable set search_path to '' as $f$ select 14 $f$;
create or replace function public.request_last_activity(rid bigint) returns timestamptz language sql stable security definer set search_path to '' as $f$
  select greatest(r.created_at, r.extended_at,
    (select max(greatest(a.created_at, a.withdrawn_at)) from public.tutoring_applications a where a.request_id = rid),
    (select max(greatest(s.created_at, s.cancelled_at)) from public.tutoring_selections s where s.request_id = rid),
    (select max(greatest(u.unlocked_at, u.teacher_closed_at)) from public.request_unlocks u where u.request_id = rid),
    (select max(m.updated_at) from public.request_matches m where m.request_id = rid))
  from public.tutoring_requests r where r.id = rid $f$;
create or replace function public.my_request_expiry() returns table(request_id bigint, expires_at timestamptz) language sql stable security definer set search_path to '' as $f$
  select r.id, public.request_last_activity(r.id) + make_interval(days => public.auto_close_days())
  from public.tutoring_requests r where r.user_id = auth.uid() and r.status = 'open' $f$;
create or replace function public.extend_request(p_request_id bigint) returns void language plpgsql security definer set search_path to '' as $f$
begin
  if auth.uid() is null then raise exception 'ERR_AUTH'; end if;
  update public.tutoring_requests set extended_at = now() where id = p_request_id and user_id = auth.uid() and status = 'open';
  if not found then raise exception 'ERR_NOT_FOUND'; end if;
end $f$;
create or replace function public.require_close_feedback() returns trigger language plpgsql security definer set search_path to '' as $f$
begin
  if new.status = 'closed' and old.status is distinct from 'closed' and not public.is_admin()
     and not (auth.uid() is null and new.auto_closed_at is not null and old.auto_closed_at is null)   -- 系統自動關閉不需要回饋
     and not exists (select 1 from public.request_close_feedback f where f.request_id = new.id) then raise exception 'ERR_FEEDBACK'; end if;
  return new;
end $f$;
create or replace function public.auto_close_stale_requests() returns integer language plpgsql security definer set search_path to '' as $f$
declare n integer;
begin
  update public.tutoring_requests r set status = 'closed', auto_closed_at = now()
   where r.status = 'open' and public.request_last_activity(r.id) < now() - make_interval(days => public.auto_close_days());
  get diagnostics n = row_count; return n;
end $f$;
revoke all on function public.request_last_activity(bigint), public.auto_close_stale_requests(), public.my_request_expiry(), public.extend_request(bigint) from public, anon, authenticated;
grant execute on function public.my_request_expiry(), public.extend_request(bigint) to authenticated;
commit;
-- 每天台灣時間 02:10 執行
create extension if not exists pg_cron;
select cron.schedule('auto-close-requests', '10 18 * * *', 'select public.auto_close_stale_requests()');
