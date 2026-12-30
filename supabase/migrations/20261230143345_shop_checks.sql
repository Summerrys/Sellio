-- Sellio's check on shops (Alvin, 30 Dec 2026: "As admin I would need to be able to remove a shop from the map too just
-- in case the shop is selling something contraband. Make use of the AI to detect when any contraband items are listed
-- to inform admin so that I can remove the shop temporary to investigate first").
--
-- 1. Pausing a shop. One of Sellio's admins pauses it, and puts it back. While it is paused, app.can_sell says no, which
--    every public place already asks: the map, Explore, the game, the shop's own page, search engines' list, new chats and
--    new orders. Nothing of the shop's is changed or deleted, and its people can't undo it. A business's own counter goes
--    on working (check_order_limit), so a pause made by mistake doesn't close a café's till.
-- 2. The AI's check. An item that is added, or whose name, words, options or photos change, is put on a list, and the
--    check-items edge function looks at it (the AI that reads menu scans). What it finds goes into app.item_flags with a
--    copy of the item as it was, so that the proof stays when the seller edits or deletes it. Something that can't be sold
--    alerts Sellio's admins; when the AI is sure, that one item is also hidden until an admin decides. It never pauses a shop.
--
-- Two functions that exist change: app.can_sell (one more condition) and public.check_order_limit (the counter).

-- ── 1. Pausing ──────────────────────────────────────────────────────────────────────────────────────────────────────

create table app.shop_pauses (
  id        uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants (id) on delete cascade,
  note      text not null check (char_length(note) between 1 and 300), -- what its owner is told
  paused_at timestamptz not null default now(),
  paused_by text not null,
  ended_at  timestamptz, -- when it was put back; null: it is paused now
  ended_by  text
);
comment on table app.shop_pauses is 'Shops Sellio''s admins have paused, and when each was put back. Read and written through functions alone.';
create unique index shop_pauses_now on app.shop_pauses (tenant_id) where ended_at is null;
create index shop_pauses_of on app.shop_pauses (tenant_id);
alter table app.shop_pauses enable row level security;
revoke all on table app.shop_pauses from public, anon, authenticated, service_role;

create function app.shop_paused(p_tenant_id text)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select exists (select 1 from app.shop_pauses p where p.tenant_id = p_tenant_id and p.ended_at is null)
$function$;
revoke all on function app.shop_paused(text) from public;

-- Whether its plan lets it sell (what app.can_sell was).
create function app.plan_can_sell(p_tenant_id text)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select coalesce(app.entitlement(p_tenant_id, 'can_sell'), 'true'::jsonb) <> 'false'::jsonb
$function$;
revoke all on function app.plan_can_sell(text) from public;

create or replace function app.can_sell(p_tenant_id text)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select app.plan_can_sell(p_tenant_id) and not app.shop_paused(p_tenant_id)
$function$;

CREATE OR REPLACE FUNCTION public.check_order_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_plan text := app.tenant_plan(NEW.tenant_id);
  v_max  integer;
  sub    record;
  v_used integer;
  v_reset timestamptz;
