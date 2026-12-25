-- 新登記老師必須先有目前版本的同意紀錄（畫面上線後才套用）
create or replace function public.require_teacher_consent() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if auth.uid() is not null and not public.is_admin() and not exists (
    select 1 from public.teacher_consents c where c.user_id = auth.uid() and c.version = public.teacher_consent_version()) then
    raise exception 'ERR_TCONSENT_ITEMS';
  end if;
  return new;
end $$;
revoke all on function public.require_teacher_consent() from public, anon, authenticated;
drop trigger if exists teachers_require_consent on public.teachers;
create trigger teachers_require_consent before insert on public.teachers for each row execute function public.require_teacher_consent();
