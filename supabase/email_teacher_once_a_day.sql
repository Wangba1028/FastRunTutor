-- 老師通知信：同一筆需求、同一位老師，24 小時內最多寄一封（2026-12-28）。套用順序：email_notifications.sql 之後
-- 24 小時內又被選，信延到滿 24 小時才寄；寄之前 email_skip_reason 會再檢查（已解鎖或已取消就不寄）
create or replace function public.email_enqueue(p_kind text, p_request bigint, p_teacher bigint, p_delay interval)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare last_at timestamptz; go timestamptz := now() + p_delay;
begin
  if coalesce((select mode from public.email_settings where id = 1), 'off') = 'off' then return; end if;
  if exists (select 1 from public.email_outbox where kind = p_kind and request_id = p_request and status = 'pending'
             and (p_kind <> 'teacher_selected' or teacher_id = p_teacher)) then return; end if;
  if p_kind = 'parent_interest' then
    select max(sent_at) into last_at from public.email_outbox where kind = p_kind and request_id = p_request and status = 'sent';
  elsif p_kind = 'teacher_selected' then
    select max(coalesce(sent_at, claimed_at)) into last_at from public.email_outbox
     where kind = p_kind and request_id = p_request and teacher_id = p_teacher and status in ('sent','sending');
  end if;
  if last_at is not null then go := greatest(go, last_at + interval '24 hours'); end if;
  insert into public.email_outbox(kind, request_id, teacher_id, send_after) values (p_kind, p_request, p_teacher, go);
exception when others then null;
end $function$;