begin
  if v_plan is null then
    return NEW;  -- unknown tenant: the FK / place_order rejects it anyway
  end if;

  -- D1: no orders while the store's dashboard is locked (Storefront.jsx
  -- matches on the "Store unavailable" prefix).
  -- A shop Sellio has paused takes no orders from shoppers. Its own people still ring up their counter.
  if not app.plan_can_sell(NEW.tenant_id) or (app.shop_paused(NEW.tenant_id) and not app.is_member(NEW.tenant_id)) then
    raise exception 'Store unavailable: this store is not taking orders right now.'
      using hint = 'store_unavailable';
  end if;

  -- Lapsed store kept selling by a can_sell override: no caps, no counter.
  if v_plan = 'lapsed' then
    return NEW;
  end if;

  -- Personal shops (free) have no subscription row: their count is kept in
  -- app.personal_order_usage, over the same rolling month.
  if v_plan = 'personal' then
    insert into app.personal_order_usage (tenant_id) values (NEW.tenant_id)
      on conflict (tenant_id) do nothing;
    select u.orders_this_period, u.orders_period_reset_at
      into v_used, v_reset
      from app.personal_order_usage u
     where u.tenant_id = NEW.tenant_id
       for update;
    if now() >= v_reset + interval '1 month' then
      update app.personal_order_usage
         set orders_this_period = 0, orders_period_reset_at = now()
       where tenant_id = NEW.tenant_id;
      v_used := 0;
    end if;

    v_max := app.entitlement_limit(NEW.tenant_id, 'max_orders_per_month');
    if v_max is null then
      return NEW;  -- unlimited (not counted, as for subscriptions)
    end if;

    if v_used >= v_max then
      raise exception 'Order limit reached for your plan (% of % used). Please upgrade or contact sellio@apptelier.sg',
        v_used, v_max;
    end if;

    update app.personal_order_usage
       set orders_this_period = orders_this_period + 1
     where tenant_id = NEW.tenant_id;
    return NEW;
  end if;

  select s.id, s.orders_this_period, s.orders_period_reset_at
    into sub
    from public.subscriptions s
   where s.tenant_id = NEW.tenant_id
   for update;
  if not found then
    return NEW;  -- a business store without a subscription row: not capped
  end if;

  -- Rolling monthly reset, independent of Stripe billing cadence (unchanged).
  if sub.orders_period_reset_at is null
     or now() >= sub.orders_period_reset_at + interval '1 month' then
    update public.subscriptions
       set orders_this_period = 0, orders_period_reset_at = now()
     where id = sub.id;
    sub.orders_this_period := 0;
  end if;

  v_max := app.entitlement_limit(NEW.tenant_id, 'max_orders_per_month');
  if v_max is null then
    return NEW;  -- unlimited (counter not incremented, as before)
  end if;

  if sub.orders_this_period >= v_max then
    raise exception 'Order limit reached for your plan (% of % used). Please upgrade or contact sellio@apptelier.sg',
      sub.orders_this_period, v_max;
  end if;

  update public.subscriptions
     set orders_this_period = orders_this_period + 1
   where id = sub.id;
  return NEW;
end
$function$;

-- ── 2. The AI's check ───────────────────────────────────────────────────────────────────────────────────────────────

-- What the AI has to look at again for: the words, the options and the photos, not the price or the stock.
create function app.item_seen(p public.products)
 returns text
 language sql
 stable
 set search_path to ''
as $function$
  select md5(jsonb_build_array(btrim(coalesce(p.name, '')), coalesce(p.description, ''), p.description_doc, coalesce(p.image_url, ''), p.images, p.variants, p.tags, p.food_info)::text)
$function$;
revoke all on function app.item_seen(public.products) from public;

create table app.item_checks (
  product_id text primary key references public.products (id) on delete cascade,
  tenant_id  text not null references public.tenants (id) on delete cascade,
  seen       text not null,
  state      text not null default 'waiting' check (state in ('waiting', 'clear', 'flagged', 'failed')),
  asked_at   timestamptz not null default now(),
  taken_at   timestamptz, -- when the function last took it
  tries      smallint not null default 0,
  checked_at timestamptz
);
comment on table app.item_checks is 'Which items the AI has looked at, as they were then (seen), and which wait.';
create index item_checks_waiting on app.item_checks (asked_at) where state = 'waiting';
create index item_checks_of on app.item_checks (tenant_id);
alter table app.item_checks enable row level security;
revoke all on table app.item_checks from public, anon, authenticated, service_role;

