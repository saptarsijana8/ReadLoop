-- ============================================================================
-- LOCAL TEST HARNESS ONLY (never run this on Supabase).
-- It recreates the tiny part of Supabase that the ReadLoop migration depends
-- on: the anon/authenticated/service_role roles, auth.users and auth.uid().
-- Use it to verify the migration, RLS and RPCs on a plain PostgreSQL database:
--
--   createdb readloop_test
--   psql -d readloop_test -f supabase/tests/00_local_supabase_stub.sql
--   psql -d readloop_test -f supabase/migrations/001_init.sql
--   psql -d readloop_test -f supabase/tests/01_rls_rpc_test.sql
-- ============================================================================

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end;
$$;

create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
