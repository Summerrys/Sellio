-- Welcome emails (Alvin, 29 Nov 2026), part 1: the account's language, the record of each welcome
-- email, and what the welcome-email edge function calls. The triggers that send them are part 2
-- (..._welcome_email_triggers.sql), switched on once a test send had worked.
--
-- One email once a new account has chosen what it's here for, not when it verifies its email:
-- a free home shop opened ("shop"), a business plan started ("business": on its free trial, or
-- paying from the start), or Explore and buy picked ("buyer"). Each at most once per account,
-- in the account's language (app_users.language, which the app keeps as the person sees Sellio:
-- src/lib/accountLanguage.js). Only accounts made from 29 Nov 2026 22:30 (Singapore) on: nobody
-- who had an account before gets one. Never staff logins or phone-only accounts (their
-- @sellio.app address is no mailbox), nor a closed account.
--
-- The function sends through Hostinger (smtp.hostinger.com:465) from noreply@apptelier.sg, with
-- replies to sellio@apptelier.sg and a hidden copy to the address in the Vault secret
-- sellio_welcome_copy_to (set by hand, so it isn't in this public repository).

-- 1. The account's language.
alter table public.app_users add column if not exists language text
  check (language is null or language in ('en', 'zh', 'ms', 'id'));
comment on column public.app_users.language is
  'The language this person sees Sellio in (en, zh, ms, id), kept by the app (src/lib/accountLanguage.js). The welcome email is written in it.';
grant update (language) on table public.app_users to authenticated;

-- 2. Each welcome email: one per account and kind. No app access (RLS on, no policies).
create table if not exists app.welcome_emails (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,          -- public.app_users.id
  kind text not null check (kind in ('shop', 'business', 'buyer')),
  tenant_id text,                 -- the shop, for "shop" and "business"
  trial boolean,                  -- "business": on its free trial (false: paying from the start)
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  last_attempt_at timestamptz,
  sent_at timestamptz,
  unique (user_id, kind)
);
comment on table app.welcome_emails is
  'Sellio''s welcome emails, one per account and kind (shop, business, buyer): queued by the triggers of 20261129..._welcome_email_triggers.sql, sent by the welcome-email edge function.';
alter table app.welcome_emails enable row level security;
revoke all on table app.welcome_emails from public, anon, authenticated;

-- 3. The secret the database sends with each request (x-sellio-welcome).
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'sellio_welcome_hook') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'sellio_welcome_hook',
      'Sent by app.welcome_email_post to the welcome-email edge function, which checks it with public.welcome_email_claim.');
  end if;
end $$;

create or replace function app.welcome_email_secret_ok(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_secret ~ '^[0-9a-f]{64}$', false) and exists (
    select 1 from vault.decrypted_secrets s
     where s.name = 'sellio_welcome_hook' and s.decrypted_secret = p_secret)
$$;
revoke all on function app.welcome_email_secret_ok(text) from public, anon, authenticated, service_role;

