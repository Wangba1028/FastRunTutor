-- 關掉舊的直接寫評價規則（只留 parent_review_match：媒合成功後每筆需求評一次）
drop policy if exists treviews_insert on public.teacher_reviews;
