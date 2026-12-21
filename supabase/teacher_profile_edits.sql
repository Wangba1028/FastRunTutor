-- 已通過的老師修改履歷：另存成「修改申請」，公開版不變（家長照常看到、選擇不會被取消）
-- 管理者核准才換上公開版；退回時公開版不變，老師可繼續修改或放棄。
-- 第一次申請（從未通過）維持原本做法：整份送審。

create table if not exists public.teacher_profile_edits (
  teacher_id bigint primary key references public.teachers(id) on delete cascade,
  name text, university text, dept text, grade text, exp text, intro text, philosophy text, photo_url text,
  status text not null default 'pending' check (status in ('pending','rejected')),
  reject_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.teacher_profile_edits enable row level security;
revoke all on public.teacher_profile_edits from public, anon, authenticated;
grant select on public.teacher_profile_edits to authenticated;
drop policy if exists tpe_own_or_admin_read on public.teacher_profile_edits;
create policy tpe_own_or_admin_read on public.teacher_profile_edits for select to authenticated
  using (public.is_admin() or exists (select 1 from public.teachers t where t.id = teacher_id and t.user_id = auth.uid()));

-- 觸發器：已通過的老師改了需審核的欄位 → 存進修改申請，公開版欄位維持原值
create or replace function public.protect_teacher_columns()
 returns trigger language plpgsql security definer set search_path to '' as $function$
declare content_changed boolean;
begin
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' then
      new.status := 'pending'; new.is_demo := false;
      new.reject_reason := null; new.reviewed_by := null; new.reviewed_at := null;
    else
      content_changed :=
        (new.name, new.university, new.dept, new.grade, new.exp, new.intro, new.philosophy, new.photo_url)
        is distinct from
        (old.name, old.university, old.dept, old.grade, old.exp, old.intro, old.philosophy, old.photo_url);
      new.user_id := old.user_id; new.is_demo := old.is_demo; new.created_at := old.created_at;
      new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at;
      if content_changed and old.status = 'approved' then
        insert into public.teacher_profile_edits as e
          (teacher_id, name, university, dept, grade, exp, intro, philosophy, photo_url, status, reject_reason, updated_at)
        values (old.id, new.name, new.university, new.dept, new.grade, new.exp, new.intro, new.philosophy, new.photo_url, 'pending', null, now())
        on conflict (teacher_id) do update set
          name = excluded.name, university = excluded.university, dept = excluded.dept, grade = excluded.grade,
          exp = excluded.exp, intro = excluded.intro, philosophy = excluded.philosophy, photo_url = excluded.photo_url,
          status = 'pending', reject_reason = null, updated_at = now();
        new.name := old.name; new.university := old.university; new.dept := old.dept; new.grade := old.grade;
        new.exp := old.exp; new.intro := old.intro; new.philosophy := old.philosophy; new.photo_url := old.photo_url;
        new.status := old.status; new.reject_reason := old.reject_reason;
      elsif content_changed and old.status = 'rejected' then
        new.status := 'pending'; new.reject_reason := null;
      else
        new.status := old.status; new.reject_reason := old.reject_reason;
      end if;
    end if;
  elsif auth.uid() is not null and tg_op = 'UPDATE' and new.status is distinct from old.status then
    new.reviewed_by := auth.uid(); new.reviewed_at := now();
  end if;
  new.updated_at := now();
  return new;
end $function$;

-- 老師撤回／放棄自己的修改申請
create or replace function public.teacher_discard_profile_edit()
 returns void language plpgsql security definer set search_path to '' as $function$
declare tid bigint;
begin
  select id into tid from public.teachers where user_id = auth.uid();
  if tid is null then raise exception 'ERR_FORBIDDEN'; end if;
  delete from public.teacher_profile_edits where teacher_id = tid;
end $function$;
revoke execute on function public.teacher_discard_profile_edit() from public, anon;
grant execute on function public.teacher_discard_profile_edit() to authenticated;

-- 管理者審核修改申請：核准＝換上公開版；退回＝公開版不變、記下原因
alter table public.admin_actions drop constraint if exists admin_actions_action_check;
alter table public.admin_actions add constraint admin_actions_action_check
  check (action in ('approve','reject','suspend','restore','edit_approve','edit_reject'));

create or replace function public.admin_review_profile_edit(p_teacher_id bigint, p_approve boolean, p_reason text default '')
 returns text language plpgsql security definer set search_path to '' as $function$
declare e public.teacher_profile_edits; why text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  select * into e from public.teacher_profile_edits where teacher_id = p_teacher_id and status = 'pending' for update;
  if not found then raise exception 'ERR_NOT_FOUND'; end if;
  if char_length(why) > 200 then raise exception 'ERR_REASON_LONG'; end if;
  if p_approve then
    update public.teachers set name = e.name, university = e.university, dept = e.dept, grade = e.grade,
      exp = e.exp, intro = e.intro, philosophy = e.philosophy, photo_url = e.photo_url
     where id = p_teacher_id;
    delete from public.teacher_profile_edits where teacher_id = p_teacher_id;
    insert into public.admin_actions (teacher_id, action, from_status, to_status, reason)
    values (p_teacher_id, 'edit_approve', 'approved', 'approved', '');
    return 'approved';
  else
    if why = '' then raise exception 'ERR_REASON_REQUIRED'; end if;
    update public.teacher_profile_edits set status = 'rejected', reject_reason = why, updated_at = now() where teacher_id = p_teacher_id;
    insert into public.admin_actions (teacher_id, action, from_status, to_status, reason)
    values (p_teacher_id, 'edit_reject', 'approved', 'approved', why);
    return 'rejected';
  end if;
end $function$;
revoke execute on function public.admin_review_profile_edit(bigint, boolean, text) from public, anon;
grant execute on function public.admin_review_profile_edit(bigint, boolean, text) to authenticated;

-- 後台老師清單附上修改申請
create or replace function public.admin_list_teachers() returns setof jsonb
language plpgsql stable security definer set search_path = '' as $function$
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  return query
  select to_jsonb(t) || jsonb_build_object(
      'email', p.email,
      'phone', p.phone,
      'apply_count', (select count(*) from public.tutoring_applications a where a.teacher_id = t.id),
      'unlock_count', (select count(*) from public.request_unlocks u where u.teacher_id = t.id),
      'review_count', (select count(*) from public.teacher_reviews r where r.teacher_id = t.id),
      'last_action_at', (select max(x.created_at) from public.admin_actions x where x.teacher_id = t.id),
      'edit', (select to_jsonb(e) from public.teacher_profile_edits e where e.teacher_id = t.id))
  from public.teachers t
  left join public.teacher_private p on p.teacher_id = t.id
  order by t.id;
end $function$;
