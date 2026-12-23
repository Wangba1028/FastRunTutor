-- 每位家長可同時開放的需求上限：集中在 open_request_limit()（之後可依帳號回傳不同上限）
-- create_tutoring_request 改為 >= public.open_request_limit(uid)，錯誤訊息帶上限：ERR_LIMIT_OPEN:<n>
create or replace function public.open_request_limit(p_uid uuid)
returns integer language sql stable security definer set search_path to '' as $$ select 10 $$;
