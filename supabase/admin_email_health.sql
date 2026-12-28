-- 後台「信件」：有沒有信卡住或失敗（2026-12-28）。只有管理者能呼叫。套用順序：email_parent_morning_digest.sql 之後
create or replace function public.admin_email_health()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare s public.email_settings%rowtype; used integer; stuck integer; since timestamptz; waitq integer; failed integer; why text; nokey boolean := false;
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  select * into s from public.email_settings where id = 1;
  if s.mode = 'off' then return jsonb_build_object('stuck', 0, 'failed', 0, 'quota_wait', 0); end if;
  select count(*) into used from public.email_outbox where status in ('sent','sending') and coalesce(sent_at, claimed_at) >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  -- 超過預定時間 15 分鐘還沒寄：額度用完的另外算，不算卡住
  select count(*) filter (where not q), min(send_after) filter (where not q), count(*) filter (where q) into stuck, since, waitq from (
    select o.send_after, used >= s.daily_cap or (o.kind <> 'report' and used >= s.daily_cap - s.reserve_report)
      or (o.kind not in ('report','teacher_selected') and used >= s.daily_cap - s.reserve_report - s.reserve_teacher) as q
    from public.email_outbox o where o.status = 'pending' and o.send_after < now() - interval '15 minutes') x;
  -- 失敗：只算最近 3 天、而且現在還需要寄的
  select count(*), (array_agg(o.note order by o.id desc))[1] into failed, why from public.email_outbox o
   where o.status = 'failed' and o.claimed_at > now() - interval '3 days' and public.email_skip_reason(o) is null;
  begin
    select coalesce((select r.content ilike '%RESEND_API_KEY%' from net._http_response r where r.created > now() - interval '30 minutes' order by r.id desc limit 1), false) into nokey;
  exception when others then nokey := false; end;
  return jsonb_build_object('stuck', stuck, 'since', since, 'no_key', nokey, 'failed', failed, 'why', why, 'quota_wait', waitq);
end $function$;
revoke all on function public.admin_email_health() from public, anon;
grant execute on function public.admin_email_health() to authenticated;
