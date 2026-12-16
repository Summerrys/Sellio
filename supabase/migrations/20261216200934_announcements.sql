-- Admin → Announcements (Alvin, 17 Dec 2026: "a page as admin to self post some promotional push
-- notification to users"; the mockups, then "Build them"). A Sellio admin writes a title and a
-- message, picks who it's for (everyone, buyers, home sellers or businesses, in Singapore,
-- Malaysia and/or Indonesia) and sends it now or at a set time. Each person it's for gets it:
--   - in the app: a notification of type 'promotion' (always);
--   - as a phone alert, on Android's own "Offers & news" channel (send-push), if asked and the
--     person has alerts on (app.notification_push sends one only when its data says push: true);
--   - by email, if asked and the person takes emails (the announce-email function, with an
--     unsubscribe link in it and in its List-Unsubscribe header).
--
-- The rules (Alvin said yes to them with the mockups):
--   - "Offers & news" is on unless the person turned it off: in the account panel, or with the
--     email's unsubscribe link (app.offer_prefs). Off means nothing: no notification, no alert,
--     no email.
--   - At most one announcement per person every 3 days: someone who got one in the last 3 days is
--     left out of the next (counted as skipped).
--   - Quiet hours: nothing goes out between 10 pm and 9 am Singapore time; a send that falls then
--     waits until 9 am (app.announcement_time).
--   - Never to shop staff logins (app_users.role 'staff'), switched-off logins, closed or closing
--     accounts, or test and placeholder addresses.
--
-- A scheduled one goes out from pg_cron's job "sellio-announcements", which exists only while
-- there's something to do (app.announcement_plan): it's set to the minute of the next scheduled
-- time, runs every minute while emails are waiting (at most 6 hours), and is removed when nothing
-- is left. So the database does no work, and keeps no cron history, while nothing is planned.
--
-- Everything is checked on the server: the admin functions refuse anyone who isn't one of
-- Sellio's admins (app.is_sellio_admin), and the email queue's functions need the welcome
-- emails' Vault secret (only the database posts to the function, with it).

-- What was sent, or is waiting to go.
create table app.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 50),
  message text not null check (char_length(message) between 1 and 150),
  -- The page it opens: one of Sellio's own (send-push opens only those); null: Notifications.
  link text check (link is null or (link ~ '^/([^/\\]|$)' and link !~ '\s' and char_length(link) <= 300)),
  -- 'alerts': the 16 Dec 2026 "new app" alert to everyone with phone alerts on (sent before this
  -- page existed; kept here so its numbers show). The page itself offers the other four.
  audience text not null check (audience in ('everyone', 'buyers', 'home', 'business', 'alerts')),
  countries text[] not null default '{}' check (countries <@ array['SG', 'MY', 'ID']),
  push boolean not null default true,         -- a phone alert to those with alerts on
  send_email boolean not null default false,  -- an email to those who take them
  status text not null default 'scheduled' check (status in ('scheduled', 'sent', 'cancelled', 'failed')),
  send_at timestamptz not null default now(),
  -- Counts toward "one every 3 days" (false only for the 16 Dec notice above, which was news
  -- about the app itself, not an offer).
  limited boolean not null default true,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  cancelled_at timestamptz,
  last_error text,
  -- When it went out: how many got it in the app, as an alert and by email, and how many were
  -- left out because they'd had one in the last 3 days.
  people integer,
  phone integer,
  inbox integer,
  skipped integer
);

comment on table app.announcements is
  'Admin → Announcements: offers and news to Sellio''s people (in the app, as a phone alert, by email). '
  'Written by public.announcement_send; sent by app.announcement_deliver.';

create index announcements_scheduled_idx on app.announcements (send_at) where status = 'scheduled';

alter table app.announcements enable row level security;   -- no policies: no app access
revoke all on table app.announcements from public, anon, authenticated;


