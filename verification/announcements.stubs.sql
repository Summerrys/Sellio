-- Local stand-ins for what supabase/migrations/20261216200934_announcements.sql uses, for
-- verification/announcements.test.mjs (PGlite). Tables are cut to the columns it reads; functions
-- that exist in production are copied from it (17 Dec 2026): app.jwt_email, app.is_sellio_admin,
-- app.welcome_email_secret_ok and app.notification_push as it was before the migration. pg_net,
-- pg_cron and Vault are tables that note what was asked of them. Not for Supabase.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
create schema app;
create schema vault;
create schema net;
create schema cron;

create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

create table auth.users (
  id uuid primary key default gen_random_uuid(), email text, phone text, created_at timestamptz default now(),
  deleted_at timestamptz, is_anonymous boolean default false, banned_until timestamptz);

create function app.jwt_email() returns text language sql stable set search_path to '' as $$
  select nullif(lower(coalesce(auth.jwt() ->> 'email', '')), '')
$$;

create table app.alert_recipients (email text primary key);
create table public.super_admins (email text, is_active boolean);
create function app.sellio_admin_emails() returns setof text language sql stable security definer set search_path to '' as $$
  select r.email from app.alert_recipients r
  union
  select lower(sa.email) from public.super_admins sa where coalesce(sa.is_active, true)
$$;
create function app.is_sellio_admin() returns boolean language sql stable security definer set search_path to '' as $$
  select app.jwt_email() is not null
     and exists (select 1 from app.sellio_admin_emails() a(email) where lower(btrim(a.email)) = app.jwt_email())
$$;

create table app.account_deletion_requests (id uuid primary key default gen_random_uuid(), auth_user_id uuid, status text);

create table public.tenants (
  id text primary key default gen_random_uuid()::text, name text, owner_email text, seller_type text,
  country text, created_date timestamptz default now());
create table public.app_users (
  id text primary key default gen_random_uuid()::text, email text unique, role text, is_active boolean default true,
  phone text unique, email_notifications boolean default true, created_date timestamptz default now());
create table public.push_devices (token text primary key, user_email text, platform text default 'android');

create table public.notifications (
  id text primary key default gen_random_uuid(), created_date timestamptz default now(), updated_date timestamptz default now(),
  created_by text, tenant_id text, user_email text, type text not null, title text not null, message text not null,
  data jsonb, link text, is_read boolean default false, read_at timestamptz,
  priority text default 'normal' check (priority = any (array['low', 'normal', 'high', 'critical'])), created_by_id text);

-- Vault: the secrets by name.
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
create function app.welcome_email_secret_ok(p_secret text) returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce(p_secret ~ '^[0-9a-f]{64}$', false) and exists (
    select 1 from vault.decrypted_secrets s
     where s.name = 'sellio_welcome_hook' and s.decrypted_secret = p_secret)
$$;

-- pg_net: every request asked for.
create table net.requests (id bigint generated always as identity primary key, url text, body jsonb, headers jsonb, timeout integer);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                              headers jsonb default '{}', timeout_milliseconds integer default 5000)
returns bigint language plpgsql as $$
declare v bigint;
begin
  insert into net.requests (url, body, headers, timeout) values (url, body, headers, timeout_milliseconds) returning id into v;
  return v;
end $$;

-- pg_cron: jobs by name (cron.schedule with a name already there changes that job, as pg_cron does).
create table cron.job (
  jobid bigint generated always as identity primary key, jobname text unique, schedule text, command text,
  active boolean default true, username text default current_user);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language plpgsql as $$
declare v bigint;
begin
  if schedule !~ '^(\S+\s+){4}\S+$' then
    raise exception 'invalid schedule: %', schedule;
  end if;
  insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command, active = true
  returning jobid into v;
  return v;
end $$;
create function cron.unschedule(job_name text) returns boolean language plpgsql as $$
begin
  delete from cron.job j where j.jobname = job_name;
  if not found then
    raise exception 'could not find valid entry for job ''%''', job_name;
  end if;
  return true;
end $$;

-- app.notification_push and its trigger as in production before the migration.
create or replace function app.notification_push()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare
  v_secret text;
begin
  begin
    if not exists (select 1 from public.push_devices d
                    where d.user_email = lower(btrim(coalesce(new.user_email, '')))) then
      return null;
    end if;
    select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'sellio_push_hook';
    if v_secret is null then
      return null;
    end if;
    perform net.http_post(
      url := 'https://gzktuteedbtnaxfdylyu.supabase.co/functions/v1/send-push',
      body := jsonb_build_object('notification_id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-sellio-push', v_secret),
      timeout_milliseconds := 8000);
  exception when others then
    null;  -- the notification is saved even if its phone alert can't be sent
  end;
  return null;
