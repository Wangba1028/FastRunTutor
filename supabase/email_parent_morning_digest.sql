-- 家長通知信「有老師表達意願」：每筆需求每天第一封照常寄，之後的累積到早上 digest_hour 點合成一封，然後歸零（2026-12-28）
-- 套用順序：email_teacher_once_a_day.sql 之後。老師通知信維持 24 小時內最多一封
alter table public.email_settings add column if not exists digest_hour smallint not null default 8 check (digest_hour between 0 and 23);
create or replace function public.email_enqueue(p_kind text, p_request bigint, p_teacher bigint, p_delay interval)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare last_at timestamptz; go timestamptz := now() + p_delay; h interval; day0 timestamptz;
begin
  if coalesce((select mode from public.email_settings where id = 1), 'off') = 'off' then return; end if;
  if exists (select 1 from public.email_outbox where kind = p_kind and request_id = p_request and status = 'pending'
             and (p_kind <> 'teacher_selected' or teacher_id = p_teacher)) then return; end if;
  if p_kind = 'parent_interest' then
    select make_interval(hours => digest_hour) into h from public.email_settings where id = 1;
    day0 := (date_trunc('day', (now() at time zone 'Asia/Taipei') - h) + h) at time zone 'Asia/Taipei';   -- 這一輪的開始（最近一次的早上 8 點）
    -- 這一輪已經寄過一封 → 等下一個 8 點。8 點整寄出的累積信（send_after = day0）不算，所以寄完就歸零
    if exists (select 1 from public.email_outbox where kind = p_kind and request_id = p_request and status in ('sent','sending') and send_after > day0) then
      go := day0 + interval '1 day';
    end if;
  elsif p_kind = 'teacher_selected' then
    select max(coalesce(sent_at, claimed_at)) into last_at from public.email_outbox
     where kind = p_kind and request_id = p_request and teacher_id = p_teacher and status in ('sent','sending');
    if last_at is not null then go := greatest(go, last_at + interval '24 hours'); end if;
  end if;
  insert into public.email_outbox(kind, request_id, teacher_id, send_after) values (p_kind, p_request, p_teacher, go);
exception when others then null;
end $function$;
