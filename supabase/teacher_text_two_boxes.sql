-- 老師介紹改成兩個大格子（2026-12-30）：成績與獎項 → scores；自我介紹 → intro（含教學經驗、理念、特色）
-- 舊欄位 awards／exp／philosophy／features 保留在資料表，但新表單不再使用
alter table public.teachers drop constraint if exists teachers_scores_check;
alter table public.teachers add constraint teachers_scores_check check (char_length(scores) <= 2000);
-- 已登記的老師：把分開寫的內容併進兩個大格子（合併後太長的不動）
with m as (
  select id,
    btrim(concat_ws(E'\n\n', nullif(scores, ''), case when awards <> '' then E'📌 獎項\n' || awards end)) as s,
    btrim(concat_ws(E'\n\n', nullif(intro, ''), case when exp <> '' then E'📌 教學經驗\n' || exp end,
      case when philosophy <> '' then E'📌 教學理念\n' || philosophy end, case when features <> '' then E'📌 教學特色\n' || features end)) as i
  from public.teachers where awards || exp || philosophy || features <> '')
update public.teachers t set scores = m.s, intro = m.i, awards = '', exp = '', philosophy = '', features = ''
from m where m.id = t.id and char_length(m.s) <= 2000 and char_length(m.i) <= 2000;
