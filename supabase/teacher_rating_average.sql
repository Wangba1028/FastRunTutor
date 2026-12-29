-- 老師總分改成四項的真正平均，不再用每則先四捨五入的整數（2026-12-29）
-- 只改計算方式：teachers_public（rating、每則 overall）、request_applicants（rating）、admin_list_reviews（overall）；不動任何評價資料
do $$
declare v text; q text := '(((x.score_attitude + x.score_ability + x.score_punctual + x.score_comm))::numeric / 4.0)';
begin
  v := pg_get_viewdef('public.teachers_public'::regclass);
  if position('avg(x.overall)' in v) = 0 or position('''overall'', x.overall' in v) = 0 then raise exception 'teachers_public 內容和預期不同'; end if;
  v := replace(replace(v, 'avg(x.overall)', 'avg(' || q || ')'), '''overall'', x.overall', '''overall'', ' || q);
  execute 'create or replace view public.teachers_public with (security_invoker=false) as ' || v;
  v := pg_get_viewdef('public.request_applicants'::regclass);
  if position('avg(x.overall)' in v) = 0 then raise exception 'request_applicants 內容和預期不同'; end if;
  execute 'create or replace view public.request_applicants as ' || replace(v, 'avg(x.overall)', 'avg(' || q || ')');
end $$;
create or replace function public.admin_list_reviews()
 returns setof jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return query
  select to_jsonb(v) || jsonb_build_object(
      'overall', round((v.score_attitude + v.score_ability + v.score_punctual + v.score_comm) / 4.0, 1),
      'teacher_name', t.name,
      'teacher_status', t.status,
      'reviewer_email', u.email,
      'last_action_at', (select max(x.created_at) from public.admin_content_actions x where x.target_type = 'review' and x.target_id = v.id))
  from public.teacher_reviews v
  left join public.teachers t on t.id = v.teacher_id
  left join auth.users u on u.id = v.reviewer_id
  order by v.id desc;
end $function$;
