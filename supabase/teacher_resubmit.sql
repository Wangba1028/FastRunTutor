-- 2026-12-26 改善名單 流程2：未通過的老師按「改好了，重新送審」。已套用到正式資料庫。
alter table public.teachers add column if not exists resubmitted_at timestamptz;
create or replace function public.resubmit_my_teacher() returns void language plpgsql security definer set search_path to '' as $f$
declare uid uuid := auth.uid(); t public.teachers%rowtype;
begin
  if uid is null then raise exception 'ERR_AUTH'; end if;
  select * into t from public.teachers where user_id = uid for update;
  if not found then raise exception 'ERR_NOT_FOUND'; end if;
  if t.status = 'pending' then return; end if;   -- 剛才儲存時已經送出
  if t.status <> 'rejected' then raise exception 'ERR_NOT_REJECTED'; end if;
  perform set_config('app.resubmit', '1', true);
  update public.teachers set status = 'pending' where id = t.id;
  perform set_config('app.resubmit', '', true);
end $f$;
revoke all on function public.resubmit_my_teacher() from public, anon;
grant execute on function public.resubmit_my_teacher() to authenticated;
-- protect_teacher_columns() 小改：
-- 1. 老師自己不能改 resubmitted_at（新增時清空、更新時維持原值）
-- 2. 未通過時，介紹內容有改「或 app.resubmit = '1'」→ status = 'pending'、清掉退回原因、resubmitted_at = now()
