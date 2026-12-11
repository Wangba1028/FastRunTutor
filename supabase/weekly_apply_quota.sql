-- 老師接單：每週（台灣時間週一 0 點重算）最多 10 次；取消接單不退還次數
create table if not exists public.application_log (
  id bigint generated always as identity primary key,
  teacher_id bigint not null references public.teachers(id) on delete cascade,
  request_id bigint not null,
  created_at timestamptz not null default now()
);
create index if not exists application_log_teacher_time on public.application_log (teacher_id, created_at);
alter table public.application_log enable row level security;
revoke all on table public.application_log from anon, authenticated;

-- 只在第一次執行時，把本週已有的接單補進紀錄
insert into public.application_log (teacher_id, request_id, created_at)
select teacher_id, request_id, created_at from public.tutoring_applications
where created_at >= (date_trunc('week', now() at time zone 'Asia/Taipei')) at time zone 'Asia/Taipei'
  and not exists (select 1 from public.application_log);

create or replace function public.apply_weekly_limit() returns int
language sql immutable set search_path = '' as $$ select 10 $$;

create or replace function public.apply_week_start() returns timestamptz
language sql stable set search_path = '' as $$
  select (date_trunc('week', now() at time zone 'Asia/Taipei')) at time zone 'Asia/Taipei'
$$;

create or replace function public.my_apply_quota()
returns table (weekly_limit int, used int, remaining int, resets_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); tid bigint; lim int := public.apply_weekly_limit(); n int;
begin
  if uid is null then raise exception 'ERR_AUTH'; end if;
  select t.id into tid from public.teachers t where t.user_id = uid;
  if tid is null then raise exception 'ERR_NOT_APPROVED'; end if;
  select count(*) into n from public.application_log l where l.teacher_id = tid and l.created_at >= public.apply_week_start();
  return query select lim, n, greatest(lim - n, 0), public.apply_week_start() + interval '7 days';
end $$;
revoke execute on function public.my_apply_quota() from public, anon;
grant execute on function public.my_apply_quota() to authenticated;

create or replace function public.apply_to_request(p_request_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $function$
declare uid uuid := auth.uid(); tid bigint; req public.tutoring_requests%rowtype; app_id bigint; app_st text;
begin
  if uid is null then raise exception 'ERR_AUTH'; end if;
  select id into tid from public.teachers where user_id = uid and status = 'approved' for update; -- 鎖住老師，避免同時送出超過上限
  if tid is null then raise exception 'ERR_NOT_APPROVED'; end if;
  select * into req from public.tutoring_requests where id = p_request_id for share;
  if not found then raise exception 'ERR_NOT_FOUND'; end if;
  if req.user_id is not distinct from uid then raise exception 'ERR_OWN_REQUEST'; end if;
  if req.status <> 'open' then raise exception 'ERR_CLOSED'; end if;
  select id, status into app_id, app_st from public.tutoring_applications where request_id = p_request_id and teacher_id = tid;
  if found and app_st = 'active' then raise exception 'ERR_ALREADY_APPLIED'; end if;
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
