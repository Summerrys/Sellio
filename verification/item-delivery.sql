-- Each listing's own ways and delivery charge (Alvin, 1 Jan 2027): every rule of
-- supabase/migrations/20261231182406_item_delivery.sql, in one transaction that ends by raising its results
-- ("TEST RESULTS {passed, failed, failures}"), so nothing stays: its shops, people, items and
-- orders (zz-deal-…@example.com) go with the rest.
-- Live: paste the whole file into the Supabase SQL editor (or execute_sql), after the migration or
-- after its text in the same run.
create function pg_temp.r(p_name text, p_ok boolean, p_got text) returns jsonb language sql as $$
  select jsonb_build_object('name', p_name, 'ok', coalesce(p_ok, false), 'got', p_got)
$$;
create function pg_temp.as_user(p_user uuid, p_email text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    case when p_user is null then '{"role": "anon"}'
                         else json_build_object('sub', p_user, 'email', p_email, 'role', 'authenticated')::text end,
                    true)
$$;
create function pg_temp.line(p_product text, p_qty integer) returns jsonb language sql as $$
  select jsonb_build_object('product_id', p_product, 'quantity', p_qty, 'options', '[]'::jsonb, 'notes', null)
$$;
-- An order of p_items one way: "<total> fee <fee> <fee mode>", or how it was refused.
create function pg_temp.buys(p_shop text, p_way text, p_items jsonb, p_key uuid default gen_random_uuid()) returns text language plpgsql as $$
declare
  v jsonb;
  v_hint text;
  v_detail text;
