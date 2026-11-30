-- One-off, run on 30 Nov 2026 at Alvin's "proceed" (not a migration: data only, run once).
-- The buyer welcome email for accounts made before the welcome emails began (29 Nov 2026 22:30
-- Singapore, see 20261129145959_welcome_emails.sql) that have no shop of their own: not a shop's
-- owner, not in a shop's team, not a staff login, phone-only or closed account, and with their
-- email confirmed. Each goes out like any welcome email (the welcome-email edge function), with
-- the usual hidden copy to the Vault secret sellio_welcome_copy_to. 16 accounts were queued.
-- app.welcome_emails' unique (user_id, kind) means running it again sends nobody a second one.
with picked as (
  select a.id::text as user_id
    from public.app_users a
   where lower(btrim(a.email)) not like '%@sellio.app'
     and lower(btrim(a.email)) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     and coalesce(a.role, '') <> 'staff'
     and coalesce(a.is_active, true)
     and not exists (select 1 from public.tenants t where lower(btrim(t.owner_email)) = lower(btrim(a.email)))
     and not exists (select 1 from public.tenant_users m where lower(btrim(m.user_email)) = lower(btrim(a.email)))
     and not exists (select 1 from app.account_deletion_requests d where lower(btrim(d.email)) = lower(btrim(a.email)))
     and exists (select 1 from auth.users x where lower(x.email) = lower(btrim(a.email)) and x.email_confirmed_at is not null)
), queued as (
  insert into app.welcome_emails (user_id, kind)
  select user_id, 'buyer' from picked
  on conflict (user_id, kind) do nothing
  returning id
)
select count(*) as queued, count(app.welcome_email_post(id)) as posted from queued;