-- Who got which (the 3-day rule reads it, and "read by" counts their notifications).
create table app.announcement_recipients (
  announcement_id uuid not null references app.announcements (id),
  email text not null,
  notification_id text,
  push boolean not null default false,
  inbox boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (announcement_id, email)
);

create index announcement_recipients_email_idx on app.announcement_recipients (email, created_at desc);

alter table app.announcement_recipients enable row level security;
revoke all on table app.announcement_recipients from public, anon, authenticated;


-- The emails to send, one row each; announcement_id null: an admin's "Test to me". The words are
-- copied in, so a row is all the function needs.
create table app.announcement_emails (
  id bigint generated always as identity primary key,
  announcement_id uuid references app.announcements (id),
  email text not null,
  title text not null,
  message text not null,
  link text,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz
);

create unique index announcement_emails_once on app.announcement_emails (announcement_id, email) where announcement_id is not null;
create index announcement_emails_pending_idx on app.announcement_emails (created_at) where status = 'pending';

alter table app.announcement_emails enable row level security;
revoke all on table app.announcement_emails from public, anon, authenticated;


-- "Offers & news": a row only once someone changes it (no row: on).
create table app.offer_prefs (
  email text primary key check (email = lower(btrim(email))),
  offers boolean not null,
  via text not null check (via in ('app', 'email')),
  updated_at timestamptz not null default now()
);

alter table app.offer_prefs enable row level security;
revoke all on table app.offer_prefs from public, anon, authenticated;


-- Each address's unsubscribe link (sellio.sg/unsubscribe?t=…), made the first time it's emailed.
-- The token only turns that address's Offers & news off or on again.
create table app.offer_tokens (
  token text primary key default replace(gen_random_uuid()::text, '-', ''),
  email text not null unique check (email = lower(btrim(email))),
  created_at timestamptz not null default now()
);

alter table app.offer_tokens enable row level security;
revoke all on table app.offer_tokens from public, anon, authenticated;