end $function$;
create trigger notifications_push after insert on public.notifications for each row execute function app.notification_push();

-- The people (see verification/announcements.sql for what each one shows).
insert into vault.decrypted_secrets values
  ('sellio_push_hook', repeat('a', 64)),
  ('sellio_welcome_hook', repeat('b', 64));
insert into app.alert_recipients values ('boss@sellio.sg');

insert into auth.users (email, phone, deleted_at, banned_until) values
  ('boss@sellio.sg', null, null, null),          -- the admin: a buyer in SG, with alerts
  ('b1@mail.sg', null, null, null),              -- buyer, MY by phone, alerts
  ('b2@mail.sg', null, null, null),              -- buyer, no profile: SG
  ('id1@mail.sg', '6281234567890', null, null),  -- buyer, ID by the login's phone
  ('h1@mail.sg', null, null, null),              -- home seller in SG, alerts
  ('h2@mail.sg', null, null, null),              -- home seller in MY, takes no emails
  ('biz@mail.sg', null, null, null),             -- a home shop in SG and a business in MY: business, MY
  ('staff@mail.sg', null, null, null),           -- a staff login: never
  ('off@mail.sg', null, null, null),             -- switched off: never
  ('gone@mail.sg', null, null, null),            -- deletion requested: never
  ('back@mail.sg', null, null, null),            -- deletion reversed: a buyer in SG
  ('banned@mail.sg', null, null, now() + interval '10 years'),
  ('dead@mail.sg', null, now(), null),
  ('6591234567@sellio.app', '6591234567', null, null),
  ('t@example.com', null, null, null),
  ('bad@yahoo.com.s', null, null, null);

insert into public.app_users (email, role, is_active, phone, email_notifications) values
  ('boss@sellio.sg', 'admin', true, null, true),
  ('b1@mail.sg', 'admin', true, '+60 12-345 6789', true),
  ('id1@mail.sg', 'admin', true, null, true),
  ('h1@mail.sg', 'admin', true, '+65 9123 4567', true),
  ('h2@mail.sg', 'admin', true, null, false),
  ('biz@mail.sg', 'admin', true, null, true),
  ('staff@mail.sg', 'staff', true, null, true),
  ('off@mail.sg', 'admin', false, null, true),
  ('back@mail.sg', 'admin', true, null, true);

insert into public.tenants (name, owner_email, seller_type, country, created_date) values
  ('H1 Bakes', 'h1@mail.sg', 'individual', 'Singapore', now() - interval '20 days'),
  ('H2 Kuih', 'h2@mail.sg', 'individual', 'Malaysia', now() - interval '19 days'),
  ('Biz home', 'biz@mail.sg', 'individual', 'Singapore', now() - interval '30 days'),
  ('Biz Cafe', 'biz@mail.sg', 'merchant', 'Malaysia', now() - interval '10 days'),
  ('Staff shop', 'staff@mail.sg', 'merchant', 'Singapore', now());

insert into app.account_deletion_requests (auth_user_id, status)
select id, 'completed' from auth.users where email = 'gone@mail.sg'
union all
select id, 'reinstated' from auth.users where email = 'back@mail.sg';

insert into public.push_devices (token, user_email) values
  ('tok-boss', 'boss@sellio.sg'), ('tok-b1', 'b1@mail.sg'), ('tok-h1', 'h1@mail.sg'), ('tok-staff', 'staff@mail.sg');

-- The 16 Dec 2026 "new app" alert (the migration keeps it as a sent announcement).
insert into public.notifications (user_email, type, title, message, data, is_read, created_date) values
  ('b1@mail.sg', 'system_announcement', 'Sellio has a new app on Google Play', 'Same Sellio, same account. Install it, sign in, then delete the old app.', '{"campaign":"new-app-2026-12-16"}', true, '2026-12-16 12:40:22+00'),
  ('h1@mail.sg', 'system_announcement', 'Sellio has a new app on Google Play', 'Same Sellio, same account. Install it, sign in, then delete the old app.', '{"campaign":"new-app-2026-12-16"}', true, '2026-12-16 12:40:22+00'),
  ('boss@sellio.sg', 'system_announcement', 'Sellio has a new app on Google Play', 'Same Sellio, same account. Install it, sign in, then delete the old app.', '{"campaign":"new-app-2026-12-16"}', false, '2026-12-16 12:40:22+00');
