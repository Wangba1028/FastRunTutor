-- 管理員後台：老師審核＋老師管理
-- 只新增：操作紀錄表 admin_actions、函式 admin_list_teachers / admin_set_teacher_status
-- 不修改任何現有資料表欄位或現有資料。所有函式都在資料庫內用 is_admin() 檢查權限。

-- 1) 管理操作紀錄（誰、何時、把哪位老師從什麼狀態改成什麼、原因）
create table if not exists public.admin_actions (
  id bigint generated always as identity primary key,
  admin_id uuid not null default auth.uid(),
  teacher_id bigint not null references public.teachers(id) on delete cascade,
  action text not null check (action in ('approve','reject','suspend','restore')),
  from_status text,
  to_status text not null,
  reason text not null default '' check (char_length(reason) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists admin_actions_teacher_idx on public.admin_actions (teacher_id, created_at desc);
alter table public.admin_actions enable row level security;
drop policy if exists admin_actions_admin_read on public.admin_actions;
create policy admin_actions_admin_read on public.admin_actions for select to authenticated using (public.is_admin());
-- 不開放 insert/update/delete 政策：只能透過下面的函式寫入
revoke all on public.admin_actions from anon;
revoke insert, update, delete on public.admin_actions from authenticated;
grant select on public.admin_actions to authenticated;

-- 2) 老師清單（含私人聯絡資料與接單統計）；只有管理員能呼叫
create or replace function public.admin_list_teachers() returns setof jsonb
language plpgsql stable security definer set search_path = '' as $function$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return query
  select to_jsonb(t) || jsonb_build_object(
      'email', p.email,
      'phone', p.phone,
      'apply_count', (select count(*) from public.tutoring_applications a where a.teacher_id = t.id),
      'unlock_count', (select count(*) from public.request_unlocks u where u.teacher_id = t.id),
      'review_count', (select count(*) from public.teacher_reviews r where r.teacher_id = t.id),
      'last_action_at', (select max(x.created_at) from public.admin_actions x where x.teacher_id = t.id))
  from public.teachers t
  left join public.teacher_private p on p.teacher_id = t.id
  order by t.id;
end $function$;
revoke execute on function public.admin_list_teachers() from public, anon;
grant execute on function public.admin_list_teachers() to authenticated;

-- 3) 變更老師狀態：通過／退回／停權／恢復
--    退回、停權必須填原因（200 字內）；退回原因會顯示給老師看
create or replace function public.admin_set_teacher_status(p_teacher_id bigint, p_status text, p_reason text default '')
returns text language plpgsql security definer set search_path = '' as $function$
declare cur text; act text; why text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  select status into cur from public.teachers where id = p_teacher_id for update;
  if not found then raise exception 'ERR_NOT_FOUND'; end if;
  if char_length(why) > 200 then raise exception 'ERR_REASON_LONG'; end if;
  act := case
    when p_status = 'approved'  and cur in ('pending','rejected') then 'approve'
    when p_status = 'approved'  and cur = 'suspended'             then 'restore'
    when p_status = 'rejected'  and cur = 'pending'               then 'reject'
    when p_status = 'suspended' and cur in ('approved','pending','rejected') then 'suspend'
    else null end;
  if act is null then raise exception 'ERR_BAD_TRANSITION'; end if;
  if act in ('reject','suspend') and why = '' then raise exception 'ERR_REASON_REQUIRED'; end if;
  update public.teachers
     set status = p_status,
         reject_reason = case when p_status = 'rejected' then why else null end
   where id = p_teacher_id;
  -- 確認觸發器沒有把狀態改回去
  if (select status from public.teachers where id = p_teacher_id) is distinct from p_status then
    raise exception 'ERR_STATUS_BLOCKED';
  end if;
  insert into public.admin_actions (teacher_id, action, from_status, to_status, reason)
  values (p_teacher_id, act, cur, p_status, why);
  return p_status;
end $function$;
revoke execute on function public.admin_set_teacher_status(bigint, text, text) from public, anon;
grant execute on function public.admin_set_teacher_status(bigint, text, text) to authenticated;