-- A shop's country ('Singapore', 'Malaysia', 'Indonesia', or the code) as SG, MY or ID.
create or replace function app.announce_country(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case lower(btrim(coalesce(p_value, '')))
    when 'sg' then 'SG' when 'singapore' then 'SG'
    when 'my' then 'MY' when 'malaysia' then 'MY'
    when 'id' then 'ID' when 'indonesia' then 'ID'
  end
$$;

-- A phone number's country, by its country code (+65, +60, +62); null when it has none.
create or replace function app.announce_phone_country(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when d ~ '^65[0-9]{8}$' then 'SG'
    when d ~ '^60[0-9]{8,10}$' then 'MY'
    when d ~ '^62[0-9]{8,12}$' then 'ID'
  end
  from (select regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') as d) x
$$;

revoke all on function app.announce_country(text) from public, anon, authenticated, service_role;
revoke all on function app.announce_phone_country(text) from public, anon, authenticated, service_role;


-- Everyone an announcement can go to, one row per address:
--   audience: 'business' (owns a shop that isn't a free home shop), 'home' (owns only free home
--     shops) or 'buyers' (owns none);
--   country: their shop's, else their phone number's, else SG;
--   phone: has alerts on (a phone or browser registered for push);
--   inbox: takes emails (app_users.email_notifications isn't off);
--   offers: Offers & news is on.
-- Left out: the placeholder addresses of phone-only logins (@sellio.app), test addresses,
-- addresses whose domain can't be real, closed or closing accounts (banned, deleted, or a
-- deletion request that wasn't reversed), switched-off logins and shop staff logins.
create or replace function app.announce_people()
returns table (email text, audience text, country text, phone boolean, inbox boolean, offers boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with accounts as (
    select distinct on (lower(btrim(u.email)))
           lower(btrim(u.email)) as email,
           u.phone as login_phone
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
     order by lower(btrim(u.email)), u.created_at
  ), shops as (
    select distinct on (lower(btrim(t.owner_email)))
           lower(btrim(t.owner_email)) as email,
           coalesce(t.seller_type, '') <> 'individual' as business,
           app.announce_country(t.country) as country
      from public.tenants t
     where nullif(btrim(t.owner_email), '') is not null
     order by lower(btrim(t.owner_email)),
              (coalesce(t.seller_type, '') <> 'individual') desc,
              (app.announce_country(t.country) is null),
              t.created_date
  )
  select a.email,
         case when s.email is null then 'buyers' when s.business then 'business' else 'home' end,
         coalesce(s.country, app.announce_phone_country(coalesce(nullif(btrim(p.phone), ''), a.login_phone)), 'SG'),
         exists (select 1 from public.push_devices d where d.user_email = a.email),
         coalesce(p.email_notifications, true),
         coalesce(o.offers, true)
    from accounts a
    left join lateral (
      select x.role, x.is_active, x.phone, x.email_notifications
        from public.app_users x
       where lower(btrim(x.email)) = a.email
       order by x.created_date
       limit 1) p on true
    left join shops s on s.email = a.email
    left join app.offer_prefs o on o.email = a.email
   where coalesce(p.role, '') <> 'staff'
     and coalesce(p.is_active, true)
$$;

revoke all on function app.announce_people() from public, anon, authenticated, service_role;


-- Whether this address got an announcement that counts toward the limit in the last 3 days.
create or replace function app.announce_recently(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from app.announcement_recipients r
      join app.announcements x on x.id = r.announcement_id
     where r.email = p_email and x.limited and x.status = 'sent' and x.sent_at > now() - interval '3 days')
$$;

revoke all on function app.announce_recently(text) from public, anon, authenticated, service_role;


-- When a send at p_at really goes out: between 10 pm and 9 am Singapore time it waits until 9 am.
create or replace function app.announcement_time(p_at timestamptz)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v_local timestamp := p_at at time zone 'Asia/Singapore';
begin
  if v_local::time >= time '22:00' then
    return ((v_local::date + 1) + time '09:00') at time zone 'Asia/Singapore';
  elsif v_local::time < time '09:00' then
    return (v_local::date + time '09:00') at time zone 'Asia/Singapore';
  end if;
  return p_at;
end $$;

revoke all on function app.announcement_time(timestamptz) from public, anon, authenticated, service_role;


-- The words and the page, tidied (one line each) and checked; raises a sentence the page shows.
create or replace function app.announcement_words(p_title text, p_message text, p_link text)
returns table (title text, message text, link text)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_title text := btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g'));
  v_message text := btrim(regexp_replace(coalesce(p_message, ''), '\s+', ' ', 'g'));
  v_link text := nullif(btrim(coalesce(p_link, '')), '');
begin
  if v_title = '' then
    raise exception 'Write a title.' using errcode = '22023';
  elsif char_length(v_title) > 50 then
    raise exception 'The title can be 50 characters at most.' using errcode = '22023';
  elsif v_message = '' then
    raise exception 'Write a message.' using errcode = '22023';
  elsif char_length(v_message) > 150 then
    raise exception 'The message can be 150 characters at most.' using errcode = '22023';
  elsif v_link is not null and (v_link !~ '^/([^/\\]|$)' or v_link ~ '\s' or char_length(v_link) > 300) then
    raise exception 'That link isn’t a page on Sellio.' using errcode = '22023';
  end if;
  return query select v_title, v_message, v_link;
end $$;

revoke all on function app.announcement_words(text, text, text) from public, anon, authenticated, service_role;


-- One announcement as the page shows it, with how it went.
create or replace function app.announcement_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id, 'status', a.status, 'title', a.title, 'message', a.message, 'link', a.link,
    'audience', a.audience, 'countries', to_jsonb(a.countries), 'push', a.push, 'email', a.send_email,
    'send_at', a.send_at, 'sent_at', a.sent_at, 'created_at', a.created_at, 'created_by', a.created_by,
    'cancelled_at', a.cancelled_at, 'error', a.last_error,
    'people', a.people, 'phone', a.phone, 'inbox', a.inbox, 'skipped', a.skipped,
    'read', (select count(*) from app.announcement_recipients r
               join public.notifications n on n.id = r.notification_id
              where r.announcement_id = a.id and n.is_read),
    'emails', (select jsonb_build_object(
                 'sent', count(*) filter (where e.status = 'sent'),
                 'failed', count(*) filter (where e.status = 'failed'),
                 'waiting', count(*) filter (where e.status in ('pending', 'sending')),
                 'skipped', count(*) filter (where e.status = 'skipped'))
                 from app.announcement_emails e where e.announcement_id = a.id))
    from app.announcements a
   where a.id = p_id
$$;

revoke all on function app.announcement_json(uuid) from public, anon, authenticated, service_role;


-- A request to the announce-email function, with the welcome emails' secret: it sends the next
-- emails waiting. Returns pg_net's request id, or null when the secret isn't in Vault.
create or replace function app.announcement_email_post()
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
    url := 'https://gzktuteedbtnaxfdylyu.supabase.co/functions/v1/announce-email',
    body := jsonb_build_object('send', 10),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sellio-welcome', v_secret),
    timeout_milliseconds := 120000);
end $$;

revoke all on function app.announcement_email_post() from public, anon, authenticated, service_role;


-- Sends one that's due: to everyone it's for who has Offers & news on and hasn't had one in the
-- last 3 days. Each gets the notification (its push flag says whether a phone alert goes too),
-- a row in announcement_recipients, and an email row if it goes by email. Returns null when it
-- isn't waiting to go (already sent, cancelled, or not there).
create or replace function app.announcement_deliver(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v app.announcements%rowtype;
  v_for integer;
  v_people integer;
  v_phone integer;
  v_inbox integer;
begin
  select * into v from app.announcements x where x.id = p_id for update;
  if not found or v.status <> 'scheduled' then
    return null;
  end if;

  select count(*) into v_for
    from app.announce_people() p
   where p.offers and p.country = any (v.countries) and (v.audience = 'everyone' or p.audience = v.audience);

  with chosen as materialized (
    select p.email,
           v.push and p.phone as push,
           v.send_email and p.inbox as inbox,
           gen_random_uuid()::text as notification_id
      from app.announce_people() p
     where p.offers
       and p.country = any (v.countries)
       and (v.audience = 'everyone' or p.audience = v.audience)
       and not app.announce_recently(p.email)
  ), notes as (
    insert into public.notifications (id, user_email, type, title, message, link, data, priority)
    select c.notification_id, c.email, 'promotion', v.title, v.message, v.link,
           jsonb_build_object('announcement_id', v.id, 'push', c.push), 'normal'
      from chosen c
    returning id
  ), got as (
    insert into app.announcement_recipients (announcement_id, email, notification_id, push, inbox)
    select v.id, c.email, c.notification_id, c.push, c.inbox from chosen c
    returning email, push, inbox
  ), mail as (
    insert into app.announcement_emails (announcement_id, email, title, message, link)
    select v.id, g.email, v.title, v.message, v.link from got g where g.inbox
    returning id
  )
  select count(*), count(*) filter (where g.push), count(*) filter (where g.inbox)
    into v_people, v_phone, v_inbox
    from got g;

  update app.announcements x
     set status = 'sent', sent_at = now(), updated_at = now(), last_error = null,
         people = v_people, phone = v_phone, inbox = v_inbox, skipped = greatest(v_for - v_people, 0)
   where x.id = v.id;

  if v_inbox > 0 then
    perform app.announcement_email_post();
  end if;
  return jsonb_build_object('people', v_people, 'phone', v_phone, 'inbox', v_inbox, 'skipped', greatest(v_for - v_people, 0));
end $$;

revoke all on function app.announcement_deliver(uuid) from public, anon, authenticated, service_role;


-- pg_cron's "sellio-announcements": set to what's next. Every minute while emails are waiting
-- (sent in the last 6 hours: a mailbox that keeps refusing doesn't keep it going), else at the
-- minute of the next scheduled one (every minute if that's now or past), else removed.
create or replace function app.announcement_plan()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_next timestamptz;
  v_spec text;
begin
  if exists (select 1 from app.announcement_emails e where e.status = 'pending' and e.created_at > now() - interval '6 hours') then
    v_spec := '* * * * *';
  else
    select min(a.send_at) into v_next from app.announcements a where a.status = 'scheduled';
    if v_next is null then
      if exists (select 1 from cron.job j where j.jobname = 'sellio-announcements') then
        perform cron.unschedule('sellio-announcements');
      end if;
      return;
    end if;
    v_spec := case
      when v_next <= now() + interval '1 minute' then '* * * * *'
      else to_char(v_next at time zone 'UTC', 'FMMI FMHH24 FMDD FMMM') || ' *'   -- pg_cron's clock is UTC
    end;
  end if;
  if not exists (select 1 from cron.job j where j.jobname = 'sellio-announcements' and j.schedule = v_spec and j.active) then
    perform cron.schedule('sellio-announcements', v_spec, 'select app.announcement_tick()');
  end if;
end $$;

revoke all on function app.announcement_plan() from public, anon, authenticated, service_role;


-- What the job runs: sends every scheduled one that's due (one that fails is marked failed, with
-- why, rather than tried every minute), asks for the next emails if any are waiting, and sets
-- the job to what's next.
create or replace function app.announcement_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  for v_id in
    select x.id from app.announcements x
     where x.status = 'scheduled' and x.send_at <= now() + interval '30 seconds'
     order by x.send_at
  loop
    begin
      perform app.announcement_deliver(v_id);
    exception when others then
      update app.announcements x
         set status = 'failed', last_error = left(sqlerrm, 500), updated_at = now()
       where x.id = v_id;
      raise warning 'Sellio announcement % was not sent: %', v_id, sqlerrm;
    end;
  end loop;
  if exists (select 1 from app.announcement_emails e where e.status = 'pending' and e.created_at > now() - interval '6 hours') then
    perform app.announcement_email_post();
  end if;
  perform app.announcement_plan();
end $$;

revoke all on function app.announcement_tick() from public, anon, authenticated, service_role;


-- ---------------------------------------------------------------------------------------------
-- For the Announcements page (Sellio's admins only).

-- How many each choice reaches if sent now, by audience and country:
-- {groups: [{audience, country, people, phone, inbox, waiting, off}], me, my_phone, send_now_at}.
-- people: will get it (Offers & news on, none in the last 3 days); phone and inbox: of those,
-- with alerts on and taking emails; waiting: had one in the last 3 days (left out this time);
-- off: turned Offers & news off. send_now_at: when "Send now" would go out (9 am in quiet hours).
create or replace function public.announcement_reach()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.is_sellio_admin() then
    raise exception 'Only Sellio’s admins can do this.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
               'audience', g.audience, 'country', g.country, 'people', g.people, 'phone', g.phone,
               'inbox', g.inbox, 'waiting', g.waiting, 'off', g.off) order by g.audience, g.country)
        from (
          select p.audience, p.country,
                 count(*) filter (where p.offers and not p.recent) as people,
                 count(*) filter (where p.offers and not p.recent and p.phone) as phone,
                 count(*) filter (where p.offers and not p.recent and p.inbox) as inbox,
                 count(*) filter (where p.offers and p.recent) as waiting,
                 count(*) filter (where not p.offers) as off
            from (select pe.*, app.announce_recently(pe.email) as recent from app.announce_people() pe) p
           group by p.audience, p.country) g), '[]'::jsonb),
    'me', app.jwt_email(),
    'my_phone', exists (select 1 from public.push_devices d where d.user_email = app.jwt_email()),
    'send_now_at', app.announcement_time(now()));
end $$;

revoke all on function public.announcement_reach() from public, anon, authenticated;
grant execute on function public.announcement_reach() to authenticated;


-- Send one now (p_send_at null or past) or at p_send_at; p_id: change one that's still
-- scheduled instead. Quiet hours move it to 9 am. Returns it as the page shows it.
create or replace function public.announcement_send(
  p_title text,
  p_message text,
  p_link text,
  p_audience text,
  p_countries text[],
  p_push boolean,
  p_email boolean,
  p_send_at timestamptz default null,
  p_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  w record;
  v_countries text[];
  v_at timestamptz;
  v_id uuid;
begin
  if not app.is_sellio_admin() then
    raise exception 'Only Sellio’s admins can do this.' using errcode = '42501';
  end if;
  select * into w from app.announcement_words(p_title, p_message, p_link);
  if p_audience is null or p_audience not in ('everyone', 'buyers', 'home', 'business') then
    raise exception 'Choose who it’s for.' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct c order by c), '{}') into v_countries
    from unnest(coalesce(p_countries, '{}'::text[])) c
   where c in ('SG', 'MY', 'ID');
  if cardinality(v_countries) = 0 then
    raise exception 'Choose at least one country.' using errcode = '22023';
  end if;
  v_at := app.announcement_time(greatest(coalesce(p_send_at, now()), now()));
  if v_at > now() + interval '60 days' then
    raise exception 'Schedule it within the next 60 days.' using errcode = '22023';
  end if;

  if p_id is not null then
    update app.announcements a
       set title = w.title, message = w.message, link = w.link, audience = p_audience, countries = v_countries,
           push = coalesce(p_push, true), send_email = coalesce(p_email, false), send_at = v_at, updated_at = now()
     where a.id = p_id and a.status = 'scheduled'
    returning a.id into v_id;
    if v_id is null then
      raise exception 'That one has already gone out or was cancelled.' using errcode = '22023';
    end if;
  else
    insert into app.announcements (title, message, link, audience, countries, push, send_email, send_at, created_by)
    values (w.title, w.message, w.link, p_audience, v_countries, coalesce(p_push, true), coalesce(p_email, false), v_at, app.jwt_email())
    returning id into v_id;
  end if;

  if v_at <= now() + interval '30 seconds' then
    perform app.announcement_deliver(v_id);
  end if;
  perform app.announcement_plan();
  return app.announcement_json(v_id);
