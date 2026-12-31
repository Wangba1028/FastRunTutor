-- 上課時段多一個選項「時間可討論」；原本四個選項照舊
alter table public.teachers drop constraint if exists teachers_slots_check;
alter table public.teachers add constraint teachers_slots_check
  check (slots <@ array['平日白天','平日晚上','週六','週日','時間可討論']);
