-- ⚠️ SOLO PARA POSTGRES LOCAL DE PRUEBAS. NO ejecutar en Supabase (crea roles y esquemas que Supabase ya tiene).
-- Stub mínimo de Supabase para pruebas locales
do $$ begin if not exists (select 1 from pg_roles where rolname=$q$anon$q$) then create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; end if; end $$;
create schema auth;
create table auth.users(id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
create schema storage;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'),1)-1] $$;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to anon, authenticated;
grant execute on function storage.foldername(text) to anon, authenticated;
-- helper de pruebas
create schema t;
create function t.expect_error(p_sql text, p_pattern text) returns text language plpgsql as $$
begin
  execute p_sql;
  raise exception 'FALLO: se esperaba error "%" en: %', p_pattern, p_sql;
exception when others then
  if sqlerrm like 'FALLO:%' then raise; end if;
  if sqlerrm !~* p_pattern then
    raise exception 'FALLO: error distinto. Esperado "%", obtenido "%"', p_pattern, sqlerrm;
  end if;
  return 'OK error: ' || sqlerrm;
end $$;
create function t.ok(p_cond boolean, p_msg text) returns text language plpgsql as $$
begin
  if not coalesce(p_cond,false) then raise exception 'FALLO: %', p_msg; end if;
  return 'OK: ' || p_msg;
end $$;
grant usage on schema t to anon, authenticated;
grant execute on all functions in schema t to anon, authenticated;