end $$;

revoke all on function public.announcement_send(text, text, text, text, text[], boolean, boolean, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.announcement_send(text, text, text, text, text[], boolean, boolean, timestamptz, uuid) to authenticated;


-- "Test to me": the same, only to the admin who asks, at once (no limit, no quiet hours): in
-- their notifications, as an alert if asked and they have alerts on, by email if asked.
create or replace function public.announcement_test(
  p_title text,
  p_message text,
  p_link text,
  p_push boolean,
  p_email boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  w record;
  v_me text := app.jwt_email();
  v_phone boolean;
  v_inbox boolean := coalesce(p_email, false);
begin
  if not app.is_sellio_admin() then
    raise exception 'Only Sellio’s admins can do this.' using errcode = '42501';
  end if;
  select * into w from app.announcement_words(p_title, p_message, p_link);
  v_phone := coalesce(p_push, true) and exists (select 1 from public.push_devices d where d.user_email = v_me);
  insert into public.notifications (user_email, type, title, message, link, data, priority)
  values (v_me, 'promotion', w.title, w.message, w.link,
          jsonb_build_object('announcement_test', true, 'push', v_phone), 'normal');
  if v_inbox then
    insert into app.announcement_emails (announcement_id, email, title, message, link)
    values (null, v_me, w.title, w.message, w.link);
    perform app.announcement_email_post();
  end if;
  return jsonb_build_object('in_app', true, 'phone', v_phone, 'email', v_inbox, 'to', v_me);
end $$;

revoke all on function public.announcement_test(text, text, text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.announcement_test(text, text, text, boolean, boolean) to authenticated;


-- The latest 50: scheduled ones first (soonest first), then the rest, newest first. A scheduled
-- one whose time has passed (the job missed it) sets the job going again.
create or replace function public.announcement_list()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.is_sellio_admin() then
    raise exception 'Only Sellio’s admins can do this.' using errcode = '42501';
  end if;
  if exists (select 1 from app.announcements a where a.status = 'scheduled' and a.send_at < now() - interval '2 minutes') then
    perform app.announcement_plan();
  end if;
  return coalesce((
    select jsonb_agg(app.announcement_json(l.id) order by l.n)
      from (
        select a.id, row_number() over (
                 order by (a.status = 'scheduled') desc,
                          case when a.status = 'scheduled' then a.send_at end asc,
                          coalesce(a.sent_at, a.cancelled_at, a.updated_at) desc) as n
          from app.announcements a) l
     where l.n <= 50), '[]'::jsonb);
end $$;

revoke all on function public.announcement_list() from public, anon, authenticated;
grant execute on function public.announcement_list() to authenticated;


-- Cancels one that's still scheduled.
create or replace function public.announcement_cancel(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not app.is_sellio_admin() then
    raise exception 'Only Sellio’s admins can do this.' using errcode = '42501';
  end if;
  update app.announcements a
     set status = 'cancelled', cancelled_at = now(), updated_at = now()
   where a.id = p_id and a.status = 'scheduled'
  returning a.id into v_id;
  if v_id is null then
    raise exception 'That one has already gone out or was cancelled.' using errcode = '22023';
  end if;
  perform app.announcement_plan();
  return app.announcement_json(v_id);
end $$;

revoke all on function public.announcement_cancel(uuid) from public, anon, authenticated;
grant execute on function public.announcement_cancel(uuid) to authenticated;


-- ---------------------------------------------------------------------------------------------
-- "Offers & news" for the person signed in (the account panel's switch): on unless turned off.
create or replace function public.my_offers()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select o.offers from app.offer_prefs o where o.email = app.jwt_email()), true)
$$;

revoke all on function public.my_offers() from public, anon, authenticated;
grant execute on function public.my_offers() to authenticated;

create or replace function public.set_my_offers(p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me text := app.jwt_email();
begin
  if v_me is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  insert into app.offer_prefs (email, offers, via)
  values (v_me, coalesce(p_on, true), 'app')
  on conflict (email) do update set offers = excluded.offers, via = excluded.via, updated_at = now();
  return coalesce(p_on, true);
end $$;

revoke all on function public.set_my_offers(boolean) from public, anon, authenticated;
grant execute on function public.set_my_offers(boolean) to authenticated;


-- The email's unsubscribe link (sellio.sg/unsubscribe?t=…), signed in or not: turns that
-- address's Offers & news off (p_on false), or back on. {ok, on, email} with the address shown
-- as "l…@gmail.com"; {ok: false} for a link that isn't one.
create or replace function public.offers_by_token(p_token text, p_on boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then
    return jsonb_build_object('ok', false);
  end if;
  select t.email into v_email from app.offer_tokens t where t.token = p_token;
  if v_email is null then
    return jsonb_build_object('ok', false);
  end if;
  insert into app.offer_prefs (email, offers, via)
  values (v_email, coalesce(p_on, false), 'email')
  on conflict (email) do update set offers = excluded.offers, via = excluded.via, updated_at = now();
  return jsonb_build_object('ok', true, 'on', coalesce(p_on, false), 'email', regexp_replace(v_email, '^(.)[^@]*', '\1…'));
end $$;

revoke all on function public.offers_by_token(text, boolean) from public, anon, authenticated;
grant execute on function public.offers_by_token(text, boolean) to anon, authenticated;


-- ---------------------------------------------------------------------------------------------
-- For the announce-email function (its requests carry the welcome emails' Vault secret).

-- Takes up to p_limit waiting emails (at most 25; tests first, then oldest) and marks them
-- 'sending'; each comes with its address's unsubscribe token (made the first time). Someone who
-- has turned Offers & news off since it was sent is skipped (a test always goes).
create or replace function public.announcement_email_claim(p_secret text, p_limit integer default 10)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if not app.welcome_email_secret_ok(p_secret) then
    return jsonb_build_object('ok', false);
  end if;
  update app.announcement_emails e
     set status = 'skipped'
   where e.status = 'pending'
     and e.announcement_id is not null
     and exists (select 1 from app.offer_prefs o where o.email = e.email and not o.offers);
  with picked as (
    select e.id
      from app.announcement_emails e
     where e.status = 'pending'
     order by (e.announcement_id is not null), e.created_at, e.id
     limit greatest(1, least(coalesce(p_limit, 10), 25))
     for update skip locked
  ), taken as (
    update app.announcement_emails e
       set status = 'sending', attempts = e.attempts + 1, claimed_at = now()
      from picked
     where e.id = picked.id
    returning e.id, e.email, e.title, e.message, e.link, (e.announcement_id is null) as test
  ), made as (
    insert into app.offer_tokens (email)
    select distinct t.email from taken t
    on conflict (email) do nothing
    returning email, token
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'email', t.email, 'title', t.title, 'message', t.message, 'link', t.link, 'test', t.test,
           'token', coalesce(m.token, (select o.token from app.offer_tokens o where o.email = t.email))) order by t.id), '[]'::jsonb)
    into v_rows
    from taken t
    left join made m on m.email = t.email;
  return jsonb_build_object(
    'ok', true,
    'emails', v_rows,
    'pending', (select count(*) from app.announcement_emails e where e.status = 'pending'));
end $$;

revoke all on function public.announcement_email_claim(text, integer) from public, anon, authenticated;
grant execute on function public.announcement_email_claim(text, integer) to service_role;

-- How one went (p_error null: sent).
create or replace function public.announcement_email_done(p_secret text, p_id bigint, p_error text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.welcome_email_secret_ok(p_secret) then
    return false;
  end if;
  update app.announcement_emails
     set status = case when p_error is null then 'sent' else 'failed' end,
         sent_at = case when p_error is null then now() else sent_at end,
         last_error = left(p_error, 500)
   where id = p_id and status = 'sending';
  return found;
end $$;

revoke all on function public.announcement_email_done(text, bigint, text) from public, anon, authenticated;
grant execute on function public.announcement_email_done(text, bigint, text) to service_role;


-- ---------------------------------------------------------------------------------------------
-- Phone alerts: an announcement's notification alerts only when its data says push: true (the
-- person asked for alerts and the admin asked for one). Everything else as before.
create or replace function app.notification_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_secret text;
begin
  begin
    if new.type = 'promotion' and coalesce(new.data ->> 'push', '') <> 'true' then
      return null;
    end if;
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


-- ---------------------------------------------------------------------------------------------
-- The "Sellio has a new app on Google Play" alert of 16 Dec 2026 (8:40 pm), sent by hand before
-- this page existed, so the page shows it and how many read it. It doesn't count toward the
-- 3-day limit (it was news about the app, not an offer).
with sent as (
  insert into app.announcements (title, message, link, audience, countries, push, send_email, status, send_at,
                                 limited, created_by, created_at, updated_at, sent_at, people, phone, inbox, skipped)
  select 'Sellio has a new app on Google Play',
         'Same Sellio, same account. Install it, sign in, then delete the old app.',
         null, 'alerts', '{}', true, false, 'sent', min(n.created_date),
         false, 'leeyq.alvin@gmail.com', min(n.created_date), now(), min(n.created_date), count(*), count(*), 0, 0
    from public.notifications n
   where n.data ->> 'campaign' = 'new-app-2026-12-16'
  having count(*) > 0
  returning id
)
insert into app.announcement_recipients (announcement_id, email, notification_id, push, inbox, created_at)
select sent.id, lower(btrim(n.user_email)), n.id, true, false, n.created_date
  from sent, public.notifications n
 where n.data ->> 'campaign' = 'new-app-2026-12-16';
