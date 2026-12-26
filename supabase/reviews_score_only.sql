-- 2026-12-26：評價只公開分數；家長給老師的留言只有後台看得到（公開 view 的 text 一律給空字串，欄位保留以免舊頁面出錯）
do $$
declare d text; n text;
begin
  d:=pg_get_viewdef('public.teachers_public'::regclass);
  n:=replace(d,'''text'', x.comment','''text'', ''''::text');
  execute 'create or replace view public.teachers_public with (security_invoker=false) as '||n;
  d:=pg_get_viewdef('public.teacher_reviews_public'::regclass);
  n:=replace(d,'r.comment AS text','''''::text AS text');
  execute 'create or replace view public.teacher_reviews_public as '||n;
end $$;
