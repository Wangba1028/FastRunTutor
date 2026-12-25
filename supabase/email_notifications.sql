-- 自動寄信（第一階段 3 封）：排程表＋觸發＋後台查詢。實際寄送由 Edge Function「send-emails」處理
-- mode：off＝不排信；test＝照排，但全部寄到 test_to；live＝寄給真正的收件人
begin;
create table if not exists public.email_settings(
  id smallint primary key default 1 check (id = 1),
  mode text not null default 'off' check (mode in ('off','test','live')),
  test_to text not null default 'mailkuangpolu@gmail.com',
  daily_cap integer not null default 100, reserve_teacher integer not null default 30, updated_at timestamptz not null default now());
insert into public.email_settings(id) values (1) on conflict do nothing;
create table if not exists public.email_outbox(
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('teacher_selected','parent_interest','parent_reselect')),
  request_id bigint not null references public.tutoring_requests(id) on delete cascade,
  teacher_id bigint references public.teachers(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','sending','sent','skipped','failed')),
  to_email text, sent_to text, subject text, is_test boolean not null default false,
  note text, attempts integer not null default 0, provider_id text,
  created_at timestamptz not null default now(), send_after timestamptz not null default now(), claimed_at timestamptz, sent_at timestamptz);
create index if not exists email_outbox_due on public.email_outbox(status, send_after);
create index if not exists email_outbox_req on public.email_outbox(request_id, kind);
alter table public.email_settings enable row level security;
alter table public.email_outbox enable row level security;
revoke all on public.email_settings, public.email_outbox from anon, authenticated;

-- 排一封信。寄信出問題不能影響媒合流程，所以任何錯誤都吞掉
create or replace function public.email_enqueue(p_kind text, p_request bigint, p_teacher bigint, p_delay interval) returns void
language plpgsql security definer set search_path to '' as $f$
declare last_at timestamptz; go timestamptz := now() + p_delay;
begin
  if coalesce((select mode from public.email_settings where id = 1), 'off') = 'off' then return; end if;
  if exists (select 1 from public.email_outbox where kind = p_kind and request_id = p_request and status = 'pending'
             and (p_kind <> 'teacher_selected' or teacher_id = p_teacher)) then return; end if;   -- 已經有一封在等，合併
  if p_kind = 'parent_interest' then   -- 同一筆需求一天最多一封
    select max(sent_at) into last_at from public.email_outbox where kind = p_kind and request_id = p_request and status = 'sent';
    if last_at is not null then go := greatest(go, last_at + interval '24 hours'); end if;
  end if;
  insert into public.email_outbox(kind, request_id, teacher_id, send_after) values (p_kind, p_request, p_teacher, go);
exception when others then null;
end $f$;
create or replace function public.email_on_selection() returns trigger language plpgsql security definer set search_path to '' as $f$
begin
  if tg_op = 'INSERT' and new.status = 'active' then
    perform public.email_enqueue('teacher_selected', new.request_id, new.teacher_id, interval '2 minutes');
  elsif tg_op = 'UPDATE' and old.status = 'active' and new.status = 'cancelled'
    and new.cancel_reason in ('teacher_withdrew','teacher_unreachable','teacher_ended','teacher_rejected','teacher_unavailable') then
    perform public.email_enqueue('parent_reselect', new.request_id, new.teacher_id, interval '2 minutes');
  end if;
  return new;
end $f$;
create or replace function public.email_on_application() returns trigger language plpgsql security definer set search_path to '' as $f$
begin
  if new.status = 'active' and new.source = 'teacher' and (tg_op = 'INSERT' or old.status <> 'active') then
    perform public.email_enqueue('parent_interest', new.request_id, null, interval '10 minutes');
  end if;
  return new;
end $f$;
drop trigger if exists sel_email on public.tutoring_selections;
create trigger sel_email after insert or update of status on public.tutoring_selections for each row execute function public.email_on_selection();
drop trigger if exists app_email on public.tutoring_applications;
create trigger app_email after insert or update of status on public.tutoring_applications for each row execute function public.email_on_application();

-- 寄之前再確認一次：已經處理完的就不寄，回傳不寄的原因（null＝要寄）
create or replace function public.email_skip_reason(o public.email_outbox) returns text language plpgsql stable security definer set search_path to '' as $f$
declare rs text; sel bigint;
begin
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
end $f$;

