-- 教師大頭照：teachers.avatar_url 只存 Storage 路徑（例如 使用者ID/avatar-1700000000000.webp），圖片放在 teacher-photos Bucket
-- 可重複執行；不會刪除或改動既有資料

-- 1. 新欄位
alter table public.teachers add column if not exists avatar_url text;

-- 2. Bucket：已存在則只更新設定（公開讀取、JPG/PNG/WebP、單張 2MB）
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('teacher-photos', 'teacher-photos', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'];

-- 3. Storage 權限：任何人可讀；登入者只能在「自己的使用者ID/」資料夾新增、修改、刪除
drop policy if exists tphotos_read on storage.objects;
drop policy if exists tphotos_insert on storage.objects;
drop policy if exists tphotos_update on storage.objects;
drop policy if exists tphotos_delete on storage.objects;
create policy tphotos_read on storage.objects for select
  using (bucket_id = 'teacher-photos');
create policy tphotos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'teacher-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy tphotos_update on storage.objects for update to authenticated
  using (bucket_id = 'teacher-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'teacher-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy tphotos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'teacher-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 4. 老師只能把 avatar_url 設成自己資料夾裡的檔案（管理者不受限）；更換照片不需要重新審核
create or replace function public.check_teacher_avatar() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.avatar_url is not null
     and (tg_op = 'INSERT' or new.avatar_url is distinct from old.avatar_url)
     and auth.uid() is not null and not public.is_admin()
     and (new.avatar_url !~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]{1,100}$') or new.avatar_url like '%..%') then
    raise exception 'ERR_AVATAR_PATH';
  end if;
  return new;
end $$;
drop trigger if exists teachers_check_avatar on public.teachers;
create trigger teachers_check_avatar before insert or update of avatar_url on public.teachers
  for each row execute function public.check_teacher_avatar();

-- 5. 公開履歷與家長看的接單老師名單加上 avatar_url（加在最後，既有欄位不變）
create or replace view public.teachers_public as
SELECT t.id, t.name, t.gender, t.university, t.dept, t.grade, t.exp, t.intro, t.philosophy, t.levels, t.subjects, t.city, t.districts, t.rate, t.photo_url, t.is_demo, t.created_at, COALESCE(r.rating, (0)::numeric) AS rating, COALESCE(r.review_count, 0) AS review_count, COALESCE(r.reviews, '[]'::jsonb) AS reviews, t.avatar_url
FROM (public.teachers t LEFT JOIN LATERAL ( SELECT round(avg(x.overall), 1) AS rating, (count(*))::integer AS review_count, jsonb_agg(jsonb_build_object('from', x.reviewer_label, 'scores', jsonb_build_object('教學態度', x.score_attitude, '教學能力', x.score_ability, '準時程度', x.score_punctual, '溝通能力', x.score_comm), 'overall', x.overall, 'text', x.comment) ORDER BY x.created_at DESC, x.id DESC) AS reviews FROM public.teacher_reviews x WHERE ((x.teacher_id = t.id) AND (x.status = 'visible'::text))) r ON (true))
WHERE (t.status = 'approved'::text);

create or replace view public.request_applicants as
SELECT a.request_id, a.id AS application_id, a.created_at AS applied_at, t.id AS teacher_id, t.name, t.photo_url, t.university, t.dept, t.grade, t.rate, t.subjects, t.levels, t.districts, t.exp, COALESCE(rv.rating, (0)::numeric) AS rating, COALESCE(rv.review_count, 0) AS review_count, (EXISTS ( SELECT 1 FROM public.tutoring_selections s WHERE ((s.request_id = a.request_id) AND (s.teacher_id = a.teacher_id) AND (s.status = 'active'::text)))) AS selected, (EXISTS ( SELECT 1 FROM public.request_unlocks u WHERE ((u.request_id = a.request_id) AND (u.teacher_id = a.teacher_id) AND (u.status = 'unlocked'::text)))) AS unlocked, t.avatar_url
FROM ((public.tutoring_applications a JOIN public.teachers t ON ((t.id = a.teacher_id))) LEFT JOIN LATERAL ( SELECT round(avg(x.overall), 1) AS rating, (count(*))::integer AS review_count FROM public.teacher_reviews x WHERE ((x.teacher_id = t.id) AND (x.status = 'visible'::text))) rv ON (true))
WHERE ((a.status = 'active'::text) AND (t.status = 'approved'::text) AND public.owns_request(a.request_id));
