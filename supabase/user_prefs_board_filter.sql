-- 「找學生」記住的篩選條件，跟著帳號走（只有本人讀寫）
create table if not exists public.user_prefs(
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  board_filter jsonb,
  updated_at timestamptz not null default now(),
  constraint user_prefs_board_filter_size check (board_filter is null or pg_column_size(board_filter) < 2000)
);
alter table public.user_prefs enable row level security;
create policy user_prefs_own_select on public.user_prefs for select to authenticated using (user_id = (select auth.uid()));
create policy user_prefs_own_insert on public.user_prefs for insert to authenticated with check (user_id = (select auth.uid()));
create policy user_prefs_own_update on public.user_prefs for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy user_prefs_own_delete on public.user_prefs for delete to authenticated using (user_id = (select auth.uid()));
grant select, insert, update, delete on public.user_prefs to authenticated;
