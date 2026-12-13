-- 管理員後台：數據儀表板（Dashboard）
-- 只新增一個唯讀函式 admin_dashboard，不修改任何資料表或資料。函式內用 is_admin() 檢查權限。
-- p_days：統計最近幾天（以台灣時間的日期為界，含今天）；null 或 0 代表全部。
-- 媒合漏斗以「期間內發布的需求」為基準：需求 → 有老師接單 → 有選定老師 → 有老師解鎖
--   接單、選定、解鎖都算「曾經發生過」，之後撤回、取消也照算（反映媒合有沒有走到這一步）。
create or replace function public.admin_dashboard(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $function$
declare since timestamptz; res jsonb;
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  if p_days is not null and (p_days < 0 or p_days > 3650) then raise exception 'ERR_BAD_RANGE'; end if;
  since := case when coalesce(p_days, 0) = 0 then '-infinity'::timestamptz
    else (date_trunc('day', now() at time zone 'Asia/Taipei') - make_interval(days => p_days - 1)) at time zone 'Asia/Taipei' end;
  with req as (
    select r.id, r.level, r.subject, r.district,
      exists (select 1 from public.tutoring_applications a where a.request_id = r.id) as applied,
      exists (select 1 from public.tutoring_selections s where s.request_id = r.id) as selected,
      exists (select 1 from public.request_unlocks u where u.request_id = r.id and u.status = 'unlocked') as unlocked
    from public.tutoring_requests r where r.created_at >= since
  )
  select jsonb_build_object(
    'days', coalesce(p_days, 0),
    'since', case when since = '-infinity'::timestamptz then null else to_char(since at time zone 'Asia/Taipei', 'YYYY-MM-DD') end,
    'new_users', (select count(*) from auth.users u where u.created_at >= since),
    'new_teachers', (select count(*) from public.teachers t where t.created_at >= since and not t.is_demo),
    'teachers_by_status', (select coalesce(jsonb_object_agg(x.status, x.n), '{}'::jsonb) from
        (select t.status, count(*) as n from public.teachers t where not t.is_demo group by t.status) x),
    'requests', (select count(*) from req),
    'requests_applied', (select count(*) from req where applied),
    'requests_selected', (select count(*) from req where selected),
    'requests_unlocked', (select count(*) from req where unlocked),
    'applications', (select count(*) from public.tutoring_applications a where a.created_at >= since),
    'unlocks', (select count(*) from public.request_unlocks u where u.status = 'unlocked' and u.unlocked_at >= since),
    'by_district', (select coalesce(jsonb_object_agg(x.district, x.n), '{}'::jsonb) from
        (select district, count(*) as n from req group by district) x),
    'by_subject', (select coalesce(jsonb_object_agg(x.subject, x.n), '{}'::jsonb) from
        (select subject, count(*) as n from req group by subject) x)
  ) into res;
  return res;
end $function$;
revoke execute on function public.admin_dashboard(int) from public, anon;
grant execute on function public.admin_dashboard(int) to authenticated;