create table app.item_flags (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  text not null references public.tenants (id) on delete cascade,
  product_id text not null, -- (no reference: the flag stays when the seller deletes the item)
  level      text not null check (level in ('banned', 'licence')),
  kind       text not null check (kind in ('vape', 'tobacco', 'drugs', 'medicine', 'gum', 'weapon', 'fake', 'wildlife', 'jammer', 'adult', 'accounts', 'alcohol', 'animal', 'other')),
  reason     text not null check (char_length(reason) between 1 and 400), -- the AI's words
  sure       boolean not null default false,
  seen       text not null,
  item       jsonb not null, -- the item as it was: name, description, price, photos, options, listed_at
  photo      bytea check (octet_length(photo) <= 1500000), -- a copy of its photo
  photo_type text check (photo_type in ('image/jpeg', 'image/png', 'image/webp', 'image/gif')),
  hid        boolean not null default false, -- the item was taken off sale because of this
  flagged_at timestamptz not null default now(),
  told_at    timestamptz, -- when Sellio's admins were alerted
  decided    text check (decided in ('fine', 'kept_off')),
  decided_at timestamptz,
  decided_by text
);
comment on table app.item_flags is 'Items the AI thinks can''t be sold, as they were, and what an admin decided. Read and written through functions alone.';
create unique index item_flags_open on app.item_flags (product_id) where decided is null;
create index item_flags_of on app.item_flags (tenant_id, flagged_at desc);
create index item_flags_product on app.item_flags (product_id);
alter table app.item_flags enable row level security;
revoke all on table app.item_flags from public, anon, authenticated, service_role;

-- The secret the database and the function share. Made here, kept in Vault, never shown.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'sellio_check_hook', 'Sent by app.item_check_call to the check-items edge function, which checks it with app.item_check_secret_ok');

create function app.item_check_secret_ok(p_secret text)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select p_secret is not null and exists (select 1 from vault.decrypted_secrets s where s.name = 'sellio_check_hook' and s.decrypted_secret = p_secret)
$function$;
revoke all on function app.item_check_secret_ok(text) from public;

create function app.item_check_call()
 returns bigint
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_secret text;
begin
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'sellio_check_hook';
  if v_secret is null then return null; end if;
  return net.http_post(
    url := 'https://gzktuteedbtnaxfdylyu.supabase.co/functions/v1/check-items',
    body := '{"go": true}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sellio-check', v_secret),
    timeout_milliseconds := 8000);
end $function$;
revoke all on function app.item_check_call() from public;

-- An item on sale that is new, or not as the AI saw it, is put on the list. Saving an item never fails because of this.
create function app.item_check_ask()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  begin
    if coalesce(new.is_active, true) then
      insert into app.item_checks as c (product_id, tenant_id, seen) values (new.id, new.tenant_id, app.item_seen(new))
      on conflict (product_id) do update
         set tenant_id = excluded.tenant_id, seen = excluded.seen, state = 'waiting', asked_at = now(), taken_at = null, tries = 0
       where c.seen is distinct from excluded.seen or c.state = 'failed';
    end if;
  exception when others then
    raise warning 'Sellio: item % was not put down for checking: %', new.id, sqlerrm;
  end;
  return null;
end $function$;
revoke all on function app.item_check_ask() from public;

-- …and the function is called once for all of them, when what was being saved is saved.
create function app.item_check_kick()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  begin
    if coalesce(current_setting('sellio.item_check_kicked', true), '') <> pg_catalog.txid_current()::text
       and exists (select 1 from app.item_checks c where c.state = 'waiting' and c.taken_at is null) then
      perform pg_catalog.set_config('sellio.item_check_kicked', pg_catalog.txid_current()::text, true);
      perform app.item_check_call();
    end if;
  exception when others then
    raise warning 'Sellio: the item check was not started: %', sqlerrm;
  end;
  return null;
end $function$;
revoke all on function app.item_check_kick() from public;

create trigger products_item_check
  after insert or update of name, description, description_doc, image_url, images, variants, tags, food_info, is_active on public.products
  for each row execute function app.item_check_ask();
create trigger products_item_check_go
  after insert or update of name, description, description_doc, image_url, images, variants, tags, food_info, is_active on public.products
  for each statement execute function app.item_check_kick();

-- An item an admin hasn't cleared doesn't go back on sale as it was. Changed, it may, and the AI looks at it again.
create function app.item_held()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if coalesce(new.is_active, true) and not coalesce(old.is_active, true)
     and exists (select 1 from app.item_flags f
                  where f.product_id = new.id and f.seen = app.item_seen(new)
                    and ((f.decided is null and f.hid) or f.decided = 'kept_off')) then
    raise exception 'Sellio is checking this item, so it can''t go on sale yet.' using errcode = '42501', hint = 'item_held';
  end if;
  return new;
