-- 2026-12-26 後台「家長回饋」補上「老師評家長・上課後」。已套用到正式資料庫。只有管理者可呼叫。
create or replace function public.admin_list_class_reviews() returns setof jsonb language plpgsql stable security definer set search_path to '' as $f$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return query select to_jsonb(s) || jsonb_build_object('teacher_name', t.name, 'case_no', r.case_no, 'level', r.level, 'subject', r.subject, 'district', r.district, 'parent_email', u.email)
  from public.teacher_student_reviews s
  left join public.teachers t on t.id = s.teacher_id
  left join public.tutoring_requests r on r.id = s.request_id
  left join auth.users u on u.id = r.user_id
  order by s.created_at desc;
end $f$;
revoke all on function public.admin_list_class_reviews() from public, anon;
grant execute on function public.admin_list_class_reviews() to authenticated;
