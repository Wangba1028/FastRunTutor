-- 2026-12-26 改善名單 流程7：家長可修改聯絡資料（open／matched）。已套用到正式資料庫。
-- 還在談（目前被選）或媒合成功的老師看到新資料；已經不談的老師只看到不談當時的資料。
-- 表：request_contact_history（修改前的資料，沒有開放任何人直接讀）；tutoring_request_private.contact_updated_at
-- RPC：parent_update_contact(id,name,phone,email,line)：本人、open／matched、格式同發布、24 小時最多 10 次
--      admin_contact_history(id)：只有管理者
-- view my_unlocks：依 tutoring_selections 是否 active 決定給新資料或 history 第一筆（changed_at >= 最後一次 cancelled_at），多一欄 contact_updated_at
-- 重要：已刪除政策 reqpriv_unlocked_select，老師不能直接讀 tutoring_request_private，只能透過 my_unlocks
drop policy if exists reqpriv_unlocked_select on public.tutoring_request_private;