-- Edge Function 取信（只有 service_role 能呼叫）：第 1 封優先，並保留額度給第 1 封
create or replace function public.email_claim(p_n integer default 10) returns setof jsonb language plpgsql security definer set search_path to '' as $f$
declare s public.email_settings%rowtype; o public.email_outbox%rowtype; used integer; why text; dest text; n integer := 0;
begin
  select * into s from public.email_settings where id = 1;
  if s.mode = 'off' then return; end if;
  update public.email_outbox set status = case when attempts >= 3 then 'failed' else 'pending' end, note = '寄送逾時' where status = 'sending' and claimed_at < now() - interval '10 minutes';
  select count(*) into used from public.email_outbox where status in ('sent','sending') and coalesce(sent_at, claimed_at) >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  for o in select * from public.email_outbox where status = 'pending' and send_after <= now() order by (kind = 'teacher_selected') desc, send_after for update skip locked limit 100 loop
    exit when n >= p_n;
    why := public.email_skip_reason(o);
    if why is not null then update public.email_outbox set status = 'skipped', note = why where id = o.id; continue; end if;
    if used >= s.daily_cap or (o.kind <> 'teacher_selected' and used >= s.daily_cap - s.reserve_teacher) then continue; end if;   -- 額度用完：留到明天
    if o.kind = 'teacher_selected' then
      select coalesce(nullif(btrim(p.email), ''), u.email) into dest from public.teachers t left join public.teacher_private p on p.teacher_id = t.id left join auth.users u on u.id = t.user_id where t.id = o.teacher_id;
    else
      select coalesce(nullif(btrim(p.email), ''), u.email) into dest from public.tutoring_requests r left join public.tutoring_request_private p on p.request_id = r.id left join auth.users u on u.id = r.user_id where r.id = o.request_id;
    end if;
    if dest is null then update public.email_outbox set status = 'skipped', note = '沒有 Email' where id = o.id; continue; end if;
    update public.email_outbox set status = 'sending', claimed_at = now(), attempts = attempts + 1, to_email = dest, is_test = (s.mode = 'test'), note = null where id = o.id;
    used := used + 1; n := n + 1;
    return next (select jsonb_build_object('id', o.id, 'kind', o.kind, 'to', case when s.mode = 'test' then s.test_to else dest end, 'test', s.mode = 'test',
      'case_no', r.case_no, 'level', r.level, 'subject', r.subject, 'district', r.district, 'budget', r.budget, 'frequency', r.frequency,
      'fee', (select unlock_fee from public.platform_settings where id = 1),
      'reinvited', exists (select 1 from public.request_unlocks u where u.request_id = r.id and u.teacher_id = o.teacher_id),
      'teacher_name', (select name from public.teachers where id = o.teacher_id),
      'teachers', (select coalesce(jsonb_agg(jsonb_build_object('name', t.name, 'school', t.university, 'rate', t.rate) order by a.created_at desc), '[]'::jsonb)
         from public.tutoring_applications a join public.teachers t on t.id = a.teacher_id where a.request_id = r.id and a.status = 'active' and t.status = 'approved'))
      from public.tutoring_requests r where r.id = o.request_id);
  end loop;
end $f$;
create or replace function public.email_done(p_id bigint, p_ok boolean, p_sent_to text, p_subject text, p_provider text, p_error text) returns void language sql security definer set search_path to '' as $f$
  update public.email_outbox set status = case when p_ok then 'sent' when attempts >= 3 then 'failed' else 'pending' end,
    sent_at = case when p_ok then now() end, sent_to = p_sent_to, subject = p_subject, provider_id = p_provider,
    note = case when p_ok then null else left(p_error, 300) end, send_after = case when p_ok then send_after else now() + interval '10 minutes' end
  where id = p_id and status = 'sending' $f$;

