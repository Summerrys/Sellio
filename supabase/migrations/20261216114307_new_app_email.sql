-- "Sellio has a new app" (Alvin, 16 Dec 2026): one email to every Sellio account that can take
-- one, so Android users move from the first app (com.base6985959ce9aaceadb8b7cc41.app) to
-- SELLIO PTE. LTD.'s own listing (sg.sellio.app). The new-app-email edge function sends it,
-- through the same mailbox as the welcome emails, and only when asked, by hand:
--
--   select app.new_app_email_fill();        -- who it would go to; nothing is added
--   select app.new_app_email_fill(false);   -- add them: one row per address
--   select app.new_app_email_test();        -- a sample to hello@sellio.sg, its subject marked [Test]
--   select app.new_app_email_send();        -- the next 10 waiting; again for the next 10
--
-- Each address gets it once: public.new_app_email_claim takes waiting rows ('sending') before
-- they're sent, and public.new_app_email_done marks each sent or failed. Nothing is tried again
-- by itself: a failed row stays failed, and a row left 'sending' (the function stopped in the
-- middle of a batch) is looked at by hand before it's set back to 'pending'.
--
-- The function's requests carry the welcome emails' Vault secret (sellio_welcome_hook) in the
-- x-sellio-welcome header, and both RPCs check it (app.welcome_email_secret_ok), so only the
-- database can have it send.

create table app.new_app_emails (
  email text primary key check (email = lower(btrim(email)) and email like '_%@_%'),
  user_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz
);

comment on table app.new_app_emails is
  'The "Sellio has a new app" email (16 Dec 2026): one row per address it goes to, and whether it '
  'was sent. Filled by app.new_app_email_fill(false); sent by the new-app-email function.';

alter table app.new_app_emails enable row level security;   -- no policies: no app access
revoke all on table app.new_app_emails from public, anon, authenticated;


-- Who it goes to: every account whose address can take mail. Left out: the placeholder addresses
-- of phone-only logins (@sellio.app), test addresses (example.com, .org, .net), addresses whose
-- domain can't be real (no dot, or an ending of one letter, such as "yahoo.com.s"), accounts that
-- are closed or being closed (banned, deleted, or a deletion request that wasn't reversed), and
-- logins that were switched off (app_users.is_active false).
create or replace function app.new_app_email_recipients()
returns table (email text, user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (lower(btrim(u.email))) lower(btrim(u.email)), u.id
    from auth.users u
   where u.email is not null
     and u.deleted_at is null
     and not coalesce(u.is_anonymous, false)
     and (u.banned_until is null or u.banned_until <= now())
     and lower(btrim(u.email)) ~ '^[^@\s]+@([a-z0-9-]+\.)+[a-z]{2,}$'
     and split_part(lower(btrim(u.email)), '@', 2) not in ('sellio.app', 'example.com', 'example.org', 'example.net')
     and not exists (
       select 1 from app.account_deletion_requests r
        where r.auth_user_id = u.id and r.status <> 'reinstated')
     and not exists (
       select 1 from public.app_users a
        where lower(btrim(a.email)) = lower(btrim(u.email)) and a.is_active = false)
   order by lower(btrim(u.email)), u.created_at
$$;

revoke all on function app.new_app_email_recipients() from public, anon, authenticated, service_role;


-- p_dry_run (the default): only says how many it would go to. false: adds them (an address
-- already there is left as it is, so running it again adds only new accounts).
create or replace function app.new_app_email_fill(p_dry_run boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_found integer;
  v_added integer := 0;
begin
  select count(*) into v_found from app.new_app_email_recipients();
  if not coalesce(p_dry_run, true) then
    insert into app.new_app_emails (email, user_id)
    select r.email, r.user_id from app.new_app_email_recipients() r
    on conflict (email) do nothing;
    get diagnostics v_added = row_count;
  end if;
  return jsonb_build_object(
    'dry_run', coalesce(p_dry_run, true),
    'accounts', (select count(*) from auth.users),
    'recipients', v_found,
    'added', v_added,
    'pending', (select count(*) from app.new_app_emails e where e.status = 'pending'),
    'sent', (select count(*) from app.new_app_emails e where e.status = 'sent'),
    'failed', (select count(*) from app.new_app_emails e where e.status = 'failed'));
end $$;

revoke all on function app.new_app_email_fill(boolean) from public, anon, authenticated, service_role;


-- For the function: takes up to p_limit waiting addresses (at most 25), oldest first, and marks
-- them 'sending'. Two calls at once never take the same address (skip locked).
create or replace function public.new_app_email_claim(p_secret text, p_limit integer default 10)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_emails jsonb;
begin
  if not app.welcome_email_secret_ok(p_secret) then
    return jsonb_build_object('ok', false);
  end if;
  with picked as (
    select e.email
      from app.new_app_emails e
     where e.status = 'pending'
     order by e.created_at, e.email
     limit greatest(1, least(coalesce(p_limit, 10), 25))
     for update skip locked
  ), taken as (
    update app.new_app_emails e
       set status = 'sending', attempts = e.attempts + 1, claimed_at = now()
      from picked
     where e.email = picked.email
    returning e.email
  )
  select coalesce(jsonb_agg(t.email order by t.email), '[]'::jsonb) into v_emails from taken t;
  return jsonb_build_object(
    'ok', true,
    'emails', v_emails,
    'pending', (select count(*) from app.new_app_emails e where e.status = 'pending'));
end $$;

revoke all on function public.new_app_email_claim(text, integer) from public, anon, authenticated;
grant execute on function public.new_app_email_claim(text, integer) to service_role;


-- For the function: how one went (p_error null: sent).
create or replace function public.new_app_email_done(p_secret text, p_email text, p_error text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.welcome_email_secret_ok(p_secret) then
    return false;
  end if;
  update app.new_app_emails
     set status = case when p_error is null then 'sent' else 'failed' end,
         sent_at = case when p_error is null then now() else sent_at end,
         last_error = left(p_error, 500)
   where email = lower(btrim(p_email)) and status = 'sending';
  return found;
end $$;

revoke all on function public.new_app_email_done(text, text, text) from public, anon, authenticated;
grant execute on function public.new_app_email_done(text, text, text) to service_role;


-- A request to the function, with the secret. Returns pg_net's request id (its answer is in
-- net._http_response), or null when the secret isn't in Vault.
create or replace function app.new_app_email_post(p_body jsonb)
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
    url := 'https://gzktuteedbtnaxfdylyu.supabase.co/functions/v1/new-app-email',
    body := p_body,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sellio-welcome', v_secret),
    timeout_milliseconds := 120000);
end $$;

revoke all on function app.new_app_email_post(jsonb) from public, anon, authenticated, service_role;


-- A sample, its subject marked [Test]: the function sends it only to Sellio's own inboxes
-- (hello@sellio.sg, or the welcome emails' hidden-copy address).
create or replace function app.new_app_email_test(p_to text default 'hello@sellio.sg')
returns bigint
language sql
security definer
set search_path = ''
as $$
  select app.new_app_email_post(jsonb_build_object('test', jsonb_build_object('to', p_to)))
$$;

revoke all on function app.new_app_email_test(text) from public, anon, authenticated, service_role;


-- The next p_batch waiting (10 by default, 25 at most): one call sends them one after another.
create or replace function app.new_app_email_send(p_batch integer default 10)
returns bigint
language sql
security definer
set search_path = ''
as $$
  select app.new_app_email_post(jsonb_build_object('send', p_batch))
$$;

revoke all on function app.new_app_email_send(integer) from public, anon, authenticated, service_role;
