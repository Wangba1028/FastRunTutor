-- 老師履歷的其他照片（最多 3 張，先公開，管理者可刪除）。檔案放在 teacher-photos Bucket，teachers.photos 只存路徑
begin;
alter table public.teachers add column if not exists photos text[] not null default '{}';
alter table public.teachers drop constraint if exists teachers_photos_check;
alter table public.teachers add constraint teachers_photos_check check (cardinality(photos) <= 3 and array_position(photos, null) is null);
-- 老師只能新增自己資料夾裡的檔案；原本就有的可以保留；管理者不受限
create or replace function public.check_teacher_photos() returns trigger language plpgsql security definer set search_path to '' as $f$
declare p text; before text[] := '{}';
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'UPDATE' then before := old.photos; end if;
  foreach p in array new.photos loop
    if not (p = any(before)) and (p !~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]{1,100}$') or p like '%..%') then
      raise exception 'ERR_AVATAR_PATH';
    end if;
  end loop;
  return new;
end $f$;
revoke all on function public.check_teacher_photos() from public, anon, authenticated;
drop trigger if exists teachers_check_photos on public.teachers;
create trigger teachers_check_photos before insert or update of photos on public.teachers for each row execute function public.check_teacher_photos();
drop policy if exists tphotos_admin_delete on storage.objects;
create policy tphotos_admin_delete on storage.objects for delete to authenticated using (bucket_id = 'teacher-photos' and public.is_admin());
-- teachers_public 最後加上 photos（其他欄位不變）
do $d$ declare v text; begin
  v := pg_get_viewdef('public.teachers_public'::regclass, true);
  if position('t.photos' in v) = 0 then
    v := replace(v, 'is_founder(t.id) AS is_founder', 'is_founder(t.id) AS is_founder, t.photos');
    if position('t.photos' in v) = 0 then raise exception 'view not patched'; end if;
    execute 'create or replace view public.teachers_public with (security_invoker=false) as ' || v;
  end if;
end $d$;
commit;