end $function$;
revoke all on function app.item_held() from public;
create trigger products_item_held before update of is_active on public.products for each row execute function app.item_held();

-- What it is, in an alert.
create function app.item_flag_words(p_kind text)
 returns text
 language sql
 immutable
 set search_path to ''
as $function$
  select case p_kind when 'vape' then 'a vape' when 'tobacco' then 'tobacco' when 'drugs' then 'drugs' when 'medicine' then 'a prescription medicine'
                     when 'gum' then 'chewing gum' when 'weapon' then 'a weapon' when 'fake' then 'a fake' when 'wildlife' then 'protected wildlife'
                     when 'jammer' then 'a signal jammer' when 'adult' then 'an obscene item' when 'accounts' then 'accounts or SIM cards'
                     else 'something that can''t be sold' end
$function$;
revoke all on function app.item_flag_words(text) from public;

-- The function takes items to look at. One that it took and never answered for is given again after 3 minutes, 5 times.
create function public.item_checks_take(p_secret text, p_limit integer default 10)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_items jsonb;
begin
  if not app.item_check_secret_ok(p_secret) then return jsonb_build_object('ok', false); end if;
  update app.item_checks c set state = 'failed'
   where c.state = 'waiting' and c.tries >= 5 and c.taken_at < now() - interval '3 minutes';
  with mine as (
    select c.product_id from app.item_checks c
     where c.state = 'waiting' and c.tries < 5 and (c.taken_at is null or c.taken_at < now() - interval '3 minutes')
     order by c.asked_at, c.product_id
     limit least(greatest(coalesce(p_limit, 10), 1), 20)
       for update skip locked
  ), taken as (
    update app.item_checks c set taken_at = now(), tries = c.tries + 1 from mine m where c.product_id = m.product_id
    returning c.product_id, c.seen, c.tries
  )
  select jsonb_agg(jsonb_build_object(
           'product_id', p.id, 'seen', k.seen, 'tries', k.tries, 'name', btrim(p.name), 'description', p.description, 'price', p.price,
           'currency', coalesce(t.currency, 'SGD'), 'image_url', p.image_url, 'images', p.images, 'description_doc', p.description_doc,
           'variants', p.variants, 'tags', p.tags, 'food_info', p.food_info, 'listed_at', p.created_date,
           'shop', btrim(t.name), 'seller', coalesce(t.seller_type, 'merchant'), 'industry', t.industry, 'country', coalesce(t.country, 'Singapore')))
    into v_items
    from taken k join public.products p on p.id = k.product_id join public.tenants t on t.id = p.tenant_id;
  return jsonb_build_object('ok', true, 'items', coalesce(v_items, '[]'::jsonb));
end $function$;
revoke all on function public.item_checks_take(text, integer) from public, anon, authenticated;
grant execute on function public.item_checks_take(text, integer) to service_role;

