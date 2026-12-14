-- 已解鎖案件可以「結束這筆」（2026-12-14 已在 Supabase 執行）
-- 老師把已解鎖案件標記結束，移到「已結束」；可以再移回。家長關閉需求或被下架時，前端也會把已解鎖案件歸到「已結束」。
-- 聯絡資料授權（can_read_request_contact）不受影響，結束後仍可查看、仍可評價。
alter table public.request_unlocks add column if not exists teacher_closed_at timestamptz;

create or replace function public.teacher_set_unlock_closed(p_request_id bigint, p_closed boolean)
returns void language plpgsql security definer set search_path to '' as $$
declare uid uuid := auth.uid(); tid bigint;
begin
  if uid is null then raise exception 'ERR_AUTH'; end if;
  select id into tid from public.teachers where user_id = uid;
  if tid is null then raise exception 'ERR_NOT_FOUND'; end if;
  update public.request_unlocks
     set teacher_closed_at = case when p_closed then coalesce(teacher_closed_at, now()) else null end
   where request_id = p_request_id and teacher_id = tid and status = 'unlocked';
  if not found then raise exception 'ERR_NOT_FOUND'; end if;
end $$;
revoke all on function public.teacher_set_unlock_closed(bigint, boolean) from public, anon;
grant execute on function public.teacher_set_unlock_closed(bigint, boolean) to authenticated;

-- my_applications 檢視表最後新增 u.teacher_closed_at 欄位（其餘定義不變）
