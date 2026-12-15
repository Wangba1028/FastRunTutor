-- 家長聯絡資料檢查（只收手機、擋明顯亂填）；只在發布新需求時檢查，不影響舊資料。規則與前端 Validate.parentPhone/parentName/parentEmail 相同
create or replace function public.parent_contact_error(p_name text, p_phone text, p_email text)
returns text language plpgsql immutable set search_path to '' as $$
declare d text := regexp_replace(coalesce(p_phone,''), '[ -]', '', 'g'); t text; n text := btrim(coalesce(p_name,''));
begin
  if coalesce(p_phone,'') !~ '^[0-9 -]+$' or d !~ '^09[0-9]{8}$' then return 'ERR_PHONE'; end if;
  t := substr(d, 3);
  if t ~ '^(.)\1{7}$' or t ~ '^(..)\1{3}$' or t ~ '^(....)\1$'
     or position(t in '0123456789') > 0 or position(t in '9876543210') > 0 then return 'ERR_PHONE'; end if;
  if n ~ '^[0-9[:space:][:punct:]]+$' or n ~ '^(.)\1*$'
     or lower(n) ~ '^(test|testing|測試|無|不告訴你|abc|xxx|asd|qwe|none|n/?a|家長|我)$' then return 'ERR_NAME'; end if;
  if btrim(coalesce(p_email,'')) ~* '@(example|test|test123|abc)\.(com|net|org)$' then return 'ERR_EMAIL'; end if;
  return null;
end $$;