-- …and gives its answer for one. An item that has changed meanwhile, or is gone, is left: it is on the list again as it is now.
create function public.item_check_save(p_secret text, p_product_id text, p_seen text, p_verdict text, p_kind text default null, p_reason text default null,
                                       p_sure boolean default false, p_item jsonb default null, p_photo text default null, p_photo_type text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  c app.item_checks%rowtype;
  f app.item_flags%rowtype;
  v_photo bytea;
begin
  if not app.item_check_secret_ok(p_secret) then return jsonb_build_object('ok', false); end if;
  if p_verdict is null or p_verdict not in ('clear', 'banned', 'licence') then raise exception 'Unknown verdict: %', p_verdict using errcode = '22023'; end if;
  select * into c from app.item_checks x where x.product_id = p_product_id for update;
  if not found or c.seen <> p_seen or c.state <> 'waiting' then return jsonb_build_object('ok', true, 'saved', false); end if;
  if p_verdict = 'clear' then
    update app.item_checks x set state = 'clear', checked_at = now(), taken_at = null where x.product_id = p_product_id;
    return jsonb_build_object('ok', true, 'saved', true);
  end if;
  begin
    v_photo := decode(p_photo, 'base64');
    if octet_length(v_photo) > 1500000 then v_photo := null; end if;
  exception when others then v_photo := null;
  end;
  insert into app.item_flags as g (tenant_id, product_id, level, kind, reason, sure, seen, item, photo, photo_type)
  values (c.tenant_id, p_product_id, p_verdict, p_kind, left(coalesce(nullif(btrim(p_reason), ''), 'The AI gave no reason.'), 400), coalesce(p_sure, false), p_seen,
          coalesce(p_item, '{}'::jsonb), v_photo, case when v_photo is not null then p_photo_type end)
  on conflict (product_id) where decided is null do update
     set level = excluded.level, kind = excluded.kind, reason = excluded.reason, sure = excluded.sure, seen = excluded.seen, item = excluded.item,
         photo = coalesce(excluded.photo, g.photo), photo_type = coalesce(excluded.photo_type, g.photo_type), flagged_at = now(), told_at = null
  returning * into f;
  update app.item_checks x set state = 'flagged', checked_at = now(), taken_at = null where x.product_id = p_product_id;
  if p_verdict = 'banned' and coalesce(p_sure, false) then
    update public.products p set is_active = false where p.id = p_product_id and coalesce(p.is_active, true);
    if found then update app.item_flags g set hid = true where g.id = f.id; end if;
  end if;
  return jsonb_build_object('ok', true, 'saved', true, 'flag_id', f.id);
end $function$;
revoke all on function public.item_check_save(text, text, text, text, text, text, boolean, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.item_check_save(text, text, text, text, text, text, boolean, jsonb, text, text) to service_role;

-- One alert a shop, for all that was found in one go: to Sellio's admins, and to its owner when something was hidden.
create function public.item_flags_tell(p_secret text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  s record;
  v_told integer := 0;
begin
  if not app.item_check_secret_ok(p_secret) then return jsonb_build_object('ok', false); end if;
  for s in
    with told as (
      update app.item_flags f set told_at = now() where f.told_at is null and f.decided is null and f.level = 'banned'
      returning f.tenant_id, f.kind, f.hid, coalesce(nullif(f.item ->> 'name', ''), 'An item') as name
    )
    select k.tenant_id, btrim(t.name) as shop, count(*) as n, count(*) filter (where k.hid) as hidden, min(k.kind) as kind, min(k.name) as name,
           string_agg(k.name, ', ' order by k.name) filter (where k.hid) as hidden_names
      from told k join public.tenants t on t.id = k.tenant_id group by k.tenant_id, t.name
  loop
    insert into public.notifications (user_email, type, title, message, data, link, priority)
    select a.email, 'item_flagged',
           case when s.n = 1 then 'Check this item: looks like ' || app.item_flag_words(s.kind) else 'Check ' || s.n || ' items at ' || left(s.shop, 60) end,
           left(case when s.n = 1 then '“' || s.name || '” at ' || s.shop || '.' else 'The AI thinks they can''t be sold.' end
                || case when s.hidden = 0 then ' Still on sale.' when s.hidden = s.n then ' Hidden until you decide.' else ' ' || s.hidden || ' hidden until you decide.' end, 2000),
           jsonb_build_object('shop_id', s.tenant_id), '/admin/shops', 'high'
      from app.sellio_admin_emails() a(email);
    if s.hidden > 0 then
      insert into public.notifications (user_email, type, title, message, data, link, priority)
      select o.e, 'item_hidden', 'Sellio is checking an item', left('“' || s.hidden_names || '” is hidden from shoppers until we''ve looked at it. The rest of your shop is open. Questions? hello@sellio.sg', 2000),
             jsonb_build_object('shop_id', s.tenant_id), '/explore/listings', 'normal'
        from app.referral_owner_emails(s.tenant_id) o(e);
    end if;
    v_told := v_told + 1;
  end loop;
  return jsonb_build_object('ok', true, 'shops', v_told);
end $function$;
revoke all on function public.item_flags_tell(text) from public, anon, authenticated;
grant execute on function public.item_flags_tell(text) to service_role;

-- Every 10 minutes: items still waiting are asked for again, and once a day the admins hear when the check isn't working.
create function app.item_check_sweep()
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_stuck integer;
begin
  if exists (select 1 from app.item_checks c where c.state = 'waiting' and c.asked_at < now() - interval '2 minutes' and (c.taken_at is null or c.taken_at < now() - interval '3 minutes')) then
    perform app.item_check_call();
  end if;
  select count(*) into v_stuck from app.item_checks c where c.state = 'failed' or (c.state = 'waiting' and c.asked_at < now() - interval '1 hour');
  if v_stuck > 0 and not exists (select 1 from public.notifications n where n.type = 'item_check_down' and n.created_date > now() - interval '24 hours') then
    insert into public.notifications (user_email, type, title, message, link, priority)
    select a.email, 'item_check_down', 'The AI check isn''t working', v_stuck || case when v_stuck = 1 then ' item hasn''t' else ' items haven''t' end || ' been checked. Look at them yourself, and check the AI account.', '/admin/shops', 'high'
      from app.sellio_admin_emails() a(email);
  end if;
end $function$;
revoke all on function app.item_check_sweep() from public;
select cron.schedule('sellio-item-checks', '*/10 * * * *', 'select app.item_check_sweep()');

-- ── For the shop's own people ───────────────────────────────────────────────────────────────────────────────────────

create function public.my_shop_notice(p_tenant_id text)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select case when app.is_member(p_tenant_id) then jsonb_build_object(
    'paused', (select jsonb_build_object('at', p.paused_at, 'note', p.note) from app.shop_pauses p where p.tenant_id = p_tenant_id and p.ended_at is null),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', f.product_id, 'name', coalesce(btrim(x.name), f.item ->> 'name')) order by f.flagged_at)
                         from app.item_flags f join public.products x on x.id = f.product_id
                        where f.tenant_id = p_tenant_id and f.decided is null and f.hid), '[]'::jsonb)) end
$function$;
revoke all on function public.my_shop_notice(text) from public, anon;
grant execute on function public.my_shop_notice(text) to authenticated;

-- ── For Sellio's admins ─────────────────────────────────────────────────────────────────────────────────────────────

create function app.need_sellio_admin()
 returns text
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
begin
  if not app.is_sellio_admin() then
    raise exception 'This is for Sellio''s admins.' using errcode = '42501', hint = 'not_admin';
  end if;
  return app.jwt_email();
end $function$;
revoke all on function app.need_sellio_admin() from public;

-- A shop as the admin's page shows it.
create function app.admin_shop_row(p_tenant_id text)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select jsonb_build_object('tenant_id', t.id, 'name', btrim(t.name), 'slug', t.slug, 'logo_url', t.logo_url, 'type', coalesce(t.seller_type, 'merchant'),
                            'area', s.area, 'currency', coalesce(t.currency, 'SGD'), 'country', t.country, 'paused', app.shop_paused(t.id))
    from public.tenants t left join app.shop_places s on s.tenant_id = t.id where t.id = p_tenant_id
$function$;
revoke all on function app.admin_shop_row(text) from public;

create function app.admin_flag_rows(p_tenant_id text)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', f.id, 'product_id', f.product_id, 'level', f.level, 'kind', f.kind, 'reason', f.reason, 'sure', f.sure,
           'name', coalesce(f.item ->> 'name', 'An item'), 'description', f.item ->> 'description', 'price', f.item -> 'price', 'listed_at', coalesce(f.item ->> 'listed_at', f.flagged_at::text),
           'photo', case when f.photo is not null then 'data:' || f.photo_type || ';base64,' || replace(encode(f.photo, 'base64'), E'\n', '') else f.item -> 'photos' ->> 0 end,
           'photos', coalesce(f.item -> 'photos', '[]'::jsonb),
           'hidden', not exists (select 1 from public.products p where p.id = f.product_id and coalesce(p.is_active, true)),
           'gone', not exists (select 1 from public.products p where p.id = f.product_id),
           'changed', exists (select 1 from public.products p where p.id = f.product_id and app.item_seen(p) <> f.seen)) order by f.level, f.flagged_at desc), '[]'::jsonb)
    from app.item_flags f where f.tenant_id = p_tenant_id and f.decided is null
