-- 2026-12-26 重點提醒橫條列出每件事：my_todos() 多回傳 科目、時薪、表達意願人數、家長姓名。已套用到正式資料庫。
-- parent_name 只有「老師已解鎖」的那筆才有值；還沒解鎖一律是空的
begin;
drop function public.my_todos();
create function public.my_todos()
 returns table(kind text, request_id bigint, name text, level text, subject text, budget integer, cnt integer, parent_name text)
 language sql stable security definer set search_path to ''
as $function$
  with me as (select auth.uid() uid), t as (select x.id, x.status from public.teachers x, me where x.user_id = me.uid)
  -- 老師：審核未通過
  select 't_rejected', null::bigint, null::text, null::text, null::text, null::integer, null::integer, null::text from t where t.status = 'rejected'
  union all  -- 老師：家長選擇您，還沒解鎖（不給家長姓名）
  select 't_unlock', s.request_id, null, r.level, r.subject, r.budget, null, null from t join public.tutoring_selections s on s.teacher_id = t.id and s.status = 'active' join public.tutoring_requests r on r.id = s.request_id and r.status = 'open'
   where t.status = 'approved' and not exists (select 1 from public.request_unlocks u where u.request_id = s.request_id and u.teacher_id = t.id)
  union all  -- 老師：家長已確認，等老師確認（解鎖過才給家長姓名）
  select 't_confirm', m.request_id, null, r.level, r.subject, r.budget, null,
         (select p.parent_name from public.tutoring_request_private p where p.request_id = m.request_id
            and exists (select 1 from public.request_unlocks u where u.request_id = m.request_id and u.teacher_id = t.id))
    from t join public.request_matches m on m.teacher_id = t.id and m.parent_confirmed_at is not null and m.matched_at is null join public.tutoring_requests r on r.id = m.request_id and r.status = 'open'
   where t.status = 'approved'
  union all  -- 家長
  select q.kind, q.id, case q.kind when 'p_talk' then q.name when 'p_repick_ended' then q.last_name end, q.level, q.subject, q.budget,
         case when q.kind = 'p_pick' then q.cnt end, null from (
    select r.id, r.level, r.subject, r.budget, st.name, l.name as last_name, c.cnt,
      case when s.id is not null then
             case when u.unlocked_at is not null and greatest(u.unlocked_at, s.created_at) < now() - interval '3 days'
                   and not exists (select 1 from public.request_matches m where m.request_id = r.id and m.teacher_id = s.teacher_id and m.parent_confirmed_at is not null) then 'p_talk' end
           when c.cnt > 0 then
             case when l.cancel_reason in ('parent_not_agreed','teacher_unreachable','teacher_ended','teacher_rejected') then 'p_repick_ended'
                  when l.cancel_reason in ('teacher_withdrew','teacher_unavailable') then 'p_repick' else 'p_pick' end end as kind
    from me join public.tutoring_requests r on r.user_id = me.uid and r.status = 'open'
    left join public.tutoring_selections s on s.request_id = r.id and s.status = 'active'
    left join public.teachers st on st.id = s.teacher_id
    left join public.request_unlocks u on u.request_id = r.id and u.teacher_id = s.teacher_id
    left join lateral (select x.cancel_reason, lt.name from public.tutoring_selections x left join public.teachers lt on lt.id = x.teacher_id where x.request_id = r.id order by x.created_at desc limit 1) l on true
    left join lateral (select count(*)::integer cnt from public.tutoring_applications a join public.teachers at on at.id = a.teacher_id and at.status = 'approved' where a.request_id = r.id and a.status = 'active') c on true
    where not exists (select 1 from public.parent_bans b where b.user_id = me.uid and b.lifted_at is null)
  ) q where q.kind is not null
$function$;
revoke all on function public.my_todos() from public, anon;
grant execute on function public.my_todos() to authenticated;
commit;
