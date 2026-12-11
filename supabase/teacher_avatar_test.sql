-- 教師大頭照權限測試：每項測試都在子交易裡執行，最後一律復原，不會留下任何資料
create temp table if not exists avatar_test (no int, item text, expect text, result text);
truncate avatar_test;
do $$
declare u1 uuid; u2 uuid; t1 bigint; st_before text; st_after text; n int; msg text;
begin
  select user_id, id, status into u1, t1, st_before from public.teachers where user_id is not null and status = 'approved' order by id limit 1;
  select user_id into u2 from public.teachers where user_id is not null and user_id <> u1 order by id limit 1;
  if u2 is null then u2 := gen_random_uuid(); end if;

  -- 1 未登入上傳
  begin
    perform set_config('role','anon',true);
    insert into storage.objects (bucket_id, name) values ('teacher-photos', u1::text || '/t1.webp');
    raise exception 'OK';
  exception when others then msg := sqlerrm; insert into avatar_test values (1,'未登入上傳照片','拒絕',msg); end;

  -- 2 老師上傳到自己的資料夾
  begin
    perform set_config('role','authenticated',true);
    perform set_config('request.jwt.claims', json_build_object('sub',u1,'role','authenticated')::text, true);
    insert into storage.objects (bucket_id, name, owner_id) values ('teacher-photos', u1::text || '/t2.webp', u1::text);
    raise exception 'OK';
  exception when others then msg := sqlerrm; insert into avatar_test values (2,'上傳到自己的資料夾','OK',msg); end;

  -- 3 老師上傳到別人的資料夾
  begin
    perform set_config('role','authenticated',true);
    perform set_config('request.jwt.claims', json_build_object('sub',u1,'role','authenticated')::text, true);
    insert into storage.objects (bucket_id, name, owner_id) values ('teacher-photos', u2::text || '/t3.webp', u1::text);
    raise exception 'OK';
  exception when others then msg := sqlerrm; insert into avatar_test values (3,'上傳到別人的資料夾','拒絕',msg); end;

  -- 4 把 avatar_url 設成別人的路徑
  begin
    perform set_config('role','authenticated',true);
    perform set_config('request.jwt.claims', json_build_object('sub',u1,'role','authenticated')::text, true);
    update public.teachers set avatar_url = u2::text || '/avatar-1.webp' where user_id = u1;
    raise exception 'OK';
  exception when others then msg := sqlerrm; insert into avatar_test values (4,'avatar_url 設成別人的路徑','ERR_AVATAR_PATH',msg); end;

  -- 5 設定自己的照片，審核狀態不變
  begin
    perform set_config('role','authenticated',true);
    perform set_config('request.jwt.claims', json_build_object('sub',u1,'role','authenticated')::text, true);
    update public.teachers set avatar_url = u1::text || '/avatar-1.webp' where user_id = u1;
    select status into st_after from public.teachers where user_id = u1;
    raise exception 'OK';
  exception when others then msg := sqlerrm; insert into avatar_test values (5,'設定自己的照片（審核狀態 '||st_before||' → '||coalesce(st_after,'?')||'）','OK，狀態不變',msg); end;

  -- 6 修改別人的 avatar_url
  begin
    perform set_config('role','authenticated',true);
    perform set_config('request.jwt.claims', json_build_object('sub',u1,'role','authenticated')::text, true);
    update public.teachers set avatar_url = u1::text || '/avatar-1.webp' where user_id = u2;
    get diagnostics n = row_count;
    raise exception 'OK rows=%', n;
  exception when others then msg := sqlerrm; insert into avatar_test values (6,'修改別人的 avatar_url','rows=0',msg); end;

  -- 7 刪除別人資料夾的檔案
  begin
    insert into storage.objects (bucket_id, name) values ('teacher-photos', u2::text || '/victim.webp');
    perform set_config('role','authenticated',true);
    perform set_config('request.jwt.claims', json_build_object('sub',u1,'role','authenticated')::text, true);
    delete from storage.objects where bucket_id = 'teacher-photos' and name = u2::text || '/victim.webp';
    get diagnostics n = row_count;
    raise exception 'OK rows=%', n;
  exception when others then msg := sqlerrm; insert into avatar_test values (7,'刪除別人資料夾的檔案','rows=0 或拒絕',msg); end;

  -- 8 未登入讀取公開履歷的 avatar_url 欄位
  begin
    perform set_config('role','anon',true);
    select count(*) into n from public.teachers_public where avatar_url is null or avatar_url is not null;
    raise exception 'OK rows=%', n;
  exception when others then msg := sqlerrm; insert into avatar_test values (8,'未登入讀取公開履歷','OK rows>0',msg); end;
end $$;
select no, item, expect, result from avatar_test order by no;