$function$;
revoke all on function app.admin_flag_rows(text) from public;

create function public.admin_shops_to_check()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
begin
  perform app.need_sellio_admin();
  return jsonb_build_object(
    'to_check', (select coalesce(jsonb_agg(app.admin_shop_row(x.tenant_id) || jsonb_build_object('items', app.admin_flag_rows(x.tenant_id)) order by x.worst, x.last desc), '[]'::jsonb)
                   from (select f.tenant_id, min(f.level) as worst, max(f.flagged_at) as last from app.item_flags f
                          where f.decided is null and not app.shop_paused(f.tenant_id) group by f.tenant_id order by 2, 3 desc limit 50) x),
    'paused', (select coalesce(jsonb_agg(app.admin_shop_row(p.tenant_id) || jsonb_build_object(
                        'paused_at', p.paused_at, 'paused_by', p.paused_by, 'note', p.note, 'since', t.created_date, 'items', app.admin_flag_rows(p.tenant_id),
                        'owner', (select jsonb_build_object('name', coalesce(nullif(btrim(u.full_name), ''), btrim(t.name)), 'email', lower(btrim(t.owner_email)), 'phone', coalesce(nullif(btrim(u.phone), ''), nullif(btrim(t.phone), '')))
                                    from (select 1) one left join public.app_users u on lower(u.email) = lower(btrim(t.owner_email)) limit 1),
                        'orders', (select count(distinct i.order_id) from public.order_items i join app.item_flags f on f.product_id = i.product_id and f.decided is null and f.tenant_id = p.tenant_id where i.tenant_id = p.tenant_id))
                      order by p.paused_at desc), '[]'::jsonb)
                 from app.shop_pauses p join public.tenants t on t.id = p.tenant_id where p.ended_at is null),
    'off_map', (select coalesce(jsonb_agg(app.admin_shop_row(s.tenant_id) || jsonb_build_object('off_at', s.off_at) order by s.off_at desc), '[]'::jsonb)
                  from app.shop_places s where s.off_at is not null and not app.shop_paused(s.tenant_id)),
    'unchecked', (select count(*) from app.item_checks c where c.state = 'failed' or (c.state = 'waiting' and c.asked_at < now() - interval '1 hour')));
