-- Minimal synthetic stand-in for the provider-managed Auth schema. This is
-- intentionally NOT a replica of Supabase Auth and must never be applied remotely.
create schema auth;
create table auth.users (
 id uuid primary key, email text unique, email_confirmed_at timestamptz,
 aud text, role text, created_at timestamptz, updated_at timestamptz
);
create table auth.identities (
 id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade,
 provider text not null
);
create function auth.uid() returns uuid language sql stable
 set search_path='' as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to anon,authenticated,service_role;
grant execute on function auth.uid() to anon,authenticated,service_role;
grant select on auth.users to service_role;
-- Simulate the managed service role's default public-table grants; app migrations
-- still enforce the explicit ACLs for anon/authenticated and private RPCs.
alter default privileges in schema public grant all on tables to service_role;
create schema supabase_migrations;
create table supabase_migrations.schema_migrations(version text primary key);
