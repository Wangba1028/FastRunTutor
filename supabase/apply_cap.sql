-- 老師人數上限 → 「最多幾位老師接單」：1～3 位，額滿後不再顯示給其他老師、也不能再接
update public.tutoring_requests set max_teachers = 3 where max_teachers > 3;
alter table public.tutoring_requests drop constraint if exists treq_max_valid;
alter table public.tutoring_requests add constraint treq_max_valid check (max_teachers between 1 and 3);
alter table public.tutoring_requests alter column max_teachers set default 3;

create or replace function public.apply_to_request(p_request_id bigint)
returns bigint language plpgsql security definer set search_path to '' as $function$
declare uid uuid := auth.uid(); tid bigint; req public.tutoring_requests%rowtype; app_id bigint; app_st text;
begin
  if uid is null then raise exception 'ERR_AUTH'; end if;
  select id into tid from public.teachers where user_id = uid and status = 'approved' for update; -- 鎖住老師，避免同時送出超過每週上限
  if tid is null then raise exception 'ERR_NOT_APPROVED'; end if;
  select * into req from public.tutoring_requests where id = p_request_id for update; -- 鎖住需求，避免同時接單超過人數上限
  if not found then raise exception 'ERR_NOT_FOUND'; end if;
  if req.user_id is not distinct from uid then raise exception 'ERR_OWN_REQUEST'; end if;
  if req.status <> 'open' then raise exception 'ERR_CLOSED'; end if;
  select id, status into app_id, app_st from public.tutoring_applications where request_id = p_request_id and teacher_id = tid;
  if found and app_st = 'active' then raise exception 'ERR_ALREADY_APPLIED'; end if;
  if (select count(*) from public.tutoring_applications a join public.teachers t on t.id = a.teacher_id
      where a.request_id = p_request_id and a.status = 'active' and t.status = 'approved') >= req.max_teachers then
    raise exception 'ERR_FULL';
  end if;
  if (select count(*) from public.application_log where teacher_id = tid and created_at >= public.apply_week_start()) >= public.apply_weekly_limit() then
    raise exception 'ERR_LIMIT';
  end if;
  if app_id is not null then
    update public.tutoring_applications set status = 'active', created_at = now(), withdrawn_at = null where id = app_id;
  else
    insert into public.tutoring_applications (request_id, teacher_id) values (p_request_id, tid) returning id into app_id;
  end if;
  insert into public.application_log (teacher_id, request_id) values (tid, p_request_id); -- 每次接單都記一次，取消不刪除
  return app_id;
exception when unique_violation then raise exception 'ERR_ALREADY_APPLIED';
end $function$;

create or replace view public.open_requests as
 SELECT id, level, subject, city, district, mode, budget, frequency, start_date, start_asap, max_teachers, public_note, created_at,
    (( SELECT count(*) FROM (public.tutoring_applications a JOIN public.teachers t ON ((t.id = a.teacher_id)))
          WHERE ((a.request_id = r.id) AND (a.status = 'active'::text) AND (t.status = 'approved'::text))))::integer AS application_count,
    (EXISTS ( SELECT 1 FROM (public.tutoring_applications a JOIN public.teachers t ON ((t.id = a.teacher_id)))
          WHERE ((a.request_id = r.id) AND (a.status = 'active'::text) AND (t.user_id = auth.uid())))) AS applied,
    date_trunc('month', (SELECT u.created_at FROM auth.users u WHERE u.id = r.user_id)) AS parent_since,
    (SELECT count(DISTINCT x.request_id) FROM public.request_unlocks x JOIN public.tutoring_requests r2 ON r2.id = x.request_id
       WHERE r2.user_id = r.user_id AND x.status = 'unlocked')::integer AS parent_matches,
    (SELECT count(*) FROM public.parent_contact_feedback f JOIN public.tutoring_requests r2 ON r2.id = f.request_id
       WHERE r2.user_id = r.user_id AND f.result = 'ok')::integer AS parent_fb_ok,
    (SELECT count(*) FROM public.parent_contact_feedback f JOIN public.tutoring_requests r2 ON r2.id = f.request_id
       WHERE r2.user_id = r.user_id AND f.result = 'unreachable')::integer AS parent_fb_bad
   FROM public.tutoring_requests r
  WHERE ((status = 'open'::text) AND public.is_approved_teacher() AND (user_id IS DISTINCT FROM auth.uid()))
    -- 額滿就不顯示給其他老師（自己已接的仍看得到）
    AND ((SELECT count(*) FROM (public.tutoring_applications a JOIN public.teachers t ON ((t.id = a.teacher_id)))
          WHERE ((a.request_id = r.id) AND (a.status = 'active'::text) AND (t.status = 'approved'::text))) < r.max_teachers
      OR EXISTS (SELECT 1 FROM (public.tutoring_applications a JOIN public.teachers t ON ((t.id = a.teacher_id)))
          WHERE ((a.request_id = r.id) AND (a.status = 'active'::text) AND (t.user_id = auth.uid()))));