end $function$;
revoke all on function public.admin_shops_to_check() from public, anon;
grant execute on function public.admin_shops_to_check() to authenticated;

create function public.admin_find_shops(p_search text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare v_words text := nullif(btrim(coalesce(p_search, '')), '');
begin
  perform app.need_sellio_admin();
  if v_words is null then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(app.admin_shop_row(x.id) order by x.starts desc, x.name), '[]'::jsonb)
            from (select t.id, lower(btrim(t.name)) as name, starts_with(lower(btrim(t.name)), lower(v_words)) as starts
                    from public.tenants t where t.id = v_words or position(lower(v_words) in lower(t.name)) > 0
                   order by 3 desc, 2 limit 10) x);
end $function$;
revoke all on function public.admin_find_shops(text) from public, anon;
grant execute on function public.admin_find_shops(text) to authenticated;

create function public.admin_pause_shop(p_tenant_id text, p_note text)
 returns boolean
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_admin text := app.need_sellio_admin();
  v_note text := left(coalesce(nullif(btrim(regexp_replace(coalesce(p_note, ''), '[[:cntrl:]]+', ' ', 'g')), ''), 'We’re checking your shop.'), 300);
begin
  if not exists (select 1 from public.tenants t where t.id = p_tenant_id) then
    raise exception 'Shop not found.' using errcode = '22023', hint = 'not_a_shop';
  end if;
  insert into app.shop_pauses (tenant_id, note, paused_by) values (p_tenant_id, v_note, v_admin) on conflict (tenant_id) where ended_at is null do nothing;
  if not found then return false; end if; -- (paused already)
  begin
    insert into public.notifications (user_email, type, title, message, data, link, priority)
    select o.e, 'shop_paused', 'Sellio has paused your shop', left(v_note || ' Shoppers can''t see your shop or order from it for now. Questions? hello@sellio.sg', 2000),
           jsonb_build_object('shop_id', p_tenant_id), '/explore/listings', 'high'
      from app.referral_owner_emails(p_tenant_id) o(e);
  exception when others then raise warning 'The shop was not told that it is paused: %', sqlerrm;
  end;
  return true;
