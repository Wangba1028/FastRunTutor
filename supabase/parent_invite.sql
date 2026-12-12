-- 家長主動邀請老師（聯絡老師）
-- 規則：邀請＝直接選擇這位老師（每筆需求同時只能選一位）；老師可解鎖或婉拒（婉拒＝取消接單）
-- 目前選擇的老師超過 3 天未解鎖、已解鎖、或已婉拒，家長才可以改邀別人；每位家長 24 小時內最多邀請 5 次；示範老師不開放
-- 邀請不佔老師每週 10 次的接單次數

-- 1. 接單紀錄記下來源：teacher＝老師自己接公告；parent_invite＝家長主動邀請
alter table public.tutoring_applications add column if not exists source text not null default 'teacher';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'tutoring_applications_source_check') then
    alter table public.tutoring_applications add constraint tutoring_applications_source_check check (source in ('teacher', 'parent_invite'));
  end if;
end $$;

-- 2. 家長邀請老師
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
  end if; -- 老師原本就接了這筆公告：保留 source = teacher，直接選擇
  insert into public.tutoring_selections (request_id, teacher_id) values (p_request_id, p_teacher_id) returning id into sel;
  return sel;
exception when unique_violation then raise exception 'ERR_ALREADY_SELECTED';
end $function$;
revoke execute on function public.invite_teacher(bigint, bigint) from public, anon;
grant execute on function public.invite_teacher(bigint, bigint) to authenticated;

-- 3. 檢視表加上 source 欄位（原本的欄位與條件不變，只在最後加一欄）
create or replace view public.my_applications as
SELECT a.id AS application_id, a.status AS application_status, a.created_at AS applied_at, r.id AS request_id, r.level, r.subject, r.city, r.district, r.mode, r.budget, r.frequency, r.start_date, r.start_asap, r.public_note, r.status AS request_status, r.created_at AS request_created_at,
  CASE WHEN (a.status <> 'active'::text) THEN 'none'::text
    WHEN (EXISTS ( SELECT 1 FROM public.tutoring_selections s WHERE ((s.request_id = a.request_id) AND (s.teacher_id = a.teacher_id) AND (s.status = 'active'::text)))) THEN 'selected'::text
    WHEN (EXISTS ( SELECT 1 FROM public.tutoring_selections s WHERE ((s.request_id = a.request_id) AND (s.status = 'active'::text)))) THEN 'other_selected'::text
    WHEN (( SELECT s.cancel_reason FROM public.tutoring_selections s WHERE ((s.request_id = a.request_id) AND (s.teacher_id = a.teacher_id) AND (s.status = 'cancelled'::text)) ORDER BY s.cancelled_at DESC, s.id DESC LIMIT 1) = ANY (ARRAY['parent_cancelled'::text, 'parent_changed'::text])) THEN 'cancelled'::text
    ELSE 'none'::text END AS selection_state,
  ( SELECT s.created_at FROM public.tutoring_selections s WHERE ((s.request_id = a.request_id) AND (s.teacher_id = a.teacher_id) AND (s.status = 'active'::text))) AS selected_at,
  u.unlocked_at, u.unlock_fee, u.currency,
  a.source
FROM (((public.tutoring_applications a JOIN public.teachers t ON ((t.id = a.teacher_id))) JOIN public.tutoring_requests r ON ((r.id = a.request_id)))
  LEFT JOIN public.request_unlocks u ON (((u.request_id = a.request_id) AND (u.teacher_id = a.teacher_id) AND (u.status = 'unlocked'::text))))
WHERE (t.user_id = auth.uid());

create or replace view public.request_applicants as
SELECT a.request_id, a.id AS application_id, a.created_at AS applied_at, t.id AS teacher_id, t.name, t.photo_url, t.university, t.dept, t.grade, t.rate, t.subjects, t.levels, t.districts, t.exp,
  COALESCE(rv.rating, (0)::numeric) AS rating, COALESCE(rv.review_count, 0) AS review_count,
  (EXISTS ( SELECT 1 FROM public.tutoring_selections s WHERE ((s.request_id = a.request_id) AND (s.teacher_id = a.teacher_id) AND (s.status = 'active'::text)))) AS selected,
  (EXISTS ( SELECT 1 FROM public.request_unlocks u WHERE ((u.request_id = a.request_id) AND (u.teacher_id = a.teacher_id) AND (u.status = 'unlocked'::text)))) AS unlocked,
  t.avatar_url,
  a.source
FROM ((public.tutoring_applications a JOIN public.teachers t ON ((t.id = a.teacher_id)))
  LEFT JOIN LATERAL ( SELECT round(avg(x.overall), 1) AS rating, (count(*))::integer AS review_count FROM public.teacher_reviews x WHERE ((x.teacher_id = t.id) AND (x.status = 'visible'::text))) rv ON (true))
WHERE ((a.status = 'active'::text) AND (t.status = 'approved'::text) AND public.owns_request(a.request_id));
