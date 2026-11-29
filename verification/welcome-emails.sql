-- The welcome emails in the database (migrations 20261129..._welcome_emails.sql and
-- ..._welcome_email_triggers.sql), on the real database with everything rolled back: it ends by
-- raising "welcome-emails: all N checks passed", which undoes every row it made and every request
-- it queued for pg_net (so nothing is sent). No DELETE. Run it with execute_sql. Before the
-- triggers were on, it was run with the triggers migration put in place of "-- (triggers)" as
-- EXECUTE $mig$...$mig$; (so they were made and undone with the rest).
do $test$
declare
  tag       text := substr(md5(random()::text), 1, 10);
  v_new     text := 'welcome-new-' || tag || '@example.com';
  v_upgrade text := 'welcome-upgrade-' || tag || '@example.com';
  v_buyer   text := 'welcome-buyer-' || tag || '@example.com';
  v_old     text := 'welcome-old-' || tag || '@example.com';
  v_staff   text := 'welcome-staff-' || tag || '@example.com';
  v_phone   text := 'welcome-phone-' || tag || '@sellio.app';
  v_shop    text := gen_random_uuid()::text;
  v_biz     text := gen_random_uuid()::text;
  v_home    text := gen_random_uuid()::text;
  v_oldshop text := gen_random_uuid()::text;
  v_secret  text;
  v_first   bigint;
  v_id      uuid;
  v_claim   jsonb;
  v_checks  integer := 0;
  v_n       integer;
