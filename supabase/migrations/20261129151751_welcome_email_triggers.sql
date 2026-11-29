-- Welcome emails (Alvin, 29 Nov 2026), part 2: the triggers (part 1: ..._welcome_emails.sql).
-- They queue the email and ask the welcome-email edge function to send it once the change is
-- saved; app.welcome_email_queue decides whether the account gets one. They never stop the change
-- itself: anything that goes wrong is only a warning in the database's log.
--
--   shop:     a free home shop is opened (create_personal_store inserts it).
--   business: a shop becomes a business on a plan: billing_status trial or active, from a shop that
--             wasn't one (complete-onboarding sets it once the plan is in place; a free home shop
--             that moves to a business plan gets it through sync_stripe_billing_state). trial: its
--             free trial (false: paying from the start).
--   buyer:    the account picks Explore and buy (app_users.explore_chosen_at set the first time).

create or replace function app.tenants_welcome_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business_now    boolean;
  v_business_before boolean := false;
begin
  begin
    if new.seller_type = 'individual' then
      if tg_op = 'INSERT' then
        perform app.welcome_email_queue(new.owner_email, 'shop', new.id, null);
      end if;
      return null;
    end if;
    v_business_now := coalesce(new.billing_status, '') in ('trial', 'active');
    if tg_op = 'UPDATE' then
      v_business_before := coalesce(old.seller_type, '') <> 'individual'
                       and coalesce(old.billing_status, '') in ('trial', 'active');
    end if;
    if v_business_now and not v_business_before then
      perform app.welcome_email_queue(new.owner_email, 'business', new.id, new.billing_status = 'trial');
    end if;
  exception when others then
    raise warning 'Sellio: no welcome email for shop % (%)', new.id, sqlerrm;
  end;
  return null;
end $$;

create or replace trigger tenants_welcome_email
  after insert or update of seller_type, billing_status on public.tenants
  for each row execute function app.tenants_welcome_email();

create or replace function app.app_users_welcome_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform app.welcome_email_queue(new.email, 'buyer', null, null);
  exception when others then
    raise warning 'Sellio: no welcome email for account % (%)', new.id, sqlerrm;
  end;
  return null;
end $$;

create or replace trigger app_users_welcome_email
  after update of explore_chosen_at on public.app_users
  for each row when (old.explore_chosen_at is null and new.explore_chosen_at is not null)
  execute function app.app_users_welcome_email();
