-- 老師同意條文改版（拿掉 LINE ID）：要和 js/app.js 的 TCONSENT_VERSION 同時更新
create or replace function public.teacher_consent_version() returns text language sql immutable set search_path to '' as $$ select 't3-2026-12-30'::text $$;