begin
  -- (triggers)
  select coalesce(max(id), 0) into v_first from net.http_request_queue;
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'sellio_welcome_hook';
  if v_secret is null then raise exception 'FAIL: no sellio_welcome_hook secret'; end if;

  insert into public.app_users (email, full_name, role, created_date, language) values
    (v_new, 'Mei <Test>', 'admin', now(), 'zh'),
    (v_upgrade, 'Up Grade', 'admin', now(), null),
    (v_buyer, 'Amir Test', 'admin', now(), 'ms'),
    (v_old, 'Old Timer', 'admin', timestamptz '2026-11-29 22:29:00+08', 'en'),
    (v_staff, 'Staff Test', 'staff', now(), null),
    (v_phone, 'Phone Only', 'admin', now(), null);

  -- 1. A free home shop opened by a new account: one "shop" email, asked for at once.
  insert into public.tenants (id, name, slug, owner_email, seller_type, status, plan, billing_status, is_public)
  values (v_shop, 'Welcome Test ' || tag, 'welcome-test-' || tag, v_new, 'individual', 'suspended', 'free', 'none', false);
  select count(*) into v_n from app.welcome_emails w join public.app_users u on u.id = w.user_id
   where u.email = v_new and w.kind = 'shop' and w.tenant_id = v_shop and w.status = 'pending';
  if v_n <> 1 then raise exception 'FAIL 1: % shop emails queued', v_n; end if;
  select count(*) into v_n from net.http_request_queue q
   where q.id > v_first and q.url = 'https://gzktuteedbtnaxfdylyu.supabase.co/functions/v1/welcome-email'
     and q.headers ->> 'x-sellio-welcome' = v_secret
     and convert_from(q.body, 'UTF8')::jsonb ->> 'id' = (select w.id::text from app.welcome_emails w join public.app_users u on u.id = w.user_id where u.email = v_new and w.kind = 'shop');
  if v_n <> 1 then raise exception 'FAIL 1b: % requests to welcome-email for it', v_n; end if;
  v_checks := v_checks + 2;

  -- 2. A business: nothing while its setup is half-way (no plan yet, as complete-onboarding
  --    inserts it), its email once the plan is in place (trial), and only once.
  insert into public.tenants (id, name, slug, owner_email, status, plan, is_public)
  values (v_biz, 'Welcome Biz ' || tag, 'welcome-biz-' || tag, v_new, 'suspended', 'free', false);
  select count(*) into v_n from app.welcome_emails w join public.app_users u on u.id = w.user_id where u.email = v_new and w.kind = 'business';
  if v_n <> 0 then raise exception 'FAIL 2: a business email before its plan'; end if;
  update public.tenants set billing_status = 'trial', status = 'trial', plan = 'pro' where id = v_biz;
  select count(*) into v_n from app.welcome_emails w join public.app_users u on u.id = w.user_id
   where u.email = v_new and w.kind = 'business' and w.trial and w.tenant_id = v_biz;
  if v_n <> 1 then raise exception 'FAIL 2b: % business emails on its trial', v_n; end if;
  update public.tenants set billing_status = 'active', status = 'active' where id = v_biz;
  update public.tenants set billing_status = 'past_due' where id = v_biz;
  update public.tenants set billing_status = 'active' where id = v_biz;
  select count(*) into v_n from app.welcome_emails w join public.app_users u on u.id = w.user_id where u.email = v_new and w.kind = 'business';
  if v_n <> 1 then raise exception 'FAIL 2c: % business emails after paying and a failed payment', v_n; end if;
  v_checks := v_checks + 3;

  -- 3. A free home shop that moves to a business plan (as sync_stripe_billing_state does it: the
  --    shop first, then its billing): the shop email, then the business one, paying from the start.
  insert into public.tenants (id, name, slug, owner_email, seller_type, status, plan, billing_status, is_public)
  values (v_home, 'Welcome Home ' || tag, 'welcome-home-' || tag, v_upgrade, 'individual', 'suspended', 'free', 'none', false);
  update public.tenants set seller_type = 'merchant', upgraded_from_home_at = now() where id = v_home;
  select count(*) into v_n from app.welcome_emails w join public.app_users u on u.id = w.user_id where u.email = v_upgrade and w.kind = 'business';
  if v_n <> 0 then raise exception 'FAIL 3: a business email before the plan''s status'; end if;
  update public.tenants set billing_status = 'active', status = 'active', plan = 'starter' where id = v_home;
  select count(*) into v_n from app.welcome_emails w join public.app_users u on u.id = w.user_id
   where u.email = v_upgrade and ((w.kind = 'shop') or (w.kind = 'business' and w.trial = false));
  if v_n <> 2 then raise exception 'FAIL 3b: % of the 2 emails (shop, then business paying)', v_n; end if;
  v_checks := v_checks + 2;

  -- 4. Explore and buy picked: the buyer email, once.
  update public.app_users set explore_chosen_at = now() where email = v_buyer;
  update public.app_users set explore_chosen_at = now() + interval '1 minute' where email = v_buyer;
  select count(*) into v_n from app.welcome_emails w join public.app_users u on u.id = w.user_id where u.email = v_buyer and w.kind = 'buyer';
  if v_n <> 1 then raise exception 'FAIL 4: % buyer emails', v_n; end if;
  v_checks := v_checks + 1;

  -- 5. Nobody else: an account from before the welcome emails, a staff login, a phone-only account.
  insert into public.tenants (id, name, slug, owner_email, seller_type, status, plan, billing_status, is_public)
  values (v_oldshop, 'Welcome Old ' || tag, 'welcome-old-' || tag, v_old, 'individual', 'suspended', 'free', 'none', false);
  update public.app_users set explore_chosen_at = now() where email in (v_old, v_staff, v_phone);
  select count(*) into v_n from app.welcome_emails w join public.app_users u on u.id = w.user_id where u.email in (v_old, v_staff, v_phone);
  if v_n <> 0 then raise exception 'FAIL 5: % emails for old, staff or phone-only accounts', v_n; end if;
  v_checks := v_checks + 1;

  -- 6. The function's side: a wrong secret gets nothing; the right one takes the email once, with
  --    its details; a second request finds nothing to send; how it went is noted.
  select w.id into v_id from app.welcome_emails w join public.app_users u on u.id = w.user_id where u.email = v_new and w.kind = 'shop';
  if (public.welcome_email_claim(repeat('0', 64), v_id) ->> 'ok')::boolean then raise exception 'FAIL 6: a wrong secret was let in'; end if;
  if (public.welcome_email_claim('not hex', v_id) ->> 'ok')::boolean then raise exception 'FAIL 6: a malformed secret was let in'; end if;
  v_claim := public.welcome_email_claim(v_secret, v_id);
  if not (v_claim ->> 'claimed')::boolean then raise exception 'FAIL 6b: not taken: %', v_claim; end if;
  if v_claim ->> 'kind' <> 'shop' or v_claim ->> 'language' <> 'zh' or v_claim ->> 'email' <> v_new
     or v_claim ->> 'name' <> 'Mei <Test>' or v_claim -> 'shop' ->> 'name' <> 'Welcome Test ' || tag then
    raise exception 'FAIL 6c: wrong details: %', v_claim;
  end if;
  if (public.welcome_email_claim(v_secret, v_id) ->> 'claimed')::boolean then raise exception 'FAIL 6d: taken twice'; end if;
  if not public.welcome_email_done(v_secret, v_id, null) then raise exception 'FAIL 6e: not noted as sent'; end if;
  if (select status from app.welcome_emails where id = v_id) <> 'sent' then raise exception 'FAIL 6f: not sent'; end if;
  if (public.welcome_email_claim(v_secret, v_id) ->> 'claimed')::boolean then raise exception 'FAIL 6g: a sent one taken again'; end if;
  v_checks := v_checks + 7;

  -- 7. A failed one can be taken again (5 tries at most); the language falls back to English,
  --    or Indonesian for a shop in Indonesia.
  select w.id into v_id from app.welcome_emails w join public.app_users u on u.id = w.user_id where u.email = v_upgrade and w.kind = 'shop';
  v_claim := public.welcome_email_claim(v_secret, v_id);
  if v_claim ->> 'language' <> 'en' then raise exception 'FAIL 7: language %', v_claim ->> 'language'; end if;
  perform public.welcome_email_done(v_secret, v_id, 'SMTP_PASSWORD is not set');
  if (select status || ':' || last_error from app.welcome_emails where id = v_id) <> 'failed:SMTP_PASSWORD is not set' then raise exception 'FAIL 7b'; end if;
  update public.tenants set country = 'Indonesia' where id = v_home;
  v_claim := public.welcome_email_claim(v_secret, v_id);
  if not (v_claim ->> 'claimed')::boolean or v_claim ->> 'language' <> 'id' then raise exception 'FAIL 7c: %', v_claim; end if;
  perform public.welcome_email_done(v_secret, v_id, 'again');
  update app.welcome_emails set attempts = 5 where id = v_id;
  if (public.welcome_email_claim(v_secret, v_id) ->> 'claimed')::boolean then raise exception 'FAIL 7d: a 6th try'; end if;
  v_checks := v_checks + 4;

  -- 8. The test send's settings, and no access for the app itself.
  if not (public.welcome_email_settings(v_secret) ->> 'ok')::boolean then raise exception 'FAIL 8'; end if;
  if has_function_privilege('authenticated', 'public.welcome_email_claim(text, uuid)', 'execute')
     or has_function_privilege('anon', 'public.welcome_email_done(text, uuid, text)', 'execute')
     or has_table_privilege('authenticated', 'app.welcome_emails', 'select') then
    raise exception 'FAIL 8b: the app can reach the welcome emails';
  end if;
  if not has_column_privilege('authenticated', 'public.app_users', 'language', 'update') then raise exception 'FAIL 8c: the app can''t save the language'; end if;
  v_checks := v_checks + 3;

  raise exception 'welcome-emails: all % checks passed (rolled back)', v_checks;
end $test$;
