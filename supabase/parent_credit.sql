-- 家長信用：A 事實標籤（加入時間、成功媒合次數）＋ C 老師回饋（聯絡順利／聯絡不上）
create table if not exists public.parent_contact_feedback (
  request_id bigint not null references public.tutoring_requests(id) on delete cascade,
  teacher_id bigint not null references public.teachers(id) on delete cascade,
  result text not null check (result in ('ok','unreachable')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (request_id, teacher_id)
);
alter table public.parent_contact_feedback enable row level security;
revoke all on public.parent_contact_feedback from public, anon, authenticated;

create or replace function public.set_contact_feedback(p_request_id bigint, p_result text)
returns void language plpgsql security definer set search_path to '' as $$
declare uid uuid := auth.uid(); tid bigint;
begin
  if uid is null then raise exception 'ERR_AUTH'; end if;
  if p_result is not null and p_result not in ('ok','unreachable') then raise exception 'ERR_INVALID'; end if;
  select id into tid from public.teachers where user_id = uid;
  if tid is null then raise exception 'ERR_NOT_FOUND'; end if;
  if not exists (select 1 from public.request_unlocks where request_id = p_request_id and teacher_id = tid and status = 'unlocked') then
    raise exception 'ERR_NOT_FOUND';
  end if;
  if p_result is null then
    delete from public.parent_contact_feedback where request_id = p_request_id and teacher_id = tid;
  else
    insert into public.parent_contact_feedback(request_id, teacher_id, result) values (p_request_id, tid, p_result)
    on conflict (request_id, teacher_id) do update set result = excluded.result, updated_at = now();
  end if;
end $$;
revoke all on function public.set_contact_feedback(bigint, text) from public, anon;
grant execute on function public.set_contact_feedback(bigint, text) to authenticated;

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
  WHERE ((status = 'open'::text) AND public.is_approved_teacher() AND (user_id IS DISTINCT FROM auth.uid()));

create or replace view public.my_applications as
 SELECT a.id AS application_id, a.status AS application_status, a.created_at AS applied_at,
    r.id AS request_id, r.level, r.subject, r.city, r.district, r.mode, r.budget, r.frequency, r.start_date, r.start_asap, r.public_note,
    r.status AS request_status, r.created_at AS request_created_at,
        CASE
            WHEN (a.status <> 'active'::text) THEN 'none'::text
            WHEN (EXISTS ( SELECT 1 FROM public.tutoring_selections s
              WHERE ((s.request_id = a.request_id) AND (s.teacher_id = a.teacher_id) AND (s.status = 'active'::text)))) THEN 'selected'::text
            WHEN (EXISTS ( SELECT 1 FROM public.tutoring_selections s
              WHERE ((s.request_id = a.request_id) AND (s.status = 'active'::text)))) THEN 'other_selected'::text
            WHEN (( SELECT s.cancel_reason FROM public.tutoring_selections s
              WHERE ((s.request_id = a.request_id) AND (s.teacher_id = a.teacher_id) AND (s.status = 'cancelled'::text))
              ORDER BY s.cancelled_at DESC, s.id DESC LIMIT 1) = ANY (ARRAY['parent_cancelled'::text, 'parent_changed'::text])) THEN 'cancelled'::text
            ELSE 'none'::text
        END AS selection_state,
    ( SELECT s.created_at FROM public.tutoring_selections s
          WHERE ((s.request_id = a.request_id) AND (s.teacher_id = a.teacher_id) AND (s.status = 'active'::text))) AS selected_at,
    u.unlocked_at, u.unlock_fee, u.currency, a.source, u.teacher_closed_at,
    (SELECT f.result FROM public.parent_contact_feedback f WHERE f.request_id = a.request_id AND f.teacher_id = a.teacher_id) AS contact_feedback,
    date_trunc('month', (SELECT au.created_at FROM auth.users au WHERE au.id = r.user_id)) AS parent_since,
    (SELECT count(DISTINCT x.request_id) FROM public.request_unlocks x JOIN public.tutoring_requests r2 ON r2.id = x.request_id
       WHERE r2.user_id = r.user_id AND x.status = 'unlocked')::integer AS parent_matches,
    (SELECT count(*) FROM public.parent_contact_feedback f JOIN public.tutoring_requests r2 ON r2.id = f.request_id
       WHERE r2.user_id = r.user_id AND f.result = 'ok')::integer AS parent_fb_ok,
    (SELECT count(*) FROM public.parent_contact_feedback f JOIN public.tutoring_requests r2 ON r2.id = f.request_id
       WHERE r2.user_id = r.user_id AND f.result = 'unreachable')::integer AS parent_fb_bad
   FROM (((public.tutoring_applications a
     JOIN public.teachers t ON ((t.id = a.teacher_id)))
     JOIN public.tutoring_requests r ON ((r.id = a.request_id)))
     LEFT JOIN public.request_unlocks u ON (((u.request_id = a.request_id) AND (u.teacher_id = a.teacher_id) AND (u.status = 'unlocked'::text))))
  WHERE (t.user_id = auth.uid());
