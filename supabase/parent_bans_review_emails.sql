-- 停權家長＋老師審核通知信（2026-12-26）。套用順序：report_email.sql 之後
-- 停權家長：不能發布需求、不能邀請或選擇老師，開放中的需求一起下架；恢復帳號不會自動恢復需求
create table if not exists public.parent_bans (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 200),
  created_at timestamptz not null default now(), created_by uuid default auth.uid(),
  lifted_at timestamptz, lifted_by uuid);
create unique index if not exists parent_bans_active on public.parent_bans(user_id) where lifted_at is null;
alter table public.parent_bans enable row level security;
revoke all on public.parent_bans from anon, authenticated;
alter table public.email_outbox drop constraint if exists email_outbox_kind_check, drop constraint if exists email_outbox_target_check;
alter table public.email_outbox add constraint email_outbox_kind_check check (kind in ('report','teacher_selected','parent_interest','parent_reselect','teacher_pending','teacher_result')),
  add constraint email_outbox_target_check check (case when kind = 'report' then report_id is not null when kind in ('teacher_pending','teacher_result') then teacher_id is not null else request_id is not null end);

alter table public.email_settings add column if not exists notify_pending boolean not null default false;

-- 以下是套用後的完整函式（由資料庫匯出）
CREATE OR REPLACE FUNCTION public.admin_ban_parent(p_request_id bigint, p_ban boolean, p_reason text DEFAULT ''::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid; why text := btrim(coalesce(p_reason, '')); q bigint; n integer := 0;
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  select user_id into uid from public.tutoring_requests where id = p_request_id;
  if uid is null then raise exception 'ERR_NOT_FOUND'; end if;
  if p_ban is not true then
    update public.parent_bans set lifted_at = now(), lifted_by = auth.uid() where user_id = uid and lifted_at is null;
    if not found then raise exception 'ERR_BAD_TRANSITION'; end if;
    return 0;
  end if;
  if exists (select 1 from public.admins where user_id = uid) then raise exception 'ERR_BAN_ADMIN'; end if;
  if why = '' then raise exception 'ERR_REASON_REQUIRED'; end if;
  if char_length(why) > 200 then raise exception 'ERR_REASON_LONG'; end if;
  if public.parent_is_banned(uid) then raise exception 'ERR_BAD_TRANSITION'; end if;
  insert into public.parent_bans(user_id, reason) values (uid, why);
  for q in select id from public.tutoring_requests where user_id = uid and status = 'open' loop
    perform public.admin_set_request_status(q, 'hidden', left('停權家長：' || why, 200)); n := n + 1;
  end loop;
  return n;
end $function$
;
CREATE OR REPLACE FUNCTION public.admin_email_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return (select jsonb_build_object('mode', s.mode, 'test_to', s.test_to, 'cap', s.daily_cap, 'notify_pending', s.notify_pending,
    'today', (select count(*) from public.email_outbox where status = 'sent' and sent_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'),
    'month', (select count(*) from public.email_outbox where status = 'sent' and sent_at >= now() - interval '30 days'),
    'pending', (select count(*) from public.email_outbox where status in ('pending','sending')),
    'failed', (select count(*) from public.email_outbox where status = 'failed'),
    'kinds', (select jsonb_object_agg(k.kind, jsonb_build_object('sent', k.n, 'acted', k.acted)) from (
       select o.kind, count(*) n, count(*) filter (where case when o.kind = 'report' then exists (select 1 from public.reports z where z.id = o.report_id and z.status <> 'pending') when o.kind = 'teacher_pending' then exists (select 1 from public.teachers z where z.id = o.teacher_id and z.status <> 'pending') when o.kind = 'teacher_result' then exists (select 1 from public.tutoring_applications z where z.teacher_id = o.teacher_id and z.created_at > o.sent_at) when o.kind = 'teacher_selected'
         then exists (select 1 from public.request_unlocks u where u.request_id = o.request_id and u.teacher_id = o.teacher_id and u.unlocked_at > o.sent_at)
         else exists (select 1 from public.tutoring_selections x where x.request_id = o.request_id and x.created_at > o.sent_at) end) acted
       from public.email_outbox o where o.status = 'sent' and o.sent_at >= now() - interval '30 days' group by o.kind) k))
    from public.email_settings s where s.id = 1);
end $function$
;
CREATE OR REPLACE FUNCTION public.admin_list_emails(p_limit integer DEFAULT 100)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return query select to_jsonb(o) || jsonb_build_object('case_no', r.case_no, 'level', r.level, 'req_subject', r.subject, 'district', r.district, 'teacher_name', t.name, 'report_dir', w.direction, 'report_reason', w.reason, 'report_target', w.target_name,
    'acted', o.status = 'sent' and case when o.kind = 'report' then w.status <> 'pending' when o.kind = 'teacher_pending' then t.status <> 'pending' when o.kind = 'teacher_result' then exists (select 1 from public.tutoring_applications z where z.teacher_id = o.teacher_id and z.created_at > o.sent_at) when o.kind = 'teacher_selected'
      then exists (select 1 from public.request_unlocks u where u.request_id = o.request_id and u.teacher_id = o.teacher_id and u.unlocked_at > o.sent_at)
      else exists (select 1 from public.tutoring_selections x where x.request_id = o.request_id and x.created_at > o.sent_at) end)
  from public.email_outbox o left join public.reports w on w.id = o.report_id left join public.tutoring_requests r on r.id = coalesce(o.request_id, w.request_id) left join public.teachers t on t.id = o.teacher_id
  order by o.id desc limit least(greatest(p_limit, 1), 300);
end $function$
;
CREATE OR REPLACE FUNCTION public.admin_list_reports()
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return query select to_jsonb(x) - 'reporter_id' - 'target_user_id' - 'handled_by' || jsonb_build_object(
      'reporter_email', u.email,
      'reporter_teacher', case when x.direction = 't2p' then t.name end,
      'teacher_status', case when x.direction = 'p2t' then t.status end,
      'case_no', r.case_no, 'parent_banned', (select b.reason from public.parent_bans b where x.direction = 't2p' and b.user_id = x.target_user_id and b.lifted_at is null), 'request_status', r.status,
      'reporters', (select count(distinct y.reporter_id) from public.reports y where y.status <> 'invalid' and y.direction = x.direction and y.target_user_id = x.target_user_id))
    from public.reports x
    left join auth.users u on u.id = x.reporter_id
    left join public.teachers t on t.id = x.teacher_id
    left join public.tutoring_requests r on r.id = x.request_id
    order by x.created_at desc limit 500;
end $function$
;
CREATE OR REPLACE FUNCTION public.admin_list_requests()
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return query
  select to_jsonb(r) || jsonb_build_object(
      'poster_email', u.email, 'parent_banned', (select b.reason from public.parent_bans b where b.user_id = r.user_id and b.lifted_at is null),
      'apply_count', (select count(*) from public.tutoring_applications a where a.request_id = r.id and a.status = 'active'),
      'selected_teacher', (select t.name from public.tutoring_selections s join public.teachers t on t.id = s.teacher_id
                            where s.request_id = r.id and s.status = 'active' limit 1),
      'unlock_count', (select count(*) from public.request_unlocks k where k.request_id = r.id and k.status = 'unlocked'),
      'last_action_at', (select max(x.created_at) from public.admin_content_actions x where x.target_type = 'request' and x.target_id = r.id))
  from public.tutoring_requests r
  left join auth.users u on u.id = r.user_id
  order by r.created_at desc;
end $function$
;
CREATE OR REPLACE FUNCTION public.block_banned_parent()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid;
begin
  if tg_table_name = 'tutoring_requests' then uid := new.user_id;
  else select r.user_id into uid from public.tutoring_requests r where r.id = new.request_id; end if;
  if public.parent_is_banned(uid) then raise exception 'ERR_PARENT_BANNED'; end if;
  return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.email_claim(p_n integer DEFAULT 10)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.email_settings%rowtype; o public.email_outbox%rowtype; used integer; why text; dest text; n integer := 0;
begin
  select * into s from public.email_settings where id = 1;
  if s.mode = 'off' then return; end if;
  update public.email_outbox set status = case when attempts >= 3 then 'failed' else 'pending' end, note = '寄送逾時' where status = 'sending' and claimed_at < now() - interval '10 minutes';
  select count(*) into used from public.email_outbox where status in ('sent','sending') and coalesce(sent_at, claimed_at) >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  for o in select * from public.email_outbox where status = 'pending' and send_after <= now() order by (kind = 'report') desc, (kind = 'teacher_selected') desc, send_after for update skip locked limit 100 loop
    exit when n >= p_n;
    why := public.email_skip_reason(o);
    if why is not null then update public.email_outbox set status = 'skipped', note = why where id = o.id; continue; end if;
    if used >= s.daily_cap or (o.kind <> 'report' and used >= s.daily_cap - s.reserve_report) or (o.kind not in ('report','teacher_selected') and used >= s.daily_cap - s.reserve_report - s.reserve_teacher) then continue; end if;
    if o.kind in ('report','teacher_pending') then
      dest := s.admin_to;
    elsif o.kind in ('teacher_selected','teacher_result') then
      select coalesce(nullif(btrim(p.email), ''), u.email) into dest from public.teachers t left join public.teacher_private p on p.teacher_id = t.id left join auth.users u on u.id = t.user_id where t.id = o.teacher_id;
    else
      select coalesce(nullif(btrim(p.email), ''), u.email) into dest from public.tutoring_requests r left join public.tutoring_request_private p on p.request_id = r.id left join auth.users u on u.id = r.user_id where r.id = o.request_id;
    end if;
    if dest is null then update public.email_outbox set status = 'skipped', note = '沒有 Email' where id = o.id; continue; end if;
    update public.email_outbox set status = 'sending', claimed_at = now(), attempts = attempts + 1, to_email = dest, is_test = (s.mode = 'test'), note = null where id = o.id;
    used := used + 1; n := n + 1;
    if o.kind = 'report' then
      return next (select jsonb_build_object('id', o.id, 'kind', o.kind, 'to', case when s.mode = 'test' then s.test_to else dest end, 'test', s.mode = 'test',
        'direction', x.direction, 'reason', x.reason, 'case_no', q.case_no, 'teacher_name', case when x.direction = 'p2t' then x.target_name end,
        'reporters', (select count(distinct y.reporter_id) from public.reports y where y.status <> 'invalid' and y.direction = x.direction and y.target_user_id = x.target_user_id))
        from public.reports x left join public.tutoring_requests q on q.id = x.request_id where x.id = o.report_id);
      continue;
    end if;
    if o.kind in ('teacher_pending','teacher_result') then
      return next (select jsonb_build_object('id', o.id, 'kind', o.kind, 'to', case when s.mode = 'test' then s.test_to else dest end, 'test', s.mode = 'test',
        'teacher_name', t.name, 'school', t.university, 'result', t.status, 'reason', t.reject_reason, 'searchable', t.searchable) from public.teachers t where t.id = o.teacher_id);
      continue;
    end if;
    return next (select jsonb_build_object('id', o.id, 'kind', o.kind, 'to', case when s.mode = 'test' then s.test_to else dest end, 'test', s.mode = 'test',
      'case_no', r.case_no, 'level', r.level, 'subject', r.subject, 'district', r.district, 'budget', r.budget, 'frequency', r.frequency,
      'fee', (select unlock_fee from public.platform_settings where id = 1),
      'reinvited', exists (select 1 from public.request_unlocks u where u.request_id = r.id and u.teacher_id = o.teacher_id),
      'teacher_name', (select name from public.teachers where id = o.teacher_id),
      'teachers', (select coalesce(jsonb_agg(jsonb_build_object('name', t.name, 'school', t.university, 'rate', t.rate) order by a.created_at desc), '[]'::jsonb)
         from public.tutoring_applications a join public.teachers t on t.id = a.teacher_id where a.request_id = r.id and a.status = 'active' and t.status = 'approved'))
      from public.tutoring_requests r where r.id = o.request_id);
  end loop;
end $function$
;
CREATE OR REPLACE FUNCTION public.email_on_teacher_review() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
-- 審核結果一律通知老師；「有老師等待審核」通知管理者要 notify_pending 打開才寄（預設關閉，省免費額度）
declare k text; s public.email_settings%rowtype;
begin
  select * into s from public.email_settings where id = 1;
  if coalesce(s.mode, 'off') = 'off' then return new; end if;
  if new.status = 'pending' and (tg_op = 'INSERT' or old.status is distinct from 'pending') then
    if not s.notify_pending then return new; end if;
    k := 'teacher_pending';
  elsif tg_op = 'UPDATE' and old.status in ('pending','rejected') and new.status in ('approved','rejected') and new.status <> old.status then k := 'teacher_result'; end if;
  if k is null or exists (select 1 from public.email_outbox where kind = k and teacher_id = new.id and status = 'pending') then return new; end if;
  insert into public.email_outbox(kind, teacher_id, send_after) values (k, new.id, now() + interval '2 minutes');
  return new;
exception when others then return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.admin_set_notify_pending(p_on boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  update public.email_settings set notify_pending = coalesce(p_on, false), updated_at = now() where id = 1;
  if p_on is not true then update public.email_outbox set status = 'skipped', note = '已關閉這種通知' where kind = 'teacher_pending' and status = 'pending'; end if;
end $function$
;
CREATE OR REPLACE FUNCTION public.email_skip_reason(o email_outbox)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rs text; sel bigint;
begin
  if o.kind = 'report' then return (select case when x.status <> 'pending' then '檢舉已處理' end from public.reports x where x.id = o.report_id); end if;
  if o.kind = 'teacher_pending' then return (select case when t.status <> 'pending' then '已審核' end from public.teachers t where t.id = o.teacher_id); end if;
  if o.kind = 'teacher_result' then return (select case when t.status not in ('approved','rejected') then '審核狀態已改變' end from public.teachers t where t.id = o.teacher_id); end if;
  select status into rs from public.tutoring_requests where id = o.request_id;
  if rs is distinct from 'open' then return '需求已關閉或已媒合'; end if;
  select teacher_id into sel from public.tutoring_selections where request_id = o.request_id and status = 'active';
  if o.kind = 'teacher_selected' then
    if sel is distinct from o.teacher_id then return '家長已重選或取消'; end if;
    if exists (select 1 from public.request_unlocks u where u.request_id = o.request_id and u.teacher_id = o.teacher_id and u.unlocked_at >= o.created_at) then return '老師已解鎖'; end if;
  else
    if sel is not null then return '家長已選好老師'; end if;
    if o.kind = 'parent_interest' and not exists (select 1 from public.tutoring_applications a join public.teachers t on t.id = a.teacher_id
      where a.request_id = o.request_id and a.status = 'active' and t.status = 'approved') then return '目前沒有老師表達意願'; end if;
  end if;
  return null;
end $function$
;
CREATE OR REPLACE FUNCTION public.my_parent_banned()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select public.parent_is_banned(auth.uid()) $function$
;
CREATE OR REPLACE FUNCTION public.parent_is_banned(p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.parent_bans b where b.user_id = p_user and b.lifted_at is null) $function$
;
revoke all on function public.parent_is_banned(uuid), public.my_parent_banned(), public.block_banned_parent(), public.admin_ban_parent(bigint,boolean,text), public.email_on_teacher_review() from public, anon, authenticated;
grant execute on function public.my_parent_banned(), public.admin_ban_parent(bigint,boolean,text) to authenticated;
create or replace trigger a_block_banned before insert on public.tutoring_requests for each row execute function public.block_banned_parent();
create or replace trigger a_block_banned before insert on public.tutoring_selections for each row execute function public.block_banned_parent();
create or replace trigger teachers_email after insert or update of status on public.teachers for each row execute function public.email_on_teacher_review();
revoke all on function public.admin_set_notify_pending(boolean) from public, anon, authenticated;
grant execute on function public.admin_set_notify_pending(boolean) to authenticated;
