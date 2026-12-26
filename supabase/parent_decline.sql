-- 2026-12-26 改善名單 流程1：家長可按「不適合」移除老師；取消邀請（老師還沒取得聯絡資料）自動空出名額。已套用到正式資料庫。
alter table public.tutoring_applications add column if not exists end_reason text;
alter table public.tutoring_applications drop constraint if exists tutoring_applications_end_reason_check;
alter table public.tutoring_applications add constraint tutoring_applications_end_reason_check check (end_reason is null or end_reason in ('parent_declined','invite_cancelled'));

create or replace function public.application_clear_end_reason() returns trigger language plpgsql set search_path to '' as $f$
begin if new.status = 'active' then new.end_reason := null; end if; return new; end $f$;
revoke all on function public.application_clear_end_reason() from public, anon, authenticated;
create or replace trigger app_clear_end_reason before insert or update of status on public.tutoring_applications for each row execute function public.application_clear_end_reason();

create or replace function public.parent_decline_applicant(p_request_id bigint, p_teacher_id bigint) returns void language plpgsql security definer set search_path to '' as $f$
declare uid uuid := auth.uid(); req public.tutoring_requests%rowtype;
begin
  if uid is null then raise exception 'ERR_AUTH'; end if;
  select * into req from public.tutoring_requests where id = p_request_id for update;
  if not found or req.user_id is distinct from uid then raise exception 'ERR_NOT_FOUND'; end if;
  if req.status <> 'open' then raise exception 'ERR_CLOSED'; end if;
  if exists (select 1 from public.tutoring_selections where request_id = p_request_id and teacher_id = p_teacher_id and status = 'active') then raise exception 'ERR_ALREADY_SELECTED'; end if;
  update public.tutoring_applications set status = 'ended', withdrawn_at = now(), end_reason = 'parent_declined' where request_id = p_request_id and teacher_id = p_teacher_id and status = 'active';
  if not found then raise exception 'ERR_NOT_APPLIED'; end if;
end $f$;
revoke all on function public.parent_decline_applicant(bigint,bigint) from public, anon;
grant execute on function public.parent_decline_applicant(bigint,bigint) to authenticated;

create or replace function public.free_cancelled_invite() returns trigger language plpgsql security definer set search_path to '' as $f$
begin
  if old.status = 'active' and new.status = 'cancelled' and new.cancel_reason in ('parent_cancelled','parent_changed')
     and not exists (select 1 from public.request_unlocks u where u.request_id = new.request_id and u.teacher_id = new.teacher_id) then
    update public.tutoring_applications set status = 'withdrawn', withdrawn_at = now(), end_reason = 'invite_cancelled'
      where request_id = new.request_id and teacher_id = new.teacher_id and status = 'active' and source = 'parent_invite';
  end if;
  return new;
end $f$;
revoke all on function public.free_cancelled_invite() from public, anon, authenticated;
create or replace trigger sel_free_invite after update of status on public.tutoring_selections for each row execute function public.free_cancelled_invite();

-- 另外三處在原定義上小改：
-- 1. apply_to_request：重新接單時 source 設回 'teacher'
-- 2. my_applications view：最後多 a.end_reason 欄
-- 3. open_requests view：排除自己已是 'ended' 的需求（不能再接，就不列出）