begin
  v := public.place_shop_order(p_shop, p_items, p_key, p_way, 'zz Buyer Bea', '91234567',
                               case when p_way = 'delivery' then 'zz 1 Test Road, #01-01' end);
  return format('%s fee %s %s', trim_scale((v ->> 'total_amount')::numeric), trim_scale((v #>> '{fulfilment,fee}')::numeric), coalesce(v #>> '{fulfilment,fee_mode}', '-'));
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint, v_detail = pg_exception_detail;
  return format('%s | %s | %s', sqlerrm, v_hint, case when v_hint = 'item_method_unavailable' then v_detail::jsonb ->> 'offers' end);
end $$;
-- What the item page says of an item: "collect" and/or "deliver <fee mode> <fee>[ free from <amount>]".
create function pg_temp.page(p_product text) returns text language sql as $$
  select concat_ws(', ',
    case when (s #>> '{collection,enabled}')::boolean then 'collect' end,
    case when (s #>> '{delivery,enabled}')::boolean
      then concat_ws(' ', 'deliver', s #>> '{delivery,fee_mode}', trim_scale((s #>> '{delivery,fee}')::numeric),
                     case when s #>> '{delivery,free_above}' is not null then 'free from ' || trim_scale((s #>> '{delivery,free_above}')::numeric) end) end)
    from (select public.explore_item(p_product) -> 'selling' as s) i
$$;
-- Which of the test's items a search lists (their names without "zz deal ").
create function pg_temp.finds(p_deal text[]) returns text language sql as $$
  select coalesce(string_agg(replace(product_name, 'zz deal ', ''), ' ' order by product_name), 'none')
    from public.explore_search(p_search := 'zz deal', p_deal := p_deal, p_limit := 60)
$$;

do $test$
declare
  v_res jsonb := '[]'::jsonb;
  v_seller uuid := gen_random_uuid();
  v_buyer uuid := gen_random_uuid();
  v_shop text := gen_random_uuid()::text;
  v_cafe text := gen_random_uuid()::text;
  v_bike text;    -- 2000, collection only
  v_pot text;     -- 100, as the shop
  v_tee text;     -- 10, as the shop
  v_sofa text;    -- 300, its own charge: 50
  v_poster text;  -- 20, delivery only
  v_kopi text;    -- a business's item
  v_key uuid := gen_random_uuid();
  v_got text;
  v_n integer;
begin
  insert into auth.users (id, email) values (v_seller, 'zz-deal-seller@example.com'), (v_buyer, 'zz-deal-buyer@example.com');
  insert into public.tenants (id, name, slug, owner_email, seller_type, status, is_public, currency) values
    (v_shop, 'zz Home Shop', 'zz-deal-' || left(v_shop, 8), 'zz-deal-seller@example.com', 'individual', 'active', true, 'SGD'),
    (v_cafe, 'zz Cafe', 'zz-deal-c-' || left(v_cafe, 8), 'zz-deal-cafe@example.com', 'merchant', 'active', true, 'SGD');
  insert into public.tenant_users (tenant_id, user_email, status, is_owner, user_name) values
    (v_shop, 'zz-deal-seller@example.com', 'active', true, 'zz Seller Sam');
  insert into public.subscriptions (tenant_id, tier, status, current_period_end)
  values (v_cafe, 'starter', 'trial', now() + interval '7 days');
  insert into app.shop_selling (tenant_id, settings_saved, collection_enabled, collection_address, delivery_enabled, delivery_fee_mode, delivery_fee, delivery_free_above)
  values (v_shop, true, true, 'zz 2 Test Road', true, 'extra', 5, 80);
  insert into public.products (tenant_id, name, price, image_url, explore_kind, deal_methods, delivery_charge) values
    (v_shop, 'zz deal bike ', 2000, 'https://example.com/zz.png', 'goods', '{collection}', null) returning id into v_bike;
  insert into public.products (tenant_id, name, price, image_url, explore_kind) values
    (v_shop, 'zz deal pot', 100, 'https://example.com/zz.png', 'goods') returning id into v_pot;
  insert into public.products (tenant_id, name, price, image_url, explore_kind) values
    (v_shop, 'zz deal tee', 10, 'https://example.com/zz.png', 'goods') returning id into v_tee;
  insert into public.products (tenant_id, name, price, image_url, explore_kind, delivery_charge) values
    (v_shop, 'zz deal sofa', 300, 'https://example.com/zz.png', 'goods', 50) returning id into v_sofa;
  insert into public.products (tenant_id, name, price, image_url, explore_kind, deal_methods) values
    (v_shop, 'zz deal poster', 20, 'https://example.com/zz.png', 'goods', '{delivery}') returning id into v_poster;
  -- (a business's item with ways of its own, as one kept from when it was a home shop)
  insert into public.products (tenant_id, name, price, image_url, deal_methods, delivery_charge) values
    (v_cafe, 'zz deal kopi', 2, 'https://example.com/zz.png', '{delivery}', 9) returning id into v_kopi;
  perform pg_temp.as_user(v_buyer, 'zz-deal-buyer@example.com');

  -- ── The item page ───────────────────────────────────────────────────────────────────────
  v_got := pg_temp.page(v_bike);
  v_res := v_res || pg_temp.r('item page: a collection only item', v_got = 'collect', v_got);
  v_got := pg_temp.page(v_pot);
  v_res := v_res || pg_temp.r('item page: an item as the shop', v_got = 'collect, deliver extra 5 free from 80', v_got);
  v_got := pg_temp.page(v_sofa);
  v_res := v_res || pg_temp.r('item page: an item with its own charge, never free', v_got = 'collect, deliver extra 50', v_got);
  v_got := pg_temp.page(v_poster);
  v_res := v_res || pg_temp.r('item page: a delivery only item', v_got = 'deliver extra 5 free from 80', v_got);
  v_got := coalesce((public.explore_item(v_kopi) -> 'selling')::text, 'missing');
  v_res := v_res || pg_temp.r('item page: a business''s item has no such options', v_got = 'null', v_got);
  v_got := (public.explore_item(v_pot) -> 'selling')::text;
  v_res := v_res || pg_temp.r('item page: an item as the shop says exactly what the shop says', v_got = public.get_shop_selling(v_shop)::text, v_got);

  -- ── Search's Meet-up / Delivery filter ──────────────────────────────────────────────────
  v_got := pg_temp.finds(null);
  v_res := v_res || pg_temp.r('search, no filter: everything', v_got = 'bike kopi poster pot sofa tee', v_got);
  v_got := pg_temp.finds('{meetup}');
  v_res := v_res || pg_temp.r('search, Meet-up: not the delivery only item', v_got = 'bike kopi pot sofa tee', v_got);
  v_got := pg_temp.finds('{delivery}');
  v_res := v_res || pg_temp.r('search, Delivery: not the collection only item', v_got = 'poster pot sofa tee', v_got);
  v_got := pg_temp.finds('{meetup,delivery}');
  v_res := v_res || pg_temp.r('search, either: everything', v_got = 'bike kopi poster pot sofa tee', v_got);

  -- ── Orders: the way ─────────────────────────────────────────────────────────────────────
  v_got := pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_bike, 1)));
  v_res := v_res || pg_temp.r('collection only, by delivery: refused',
    v_got = '"zz deal bike" can only be collected. Choose self-collection, or order it separately. | item_method_unavailable | collection', v_got);
  select count(*) into v_n from public.orders o where o.tenant_id = v_shop;
  v_res := v_res || pg_temp.r('…and no order was kept', v_n = 0, v_n::text);
  v_got := pg_temp.buys(v_shop, 'collection', jsonb_build_array(pg_temp.line(v_bike, 1)));
  v_res := v_res || pg_temp.r('…collected: goes through, no charge', v_got = '2000 fee 0 -', v_got);
  v_got := pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_pot, 1), pg_temp.line(v_bike, 1)));
  v_res := v_res || pg_temp.r('a mixed cart by delivery: refused, naming the item', v_got like '"zz deal bike" can only be collected.%', v_got);
  v_got := pg_temp.buys(v_shop, 'collection', jsonb_build_array(pg_temp.line(v_pot, 1), pg_temp.line(v_bike, 1)));
  v_res := v_res || pg_temp.r('…collected: goes through', v_got = '2100 fee 0 -', v_got);
  v_got := pg_temp.buys(v_shop, 'collection', jsonb_build_array(pg_temp.line(v_poster, 1)));
  v_res := v_res || pg_temp.r('delivery only, by collection: refused',
    v_got = '"zz deal poster" is delivery only. Choose delivery, or order it separately. | item_method_unavailable | delivery', v_got);
  v_got := pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_poster, 1), pg_temp.line(v_bike, 1)));
  v_res := v_res || pg_temp.r('nothing in common: refused by delivery', v_got like '"zz deal bike" can only be collected.%', v_got);
  v_got := pg_temp.buys(v_shop, 'collection', jsonb_build_array(pg_temp.line(v_poster, 1), pg_temp.line(v_bike, 1)));
  v_res := v_res || pg_temp.r('…and by collection', v_got like '"zz deal poster" is delivery only.%', v_got);

  -- ── Orders: the delivery charge ─────────────────────────────────────────────────────────
  v_got := pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_tee, 1)));
  v_res := v_res || pg_temp.r('usual charge, as before', v_got = '15 fee 5 extra', v_got);
  v_got := pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_pot, 1)));
  v_res := v_res || pg_temp.r('usual charge, free from 80, as before', v_got = '100 fee 0 extra', v_got);
  v_got := pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_tee, 8)));
  v_res := v_res || pg_temp.r('…exactly 80: free, as before', v_got = '80 fee 0 extra', v_got);
  v_got := pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_sofa, 1)));
  v_res := v_res || pg_temp.r('its own charge, though the order is over 80', v_got = '350 fee 50 extra', v_got);
  v_got := pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_sofa, 2)));
  v_res := v_res || pg_temp.r('…for each one', v_got = '700 fee 100 extra', v_got);
  v_got := pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_sofa, 1), pg_temp.line(v_sofa, 1)));
  v_res := v_res || pg_temp.r('…also as two lines', v_got = '700 fee 100 extra', v_got);
  v_got := pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_sofa, 1), pg_temp.line(v_tee, 1)));
  v_res := v_res || pg_temp.r('with a usual item: both, and the free amount counts only the usual one', v_got = '365 fee 55 extra', v_got);
  v_got := pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_sofa, 1), pg_temp.line(v_tee, 8)));
  v_res := v_res || pg_temp.r('…the usual items reach 80: only its own', v_got = '430 fee 50 extra', v_got);
  v_got := pg_temp.buys(v_shop, 'collection', jsonb_build_array(pg_temp.line(v_sofa, 1)));
  v_res := v_res || pg_temp.r('collected: no charge', v_got = '300 fee 0 -', v_got);

  -- ── The same order sent again (no answer came back the first time) ──────────────────────
  v_got := pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_sofa, 1)), v_key);
  select count(*) into v_n from public.orders o where o.tenant_id = v_shop;
  update public.products set deal_methods = '{collection}', delivery_charge = 70 where id = v_sofa;
  v_got := v_got || ' then ' || pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_sofa, 1)), v_key);
  v_res := v_res || pg_temp.r('sent again after the seller changed the item: the same order, as it was', v_got = '350 fee 50 extra then 350 fee 50 extra', v_got);
  v_res := v_res || pg_temp.r('…not a second one', v_n = (select count(*) from public.orders o where o.tenant_id = v_shop), v_n::text);
  update public.products set deal_methods = null, delivery_charge = 50 where id = v_sofa;

  -- ── A shop with delivery in its prices ──────────────────────────────────────────────────
  update app.shop_selling set delivery_fee_mode = 'included', delivery_fee = 0, delivery_free_above = null where tenant_id = v_shop;
  v_got := pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_tee, 1)));
  v_res := v_res || pg_temp.r('delivery in the prices, as before', v_got = '10 fee 0 included', v_got);
  v_got := pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_sofa, 1), pg_temp.line(v_tee, 1)));
  v_res := v_res || pg_temp.r('…and an item with its own charge', v_got = '360 fee 50 extra', v_got);
  v_got := pg_temp.page(v_sofa);
  v_res := v_res || pg_temp.r('…which its page says', v_got = 'collect, deliver extra 50', v_got);

  -- ── The shop turns a way off ────────────────────────────────────────────────────────────
  update app.shop_selling set collection_enabled = false where tenant_id = v_shop;
  v_got := pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_bike, 1)));
  v_res := v_res || pg_temp.r('collection off: a collection only item can''t be ordered',
    v_got = '"zz deal bike" can''t be ordered right now. Chat with the seller. | item_method_unavailable | ', v_got);
  v_got := pg_temp.page(v_bike);
  v_res := v_res || pg_temp.r('…its page offers no way', v_got = '', v_got);
  v_got := pg_temp.finds('{meetup}');
  v_res := v_res || pg_temp.r('…and Meet-up doesn''t list it', v_got = 'kopi', v_got);
  update app.shop_selling set collection_enabled = true, delivery_enabled = false where tenant_id = v_shop;
  v_got := pg_temp.page(v_sofa) || ' / ' || pg_temp.page(v_poster);
  v_res := v_res || pg_temp.r('delivery off: off for every item', v_got = 'collect / ', v_got);
  v_got := pg_temp.buys(v_shop, 'delivery', jsonb_build_array(pg_temp.line(v_sofa, 1)));
  v_res := v_res || pg_temp.r('…refused as before', v_got like 'This shop doesn''t deliver.% | method_unavailable | %', v_got);

  -- ── What can be saved, and by whom ──────────────────────────────────────────────────────
  begin
    update public.products set deal_methods = '{}' where id = v_bike;
    v_res := v_res || pg_temp.r('no way at all can''t be saved', false, 'saved');
  exception when check_violation then v_res := v_res || pg_temp.r('no way at all can''t be saved', true, sqlerrm); end;
  begin
    update public.products set deal_methods = '{pigeon}' where id = v_bike;
    v_res := v_res || pg_temp.r('another word can''t be saved', false, 'saved');
  exception when check_violation then v_res := v_res || pg_temp.r('another word can''t be saved', true, sqlerrm); end;
  begin
    update public.products set delivery_charge = 0 where id = v_bike;
    v_res := v_res || pg_temp.r('a charge of 0 can''t be saved', false, 'saved');
  exception when check_violation then v_res := v_res || pg_temp.r('a charge of 0 can''t be saved', true, sqlerrm); end;
  perform pg_temp.as_user(v_seller, 'zz-deal-seller@example.com');
  execute 'set role authenticated';
  update public.products set deal_methods = '{delivery,collection}', delivery_charge = 12.5 where id = v_bike;
  get diagnostics v_n = row_count;
  v_res := v_res || pg_temp.r('the seller changes their own listing', v_n = 1, v_n::text);
  update public.products set deal_methods = '{collection}' where id = v_kopi;
  get diagnostics v_n = row_count;
  v_res := v_res || pg_temp.r('…not another shop''s', v_n = 0, v_n::text);
  execute 'reset role';
  perform pg_temp.as_user(null, null);
  execute 'set role anon';
  select format('%s %s', p.deal_methods, p.delivery_charge) into v_got from public.products p where p.id = v_bike;
  v_res := v_res || pg_temp.r('signed out: the store page can read both', v_got = '{delivery,collection} 12.5', v_got);
  begin
    select p.cost_price into v_n from public.products p where p.id = v_bike;
    v_res := v_res || pg_temp.r('…and still not the cost price', false, 'read');
  exception when insufficient_privilege then v_res := v_res || pg_temp.r('…and still not the cost price', true, sqlstate); end;
  execute 'reset role';

  raise exception 'TEST RESULTS %', jsonb_build_object(
    'passed', (select count(*) from jsonb_array_elements(v_res) e where (e ->> 'ok')::boolean),
    'failed', (select count(*) from jsonb_array_elements(v_res) e where not (e ->> 'ok')::boolean),
    'failures', (select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(v_res) e where not (e ->> 'ok')::boolean));
end
$test$;
