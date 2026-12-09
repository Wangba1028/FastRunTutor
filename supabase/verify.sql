-- 檢查 SQL v2 是否建立成功。貼到 Supabase SQL Editor 執行，會得到一張結果表。
-- 預期：7 張表都顯示「RLS 開啟」；2 個 view；多條 policy；teachers 12、teacher_reviews 18。
select kind, name, detail from (
  select 1 as o, '資料表' as kind, tablename::text as name,
         case when rowsecurity then 'RLS 開啟 ✅' else 'RLS 未開啟 ❌' end as detail
    from pg_tables where schemaname = 'public'
  union all
  select 2, '檢視表', viewname::text, '' from pg_views where schemaname = 'public'
  union all
  select 3, '政策', (schemaname || '.' || tablename || ' / ' || policyname)::text, cmd::text
    from pg_policies where schemaname in ('public','storage')
  union all
  select 4, '數量', '教師（teachers）', count(*)::text from public.teachers
  union all
  select 4, '數量', '評價（teacher_reviews）', count(*)::text from public.teacher_reviews
  union all
  select 4, '數量', '管理者（admins）', count(*)::text from public.admins
  union all
  select 5, '欄位', 'teachers_public', string_agg(column_name::text, ', ' order by ordinal_position)
    from information_schema.columns where table_schema = 'public' and table_name = 'teachers_public'
  union all
  select 5, '欄位', 'teacher_reviews_public', string_agg(column_name::text, ', ' order by ordinal_position)
    from information_schema.columns where table_schema = 'public' and table_name = 'teacher_reviews_public'
) x order by o, name;
