-- 權限收緊（2026-12-27，已套用）
-- 1 老師登記：created_at 由 protect_teacher_columns() 填 now()；teachers.id 改成 generated always，不能自己指定
--   （管理或測試要指定 id 時，用 insert ... overriding system value）
-- 2 teacher_student_reviews：拿掉老師本人直接新增、刪除；只能用 teacher_review_parent_class()
-- 3 teacher_reviews：拿掉家長本人刪除；只能用 parent_review_match()
-- 4 storage teacher-photos：只有本人和管理者能列出檔案，公開網址照常可看
-- 5 收掉 anon／authenticated 的 truncate、references、trigger，以及直接呼叫觸發函式的權限
drop policy if exists tsr_owner_insert on public.teacher_student_reviews;
drop policy if exists tsr_owner_delete on public.teacher_student_reviews;
drop policy if exists treviews_self_delete on public.teacher_reviews;
drop policy if exists tphotos_read on storage.objects;
drop policy if exists tphotos_read_own on storage.objects;
create policy tphotos_read_own on storage.objects for select to authenticated
  using (bucket_id = 'teacher-photos' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_admin()));
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
