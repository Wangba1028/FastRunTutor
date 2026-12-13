-- 雙向評價（two-way reviews）：2026-12-13
-- 1) 家長只能評價「解鎖過自己需求」的老師
-- 2) 老師可以評價已解鎖的需求（學生），只有老師本人與管理員看得到
-- 3) my_pending_reviews()：列出待評價項目，解鎖滿 7 天標記 due（提醒用）
-- 已存在的評價不受影響（RLS 只檢查新增）。

create or replace function public.can_review_teacher(tid bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.request_unlocks u join public.tutoring_requests r on r.id = u.request_id
    where u.teacher_id = tid and u.status = 'unlocked' and r.user_id = (select auth.uid()));
$$;
revoke execute on function public.can_review_teacher(bigint) from public, anon;
grant execute on function public.can_review_teacher(bigint) to authenticated;

drop policy if exists treviews_insert on public.teacher_reviews;
create policy treviews_insert on public.teacher_reviews for insert to authenticated with check (
  reviewer_id = (select auth.uid()) and reviewer_label = '家長／學生' and status = 'visible' and is_demo = false
  and public.teacher_accepts_reviews(teacher_id) and not public.owns_teacher(teacher_id)
  and public.can_review_teacher(teacher_id));

create or replace function public.can_review_request(rid bigint, tid bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.owns_teacher(tid) and exists (select 1 from public.request_unlocks u
    where u.request_id = rid and u.teacher_id = tid and u.status = 'unlocked');
$$;
revoke execute on function public.can_review_request(bigint, bigint) from public, anon;
grant execute on function public.can_review_request(bigint, bigint) to authenticated;

drop policy if exists tsr_owner_insert on public.teacher_student_reviews;
create policy tsr_owner_insert on public.teacher_student_reviews for insert to authenticated with check (
  request_id is not null and public.owns_teacher(teacher_id) and public.teacher_is_approved(teacher_id)
  and public.can_review_request(request_id, teacher_id));
drop policy if exists tsr_owner_update on public.teacher_student_reviews;
create unique index if not exists teacher_student_reviews_teacher_request_key on public.teacher_student_reviews (teacher_id, request_id);

create or replace function public.my_pending_reviews()
returns table(role text, request_id bigint, teacher_id bigint, title text, unlocked_at timestamptz, due boolean)
language sql stable security definer set search_path = '' as $$
  select * from (
    select distinct on (u.teacher_id) 'parent'::text, u.request_id, u.teacher_id, t.name, u.unlocked_at,
      u.unlocked_at <= now() - interval '7 days'
    from public.request_unlocks u
    join public.tutoring_requests r on r.id = u.request_id
    join public.teachers t on t.id = u.teacher_id
    where u.status = 'unlocked' and r.user_id = (select auth.uid()) and t.status = 'approved' and not t.is_demo
      and not exists (select 1 from public.teacher_reviews v where v.teacher_id = u.teacher_id and v.reviewer_id = (select auth.uid()))
    order by u.teacher_id, u.unlocked_at
  ) p
  union all
  select 'teacher'::text, u.request_id, u.teacher_id, r.level || '／' || r.subject || '｜' || r.district, u.unlocked_at,
    u.unlocked_at <= now() - interval '7 days'
  from public.request_unlocks u
  join public.teachers t on t.id = u.teacher_id
  join public.tutoring_requests r on r.id = u.request_id
  where u.status = 'unlocked' and t.user_id = (select auth.uid()) and t.status = 'approved'
    and not exists (select 1 from public.teacher_student_reviews s where s.teacher_id = u.teacher_id and s.request_id = u.request_id);
$$;
revoke execute on function public.my_pending_reviews() from public, anon;
grant execute on function public.my_pending_reviews() to authenticated;

create or replace function public.admin_list_student_reviews() returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return query
  select to_jsonb(s) || jsonb_build_object('teacher_name', t.name, 'level', r.level, 'subject', r.subject,
      'district', r.district, 'parent_email', u.email)
  from public.teacher_student_reviews s
  left join public.teachers t on t.id = s.teacher_id
  left join public.tutoring_requests r on r.id = s.request_id
  left join auth.users u on u.id = r.user_id
  order by s.id desc;
end $$;
revoke execute on function public.admin_list_student_reviews() from public, anon;
grant execute on function public.admin_list_student_reviews() to authenticated;