-- 後台
create or replace function public.admin_email_overview() returns jsonb language plpgsql stable security definer set search_path to '' as $f$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return (select jsonb_build_object('mode', s.mode, 'test_to', s.test_to, 'cap', s.daily_cap,
    'today', (select count(*) from public.email_outbox where status = 'sent' and sent_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'),
    'month', (select count(*) from public.email_outbox where status = 'sent' and sent_at >= now() - interval '30 days'),
    'pending', (select count(*) from public.email_outbox where status in ('pending','sending')),
    'failed', (select count(*) from public.email_outbox where status = 'failed'),
    'kinds', (select jsonb_object_agg(k.kind, jsonb_build_object('sent', k.n, 'acted', k.acted)) from (
       select o.kind, count(*) n, count(*) filter (where case when o.kind = 'teacher_selected'
         then exists (select 1 from public.request_unlocks u where u.request_id = o.request_id and u.teacher_id = o.teacher_id and u.unlocked_at > o.sent_at)
         else exists (select 1 from public.tutoring_selections x where x.request_id = o.request_id and x.created_at > o.sent_at) end) acted
       from public.email_outbox o where o.status = 'sent' and o.sent_at >= now() - interval '30 days' group by o.kind) k))
    from public.email_settings s where s.id = 1);
end $f$;
create or replace function public.admin_list_emails(p_limit integer default 100) returns setof jsonb language plpgsql stable security definer set search_path to '' as $f$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return query select to_jsonb(o) || jsonb_build_object('case_no', r.case_no, 'level', r.level, 'req_subject', r.subject, 'district', r.district, 'teacher_name', t.name,
    'acted', o.status = 'sent' and case when o.kind = 'teacher_selected'
      then exists (select 1 from public.request_unlocks u where u.request_id = o.request_id and u.teacher_id = o.teacher_id and u.unlocked_at > o.sent_at)
      else exists (select 1 from public.tutoring_selections x where x.request_id = o.request_id and x.created_at > o.sent_at) end)
  from public.email_outbox o join public.tutoring_requests r on r.id = o.request_id left join public.teachers t on t.id = o.teacher_id
  order by o.id desc limit least(greatest(p_limit, 1), 300);
end $f$;
create or replace function public.admin_set_email_mode(p_mode text) returns void language plpgsql security definer set search_path to '' as $f$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  if p_mode is null or p_mode not in ('off','test','live') then raise exception 'ERR_INVALID'; end if;
  if p_mode <> (select mode from public.email_settings where id = 1) then   -- 切換時，還沒寄的一律取消，避免測試信寄給真人
    update public.email_outbox set status = 'skipped', note = '切換寄信模式時取消' where status = 'pending';
  end if;
  update public.email_settings set mode = p_mode, updated_at = now() where id = 1;
end $f$;
create or replace function public.admin_retry_email(p_id bigint) returns void language plpgsql security definer set search_path to '' as $f$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  update public.email_outbox set status = 'pending', attempts = 0, note = null, send_after = now() where id = p_id and status = 'failed';
  if not found then raise exception 'ERR_NOT_FOUND'; end if;
end $f$;
revoke all on function public.email_enqueue(text,bigint,bigint,interval), public.email_on_selection(), public.email_on_application(), public.email_skip_reason(public.email_outbox),
  public.email_claim(integer), public.email_done(bigint,boolean,text,text,text,text), public.admin_email_overview(), public.admin_list_emails(integer), public.admin_set_email_mode(text), public.admin_retry_email(bigint)
  from public, anon, authenticated;
grant execute on function public.email_claim(integer), public.email_done(bigint,boolean,text,text,text,text) to service_role;
grant execute on function public.admin_email_overview(), public.admin_list_emails(integer), public.admin_set_email_mode(text), public.admin_retry_email(bigint) to authenticated;
commit;

-- 排程呼叫：密碼隨機產生、只存在 Vault；沒有到期的信就不呼叫
create extension if not exists pg_net;
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'email_cron_secret') where not exists (select 1 from vault.secrets where name = 'email_cron_secret');
create or replace function public.email_check_secret(p text) returns boolean language sql stable security definer set search_path to '' as $f$
  select exists (select 1 from vault.decrypted_secrets where name = 'email_cron_secret' and decrypted_secret = p and length(p) >= 32) $f$;
create or replace function public.email_kick() returns void language plpgsql security definer set search_path to '' as $f$
begin
  if (select mode from public.email_settings where id = 1) = 'off' then return; end if;
  if not exists (select 1 from public.email_outbox where (status = 'pending' and send_after <= now()) or (status = 'sending' and claimed_at < now() - interval '10 minutes')) then return; end if;
  perform net.http_post(url := 'https://vgijntxpkfzknqtocgor.supabase.co/functions/v1/send-emails',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'email_cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
end $f$;
revoke all on function public.email_check_secret(text), public.email_kick() from public, anon, authenticated;
grant execute on function public.email_check_secret(text) to service_role;
select cron.schedule('send-emails', '*/5 * * * *', 'select public.email_kick()');
