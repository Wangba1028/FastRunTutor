-- 檢舉通知信（2026-12-25）：寄給管理者，第一優先、馬上寄，每天保留 10 封額度。套用順序：email_notifications.sql → teacher_consents_reports.sql → 本檔
-- 寄信順序：report → teacher_selected → 其他。信裡不放檢舉人與詳細經過，只在後台看
alter table public.email_settings add column if not exists admin_to text not null default 'mailkuangpolu@gmail.com', add column if not exists reserve_report integer not null default 10;
alter table public.email_outbox add column if not exists report_id bigint references public.reports(id) on delete cascade;
alter table public.email_outbox alter column request_id drop not null;
alter table public.email_outbox drop constraint if exists email_outbox_kind_check, drop constraint if exists email_outbox_target_check;
alter table public.email_outbox add constraint email_outbox_kind_check check (kind in ('report','teacher_selected','parent_interest','parent_reselect')),
  add constraint email_outbox_target_check check (case when kind = 'report' then report_id is not null else request_id is not null end);
create or replace function public.email_on_report() returns trigger language plpgsql security definer set search_path to '' as $f$
begin
  if coalesce((select mode from public.email_settings where id = 1), 'off') <> 'off' then
    insert into public.email_outbox(kind, report_id) values ('report', new.id);
    perform public.email_kick();   -- 不等 5 分鐘排程，馬上寄
  end if;
  return new;
exception when others then return new;   -- 寄信出錯不能影響檢舉
end $f$;
revoke all on function public.email_on_report() from public, anon, authenticated;
create or replace trigger report_email after insert on public.reports for each row execute function public.email_on_report();
-- 以下四個既有函式改成支援檢舉信（用取代的方式改，其他行為不變）
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.email_skip_reason(public.email_outbox)'::regprocedure);
  if position('o.kind = ''report''' in d) = 0 then
    execute replace(d, E'begin\n  select status into rs', E'begin\n  if o.kind = ''report'' then return (select case when x.status <> ''pending'' then ''檢舉已處理'' end from public.reports x where x.id = o.report_id); end if;\n  select status into rs');
  end if;
  d := pg_get_functiondef('public.email_claim(integer)'::regprocedure);
  if position('reserve_report' in d) = 0 then
    d := replace(d, 'order by (kind = ''teacher_selected'') desc', 'order by (kind = ''report'') desc, (kind = ''teacher_selected'') desc');
    d := replace(d, 'or (o.kind <> ''teacher_selected'' and used >= s.daily_cap - s.reserve_teacher)',
      'or (o.kind <> ''report'' and used >= s.daily_cap - s.reserve_report) or (o.kind not in (''report'',''teacher_selected'') and used >= s.daily_cap - s.reserve_report - s.reserve_teacher)');
    d := replace(d, E'    if o.kind = ''teacher_selected'' then\n', E'    if o.kind = ''report'' then\n      dest := s.admin_to;\n    elsif o.kind = ''teacher_selected'' then\n');
    d := replace(d, '    return next (select jsonb_build_object(''id''', $x$    if o.kind = 'report' then
      return next (select jsonb_build_object('id', o.id, 'kind', o.kind, 'to', case when s.mode = 'test' then s.test_to else dest end, 'test', s.mode = 'test',
        'direction', x.direction, 'reason', x.reason, 'case_no', q.case_no, 'teacher_name', case when x.direction = 'p2t' then x.target_name end,
        'reporters', (select count(distinct y.reporter_id) from public.reports y where y.status <> 'invalid' and y.direction = x.direction and y.target_user_id = x.target_user_id))
        from public.reports x left join public.tutoring_requests q on q.id = x.request_id where x.id = o.report_id);
      continue;
    end if;
    return next (select jsonb_build_object('id'$x$);
    execute d;
  end if;
  d := pg_get_functiondef('public.admin_email_overview()'::regprocedure);
  if position('''report''' in d) = 0 then
    execute replace(d, 'case when o.kind = ''teacher_selected''', 'case when o.kind = ''report'' then exists (select 1 from public.reports z where z.id = o.report_id and z.status <> ''pending'') when o.kind = ''teacher_selected''');
  end if;
  d := pg_get_functiondef('public.admin_list_emails(integer)'::regprocedure);
  if position('''report''' in d) = 0 then
    d := replace(d, 'case when o.kind = ''teacher_selected''', 'case when o.kind = ''report'' then w.status <> ''pending'' when o.kind = ''teacher_selected''');
    d := replace(d, 'o join public.tutoring_requests r on r.id = o.request_id', 'o left join public.reports w on w.id = o.report_id left join public.tutoring_requests r on r.id = coalesce(o.request_id, w.request_id)');
    d := replace(d, '''teacher_name'', t.name,', '''teacher_name'', t.name, ''report_dir'', w.direction, ''report_reason'', w.reason, ''report_target'', w.target_name,');
    execute d;
  end if;
end $do$;
