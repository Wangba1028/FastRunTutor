-- 會考成績簡化成三個選項：5A 以上、4A 以上、不提供（空白＝沒填）
alter table public.teachers drop constraint if exists teachers_cap_score_check;
update public.teachers set cap_score='5A 以上' where cap_score in ('5A++','5A+','5A');
alter table public.teachers add constraint teachers_cap_score_check
  check (cap_score = any (array['','5A 以上','4A 以上','不提供']));
