-- 學測成績字數上限由 20 放寬到 40（寫滿 5 科才放得下）
alter table public.teachers drop constraint if exists teachers_gsat_check;
alter table public.teachers add constraint teachers_gsat_check check (char_length(gsat) <= 40);
