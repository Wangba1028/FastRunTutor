-- 老師用邀請碼加入：invite_view（看介紹，不用登入）、invite_decline（不需要）、invite_join（送出登記後呼叫，內容沒改就直接公開）
-- 另外更新 admin_invite_save（可以留給老師自己填時薪）、invite_purge
create table if not exists public.teacher_invite_miss(at timestamptz not null default now());
alter table public.teacher_invite_miss enable row level security;
revoke all on public.teacher_invite_miss from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_invite_save(p_id bigint, p_data jsonb, p_group text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare f text; c text; i public.teacher_invites; ab constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; b bytea; n integer; k record;
begin
  if not public.is_admin() then raise exception 'ERR_FORBIDDEN'; end if;
  perform public.invite_purge();
  if btrim(coalesce(p_data->>'name','')) = '' or btrim(coalesce(p_data->>'university','')) = '' or char_length(coalesce(p_data->>'intro','')) not between 20 and 2000
     or coalesce(p_data->>'grade','') not in ('現役學生','社會人士') or char_length(coalesce(p_data->>'scores','')) > 2000 or char_length(coalesce(p_data->>'gsat','')) > 40
     or coalesce(p_data->>'cap_score','') not in ('','5A 以上','4A 以上','不提供')
     or jsonb_typeof(p_data->'subjects') is distinct from 'array' or (jsonb_array_length(p_data->'subjects') = 0 and coalesce(p_data->>'subjects_later','') <> 'true')
     or jsonb_typeof(p_data->'districts') is distinct from 'array' or (jsonb_array_length(p_data->'districts') = 0 and coalesce(p_data->>'districts_later','') <> 'true')
     or jsonb_typeof(p_data->'slots') is distinct from 'array' or jsonb_array_length(p_data->'slots') = 0
     or jsonb_typeof(p_data->'rates') is distinct from 'object'
     or (p_data->'rates' = '{}'::jsonb and coalesce(p_data->>'rate_later','') <> 'true') then raise exception 'ERR_INVITE_DATA'; end if;
  for k in select x.key, x.value from jsonb_each_text(p_data->'rates') x loop
    if k.key not in ('國小','國中','高中') or k.value !~ '^[1-9][0-9]{2,3}$' then raise exception 'ERR_INVITE_DATA'; end if;
  end loop;
  f := public.invite_fp(p_data->>'name', p_data->>'university');
  if exists (select 1 from public.teacher_invite_log where fp = f and result = 'declined') then raise exception 'ERR_INVITE_DECLINED'; end if;
  if exists (select 1 from public.teacher_invites where fp = f and id is distinct from p_id) then raise exception 'ERR_INVITE_DUP'; end if;
  if p_id is not null then
    update public.teacher_invites set data = p_data, fp = f, group_name = left(btrim(coalesce(p_group,'')), 60) where id = p_id returning * into i;
    if not found then raise exception 'ERR_INVITE_GONE'; end if;
    return public.invite_row(i);
  end if;
  loop
    c := ''; b := extensions.gen_random_bytes(24);
    for n in 0..23 loop
      if char_length(c) < 6 and get_byte(b, n) < 248 then c := c || substr(ab, get_byte(b, n) % 31 + 1, 1); end if;
    end loop;
    exit when char_length(c) = 6 and not exists (select 1 from public.teacher_invites where code = c);
  end loop;
  insert into public.teacher_invites(code, fp, data, group_name, created_by) values (c, f, p_data, left(btrim(coalesce(p_group,'')), 60), auth.uid()) returning * into i;
  return public.invite_row(i);
end $function$
;

CREATE OR REPLACE FUNCTION public.invite_decline(p_code text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare i public.teacher_invites; c text := upper(regexp_replace(coalesce(p_code,''), '[^A-Za-z0-9]', '', 'g'));
begin
  if (select count(*) from public.teacher_invite_miss where at > now() - interval '1 hour') >= 300 then return false; end if;
  delete from public.teacher_invites where code = c returning * into i;
  if not found then insert into public.teacher_invite_miss default values; return false; end if;
  insert into public.teacher_invite_log(fp, sent_at, result, result_at) values (i.fp, coalesce(i.sent_at, now()), 'declined', now())
    on conflict (fp) do update set result = 'declined', result_at = now();
  return true;
end $function$
;

CREATE OR REPLACE FUNCTION public.invite_join(p_code text, p_teacher_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare i public.teacher_invites; t public.teachers; u uuid := auth.uid(); same boolean; cl text; k text;
begin
  if u is null then raise exception 'ERR_AUTH'; end if;
  select * into t from public.teachers where id = p_teacher_id and user_id = u for update;
  if not found then raise exception 'ERR_NOT_FOUND'; end if;
  select * into i from public.teacher_invites where code = upper(btrim(coalesce(p_code,''))) and expires_at > now() for update;
  if not found then return jsonb_build_object('kind','none','approved',false); end if;
  same := t.status = 'pending' and t.dept = '' and t.exp = '' and t.philosophy = '' and t.awards = '' and t.features = '';
  foreach k in array array['name','university','grade','high_school','cap_score','gsat','scores','intro'] loop
    same := same and regexp_replace(coalesce(to_jsonb(t)->>k,''), '\s', '', 'g') = regexp_replace(coalesce(i.data->>k,''), '\s', '', 'g');
  end loop;
  if same then
    cl := current_setting('request.jwt.claims', true);   -- 老師本人不能改 status，這一步由系統代為通過
    perform set_config('request.jwt.claims', '', true); perform set_config('request.jwt.claim.sub', '', true);
    update public.teachers set status = 'approved', reviewed_at = now() where id = t.id;
    perform set_config('request.jwt.claims', coalesce(cl,''), true);
  end if;
  insert into public.teacher_invite_log(fp, sent_at, result, result_at) values (i.fp, coalesce(i.sent_at, now()), 'joined', now())
    on conflict (fp) do update set result = 'joined', result_at = now();
  delete from public.teacher_invites where id = i.id;
  return jsonb_build_object('kind','ok','approved',(select status = 'approved' from public.teachers where id = t.id));
end $function$
;

CREATE OR REPLACE FUNCTION public.invite_purge()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.teacher_invite_log l set result = 'expired', result_at = now()
    from public.teacher_invites i where i.fp = l.fp and i.expires_at <= now() and i.sent_at is not null and l.result = 'sent';
  delete from public.teacher_invites where expires_at <= now();
  delete from public.teacher_invite_miss where at < now() - interval '1 day';
end $function$
;

CREATE OR REPLACE FUNCTION public.invite_view(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare i public.teacher_invites; c text := upper(regexp_replace(coalesce(p_code,''), '[^A-Za-z0-9]', '', 'g'));
begin
  if (select count(*) from public.teacher_invite_miss where at > now() - interval '1 hour') >= 300 then return jsonb_build_object('kind','busy'); end if;
  select * into i from public.teacher_invites where code = c and expires_at > now();
  if not found then
    insert into public.teacher_invite_miss default values;
    return jsonb_build_object('kind','none');
  end if;
  return jsonb_build_object('kind','ok','code',i.code,'data',i.data,'expires_at',i.expires_at,
    'founder', exists (select 1 from public.founder_program where start_at <= now() and (end_at is null or end_at > now())));
end $function$
;

revoke all on function public.invite_view(text), public.invite_decline(text), public.invite_join(text,bigint), public.invite_purge() from public, anon, authenticated;
grant execute on function public.invite_view(text), public.invite_decline(text) to anon, authenticated;
grant execute on function public.invite_join(text,bigint) to authenticated;