end $function$;
revoke all on function public.admin_pause_shop(text, text) from public, anon;
grant execute on function public.admin_pause_shop(text, text) to authenticated;

-- What was decided about flags: 'fine' puts an item it had hidden back on sale and lets go of its photos;
-- 'kept_off' takes it off sale, and it stays off as it is.
create function app.item_flags_decide(p_ids uuid[], p_decided text, p_admin text)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  f app.item_flags%rowtype;
  v_n integer := 0;
begin
  for f in select * from app.item_flags x where x.id = any(p_ids) and x.decided is null for update loop
    update app.item_flags x set decided = p_decided, decided_at = now(), decided_by = p_admin,
           photo = case when p_decided = 'fine' then null else x.photo end, photo_type = case when p_decided = 'fine' then null else x.photo_type end,
           item = case when p_decided = 'fine' then x.item - 'photos' else x.item end
     where x.id = f.id;
    if p_decided = 'fine' then
      update app.item_checks c set state = 'clear', checked_at = now() where c.product_id = f.product_id and c.seen = f.seen and c.state = 'flagged';
      if f.hid then update public.products p set is_active = true where p.id = f.product_id and not coalesce(p.is_active, true); end if;
    else
      update public.products p set is_active = false where p.id = f.product_id and coalesce(p.is_active, true) and app.item_seen(p) = f.seen;
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $function$;
revoke all on function app.item_flags_decide(uuid[], text, text) from public;

create function public.admin_items_fine(p_flag_ids uuid[])
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_admin text := app.need_sellio_admin();
  v_back jsonb;
  v_n integer;
begin
  select jsonb_object_agg(x.tenant_id, x.names) into v_back
    from (select f.tenant_id, string_agg(coalesce(f.item ->> 'name', 'An item'), ', ' order by f.flagged_at) as names
            from app.item_flags f where f.id = any(p_flag_ids) and f.decided is null and f.hid group by f.tenant_id) x;
  v_n := app.item_flags_decide(p_flag_ids, 'fine', v_admin);
  begin
    insert into public.notifications (user_email, type, title, message, data, link, priority)
    select o.e, 'item_back', 'Your item is back on sale', left('We''ve looked at “' || b.names || '”, and it''s fine.', 2000), jsonb_build_object('shop_id', b.tenant_id), '/explore/listings', 'normal'
      from jsonb_each_text(coalesce(v_back, '{}'::jsonb)) b(tenant_id, names) cross join lateral app.referral_owner_emails(b.tenant_id) o(e);
  exception when others then raise warning 'The shop was not told that its item is back: %', sqlerrm;
  end;
  return v_n;
end $function$;
revoke all on function public.admin_items_fine(uuid[]) from public, anon;
grant execute on function public.admin_items_fine(uuid[]) to authenticated;

create function public.admin_resume_shop(p_tenant_id text, p_keep_items_off boolean default true)
 returns boolean
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_admin text := app.need_sellio_admin();
begin
  update app.shop_pauses p set ended_at = now(), ended_by = v_admin where p.tenant_id = p_tenant_id and p.ended_at is null;
  if not found then return false; end if;
  perform app.item_flags_decide(array(select f.id from app.item_flags f where f.tenant_id = p_tenant_id and f.decided is null), case when coalesce(p_keep_items_off, true) then 'kept_off' else 'fine' end, v_admin);
  begin
    insert into public.notifications (user_email, type, title, message, data, link, priority)
    select o.e, 'shop_back', 'Your shop is back on sale', 'We''ve finished checking. Shoppers can see your shop and order from it again.', jsonb_build_object('shop_id', p_tenant_id), '/explore/listings', 'high'
      from app.referral_owner_emails(p_tenant_id) o(e);
  exception when others then raise warning 'The shop was not told that it is back: %', sqlerrm;
  end;
  return true;
end $function$;
revoke all on function public.admin_resume_shop(text, boolean) from public, anon;
grant execute on function public.admin_resume_shop(text, boolean) to authenticated;
