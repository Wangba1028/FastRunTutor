-- 老師可選擇不公開在「找家教」
-- 不公開：搜尋不到、家長不能主動邀請、直接開老師頁也看不到；老師本人、以及老師接單的那筆需求的家長仍可看到履歷
-- 切換不需重新審核（protect_teacher_columns 的重審欄位不含 searchable）

alter table public.teachers add column if not exists searchable boolean not null default true;

create or replace view public.teachers_public as
SELECT t.id, t.name, t.gender, t.university, t.dept, t.grade, t.exp, t.intro, t.philosophy, t.levels, t.subjects, t.city, t.districts, t.rate, t.photo_url, t.is_demo, t.created_at,
  COALESCE(r.rating, (0)::numeric) AS rating, COALESCE(r.review_count, 0) AS review_count, COALESCE(r.reviews, '[]'::jsonb) AS reviews, t.avatar_url,
  t.searchable
FROM (public.teachers t LEFT JOIN LATERAL ( SELECT round(avg(x.overall), 1) AS rating, (count(*))::integer AS review_count,
    jsonb_agg(jsonb_build_object('from', x.reviewer_label, 'scores', jsonb_build_object('教學態度', x.score_attitude, '教學能力', x.score_ability, '準時程度', x.score_punctual, '溝通能力', x.score_comm), 'overall', x.overall, 'text', x.comment) ORDER BY x.created_at DESC, x.id DESC) AS reviews
  FROM public.teacher_reviews x WHERE ((x.teacher_id = t.id) AND (x.status = 'visible'::text))) r ON (true))
WHERE (t.status = 'approved'::text)
  AND (t.searchable
    OR t.user_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.tutoring_applications a JOIN public.tutoring_requests q ON q.id = a.request_id WHERE a.teacher_id = t.id AND q.user_id = auth.uid()));

create or replace function public.invite_teacher(p_request_id bigint, p_teacher_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $function$
declare uid uuid := auth.uid(); req public.tutoring_requests%rowtype; t public.teachers%rowtype;
  cur_id bigint; cur_tid bigint; cur_at timestamptz; app_st text; sel bigint;
begin
  if uid is null then raise exception 'ERR_AUTH'; end if;
  select * into req from public.tutoring_requests where id = p_request_id for update;
  if not found or req.user_id is distinct from uid then raise exception 'ERR_NOT_FOUND'; end if;
  if req.status <> 'open' then raise exception 'ERR_CLOSED'; end if;
  select * into t from public.teachers where id = p_teacher_id;
  if not found or t.status <> 'approved' then raise exception 'ERR_TEACHER_UNAVAILABLE'; end if;
  if t.is_demo then raise exception 'ERR_DEMO_TEACHER'; end if;
  if not t.searchable and not exists (select 1 from public.tutoring_applications where request_id = p_request_id and teacher_id = p_teacher_id and status = 'active') then
    raise exception 'ERR_TEACHER_HIDDEN';
  end if;
  if t.user_id is not distinct from uid then raise exception 'ERR_OWN_REQUEST'; end if;
  select id, teacher_id, created_at into cur_id, cur_tid, cur_at from public.tutoring_selections where request_id = p_request_id and status = 'active';
  if cur_id is not null then
    if cur_tid = p_teacher_id then raise exception 'ERR_SAME_TEACHER'; end if;
    if cur_at > now() - interval '3 days'
       and not exists (select 1 from public.request_unlocks u where u.request_id = p_request_id and u.teacher_id = cur_tid) then
      raise exception 'ERR_INVITE_WAIT';
    end if;
  end if;
  if (select count(*) from public.tutoring_applications a join public.tutoring_requests r on r.id = a.request_id
      where r.user_id = uid and a.source = 'parent_invite' and a.created_at > now() - interval '24 hours') >= 5 then
    raise exception 'ERR_INVITE_LIMIT';
  end if;
  if (select count(*) from public.tutoring_selections s join public.tutoring_requests r on r.id = s.request_id
      where r.user_id = uid and s.created_at > now() - interval '24 hours') >= 30 then
    raise exception 'ERR_LIMIT';
  end if;
  if cur_id is not null then
    update public.tutoring_selections set status = 'cancelled', cancel_reason = 'parent_changed', cancelled_at = now() where id = cur_id;
  end if;
  select status into app_st from public.tutoring_applications where request_id = p_request_id and teacher_id = p_teacher_id for update;
  if app_st is null then
    insert into public.tutoring_applications (request_id, teacher_id, source) values (p_request_id, p_teacher_id, 'parent_invite');
  elsif app_st <> 'active' then
    update public.tutoring_applications set status = 'active', created_at = now(), withdrawn_at = null, source = 'parent_invite'
      where request_id = p_request_id and teacher_id = p_teacher_id;
  end if;
  insert into public.tutoring_selections (request_id, teacher_id) values (p_request_id, p_teacher_id) returning id into sel;
  return sel;
exception when unique_violation then raise exception 'ERR_ALREADY_SELECTED';
end $function$;
revoke execute on function public.invite_teacher(bigint, bigint) from public, anon;
grant execute on function public.invite_teacher(bigint, bigint) to authenticated;