-- 4. Asks the function to send one. pg_net sends the request after the transaction commits (and
--    not at all if it rolls back). Returns the request's id (null: no secret).
create or replace function app.welcome_email_post(p_id uuid, p_body jsonb default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
begin
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'sellio_welcome_hook';
  if v_secret is null then
    return null;
  end if;
  return net.http_post(
    url := 'https://gzktuteedbtnaxfdylyu.supabase.co/functions/v1/welcome-email',
    body := coalesce(p_body, jsonb_build_object('id', p_id)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sellio-welcome', v_secret),
    timeout_milliseconds := 30000);
end $$;
revoke all on function app.welcome_email_post(uuid, jsonb) from public, anon, authenticated, service_role;

-- 5. Queues an account's welcome email of a kind and asks for it to be sent. Nothing for an
--    account made before the welcome emails, a staff login, a phone-only or closed account, or one
--    that has had this kind already. Returns the email's id (null: none).
create or replace function app.welcome_email_queue(p_email text, p_kind text, p_tenant_id text default null, p_trial boolean default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_user  text;
  v_id    uuid;
begin
  if v_email = '' or v_email like '%@sellio.app' or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return null;
  end if;
  select u.id into v_user
    from public.app_users u
   where lower(btrim(u.email)) = v_email
     and coalesce(u.role, '') <> 'staff'
     and coalesce(u.is_active, true)
     and u.created_date >= timestamptz '2026-11-29 22:30:00+08'
   order by u.created_date
   limit 1;
  if v_user is null then
    return null;
  end if;
  insert into app.welcome_emails (user_id, kind, tenant_id, trial)
  values (v_user, p_kind, p_tenant_id, p_trial)
  on conflict (user_id, kind) do nothing
  returning id into v_id;
  if v_id is not null then
    perform app.welcome_email_post(v_id);
  end if;
  return v_id;
end $$;
revoke all on function app.welcome_email_queue(text, text, text, boolean) from public, anon, authenticated, service_role;

-- 6. For the edge function (service role): checks the secret, takes the email (so two requests
--    never both send it; one left half-way for 10 minutes can be taken again; 5 tries at most)
--    and returns what goes in it. The language: the account's; else Indonesian for a shop in
--    Indonesia or an Indonesian number; else English.
create or replace function public.welcome_email_claim(p_secret text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  w app.welcome_emails%rowtype;
  u public.app_users%rowtype;
  t public.tenants%rowtype;
  v_copy text;
begin
  if not app.welcome_email_secret_ok(p_secret) then
    return jsonb_build_object('ok', false);
  end if;
  update app.welcome_emails e
     set status = 'sending', attempts = e.attempts + 1, last_attempt_at = now()
   where e.id = p_id
     and e.attempts < 5
     and (e.status in ('pending', 'failed')
          or (e.status = 'sending' and e.last_attempt_at < now() - interval '10 minutes'))
  returning * into w;
  if not found then
    return jsonb_build_object('ok', true, 'claimed', false);
  end if;
  select * into u from public.app_users where id = w.user_id;
  if not found then
    update app.welcome_emails set status = 'failed', last_error = 'The account is gone.' where id = w.id;
    return jsonb_build_object('ok', true, 'claimed', false);
  end if;
  if w.tenant_id is not null then
    select * into t from public.tenants where id = w.tenant_id;
  end if;
  select s.decrypted_secret into v_copy from vault.decrypted_secrets s where s.name = 'sellio_welcome_copy_to';
  return jsonb_build_object(
    'ok', true,
    'claimed', true,
    'id', w.id,
    'kind', w.kind,
    'trial', w.trial,
    'attempt', w.attempts,
    'email', lower(btrim(u.email)),
    'name', nullif(btrim(coalesce(u.full_name, '')), ''),
    'language', case
      when u.language in ('en', 'zh', 'ms', 'id') then u.language
      when t.country = 'Indonesia' or u.phone like '+62%' then 'id'
      else 'en' end,
    'shop', case when t.id is not null then jsonb_build_object('name', t.name, 'slug', t.slug) end,
    'copy_to', nullif(lower(btrim(coalesce(v_copy, ''))), ''));
end $$;
revoke all on function public.welcome_email_claim(text, uuid) from public, anon, authenticated;
grant execute on function public.welcome_email_claim(text, uuid) to service_role;

-- 7. For the edge function: how it went (p_error null: sent).
create or replace function public.welcome_email_done(p_secret text, p_id uuid, p_error text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.welcome_email_secret_ok(p_secret) then
    return false;
  end if;
  update app.welcome_emails
     set status = case when p_error is null then 'sent' else 'failed' end,
         sent_at = case when p_error is null then now() else sent_at end,
         last_error = left(p_error, 500)
   where id = p_id and status = 'sending';
  return found;
end $$;
revoke all on function public.welcome_email_done(text, uuid, text) from public, anon, authenticated;
grant execute on function public.welcome_email_done(text, uuid, text) to service_role;

-- 8. For the edge function's test sends: the secret checked, and where the hidden copy goes.
create or replace function public.welcome_email_settings(p_secret text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_copy text;
begin
  if not app.welcome_email_secret_ok(p_secret) then
    return jsonb_build_object('ok', false);
  end if;
  select s.decrypted_secret into v_copy from vault.decrypted_secrets s where s.name = 'sellio_welcome_copy_to';
  return jsonb_build_object('ok', true, 'copy_to', nullif(lower(btrim(coalesce(v_copy, ''))), ''));
end $$;
revoke all on function public.welcome_email_settings(text) from public, anon, authenticated;
grant execute on function public.welcome_email_settings(text) to service_role;

-- 9. By hand (postgres). Sends again the ones that failed or never went (from the last 3 days, or
--    the one given), e.g. once SMTP_PASSWORD is set; returns how many were asked for. The answers
--    come back in net._http_response.
create or replace function app.welcome_email_resend(p_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_count integer := 0;
begin
  for v_id in
    select e.id from app.welcome_emails e
     where (p_id is null and e.status in ('pending', 'failed') and e.attempts < 5 and e.created_at > now() - interval '3 days')
        or e.id = p_id
  loop
    perform app.welcome_email_post(v_id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke all on function app.welcome_email_resend(uuid) from public, anon, authenticated, service_role;

-- By hand (postgres): a sample of one, subject marked [Test], to sellio@apptelier.sg or the hidden
-- copy's address only (the function refuses any other), with the hidden copy.
create or replace function app.welcome_email_test(p_to text, p_kind text default 'shop', p_language text default 'en', p_paid boolean default false)
returns bigint
language sql
security definer
set search_path = ''
as $$
  select app.welcome_email_post(null, jsonb_build_object('test', jsonb_build_object(
    'to', p_to, 'kind', p_kind, 'language', p_language, 'paid', p_paid)))
$$;
revoke all on function app.welcome_email_test(text, text, text, boolean) from public, anon, authenticated, service_role;
