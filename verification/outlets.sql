-- Outlets (supabase/migrations/*_outlets.sql, *_outlet_pictures.sql), run live and rolled back: it
-- ends with an exception, so nothing it makes stays. Pass: the error reads "OUTLET TESTS PASSED".
-- No DELETE here (the connector would ask to confirm). The pictures in storage are stand-in rows in
-- storage.objects (no files), rolled back with the rest.
do $$
declare
  v_main text := 'outlet-test-main-' || substr(md5(random()::text), 1, 8);
  v_email text := 'outlet-test-' || substr(md5(random()::text), 1, 8) || '@example.com';
  v_prefix text := app.product_photo_prefix();
  v_owner_role text;
  v_cat1 text; v_cat2 text;
  v_p1 text; v_p2 text; v_p3 text;
  v_res jsonb;
  v_res2 jsonb;
  v_outlet text;
  v_row record;
  v_n integer;
  v_failed boolean;
  v_hint text;
  v_mine jsonb;
  v_new text;
  v_plan jsonb;
begin
  -- A Professional shop in its trial, like Kopi's Yard (no welcome email: billing_status none).
  insert into public.app_users (email, full_name, role, onboarding_completed, tenant_id) values (v_email, 'Outlet Tester', 'manager', true, null);
  insert into public.tenants (id, name, slug, owner_email, industry, status, plan, billing_status, seller_type, country, currency,
                              settings, payment_qr_url, logo_url, is_public)
  values (v_main, 'Outlet Test Cafe', v_main, v_email, 'f&b', 'trial', 'pro', 'none', 'merchant', 'Singapore', 'SGD',
          '{"branch_name": "Bugis", "tax_rate": 9, "tax_inclusive": false}', v_prefix || v_main || '/payment-qr/qr.png',
          v_prefix || v_main || '/logo/logo.png', true);
  update public.app_users set tenant_id = v_main where email = v_email;
  insert into public.subscriptions (tenant_id, tier, billing_cycle, status, amount, currency, current_period_start, current_period_end,
                                    stripe_subscription_id, stripe_customer_id, stripe_price_id)
  values (v_main, 'pro', 'monthly', 'trial', 119, 'SGD', now() - interval '5 days', now() + interval '2 days',
          'sub_outlet_test_' || v_main, 'cus_outlet_test_' || v_main, 'price_1UQssiRF2IZPNHjuRjRWx7sP');
  insert into public.roles (tenant_id, name, slug, permissions, is_system, description)
  values (v_main, 'Owner', 'owner', '["*"]', true, 'Owner') returning id into v_owner_role;
  insert into public.roles (tenant_id, name, slug, permissions, is_system, description)
  values (v_main, 'Barista', 'barista', '["orders.view","orders.edit"]', false, 'Custom role');
  insert into public.tenant_users (tenant_id, user_email, role_id, role_name, status, is_owner, user_name, user_phone)
  values (v_main, v_email, v_owner_role, 'Owner', 'active', true, 'Outlet Tester', '+6581234567');
  insert into public.theme_configs (tenant_id, primary_color, accent_color, color_set_name) values (v_main, '#123456', '#654321', 'Mine');
  insert into public.storefront_configs (tenant_id, banner_headline, banner_bg_image_url) values (v_main, 'Hello', v_prefix || v_main || '/banner/b.jpg');
  insert into public.business_hours (tenant_id, day_of_week, open_time, close_time, is_closed)
  values (v_main, 'monday', '08:00', '20:00', false), (v_main, 'sunday', null, null, true);
  insert into public.categories (tenant_id, name, slug, sort_order) values (v_main, 'Coffee', 'coffee', 1) returning id into v_cat1;
  insert into public.categories (tenant_id, name, slug, sort_order) values (v_main, 'Toast', 'toast', 2) returning id into v_cat2;
  insert into public.products (tenant_id, category_id, name, slug, price, image_url, images, stock_quantity, track_inventory, description_doc)
  values (v_main, v_cat1, 'Kopi O', 'kopi-o', 1.8, v_prefix || v_main || '/products/kopi.jpg',
          jsonb_build_array(v_prefix || v_main || '/products/kopi-2.jpg'), 40, true,
          jsonb_build_object('version', 1, 'blocks', jsonb_build_array(
            jsonb_build_object('type', 'paragraph', 'text', jsonb_build_array(jsonb_build_object('text', 'Strong and black.'))),
            jsonb_build_object('type', 'photo', 'url', v_prefix || v_main || '/descriptions/pour.jpg', 'width', 100, 'ratio', 1.5),
            jsonb_build_object('type', 'bullets', 'items', jsonb_build_array(jsonb_build_array(jsonb_build_object('text', 'No sugar'))))))) returning id into v_p1;
  insert into public.products (tenant_id, category_id, name, slug, price) values (v_main, v_cat1, 'Kopi C', 'kopi-c', 2.0) returning id into v_p2;
  insert into public.products (tenant_id, category_id, name, slug, price) values (v_main, v_cat2, 'Kaya Toast', 'kaya-toast', 3.2) returning id into v_p3;
  insert into public.product_variants (tenant_id, product_id, name, type, price_modifier) values
    (v_main, v_p1, 'Large', 'size', 0.5), (v_main, v_p2, 'Iced', 'other', 0.3);
  insert into public.inventory_items (tenant_id, product_id, current_stock, low_stock_threshold, unit, par_level)
  values (v_main, v_p1, 40, 7, 'cups', 30);
  insert into public.suppliers (tenant_id, name, phone, product_categories) values (v_main, 'Bean Co', '+6561234567', array['coffee']);

  -- The main's pictures in storage; what add-outlet would copy for request req-1.
  insert into storage.objects (bucket_id, name) values
    ('product-images', v_main || '/logo/logo.png'), ('product-images', v_main || '/payment-qr/qr.png'),
    ('product-images', v_main || '/banner/b.jpg'), ('product-images', v_main || '/products/kopi.jpg'),
    ('product-images', v_main || '/products/kopi-2.jpg'), ('product-images', v_main || '/descriptions/pour.jpg');
  v_new := app.outlet_id_for(v_main, 'req-1');
  assert v_new ~ '^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$', 'outlet id ' || coalesce(v_new, 'null');
  v_plan := public.outlet_picture_plan(v_main, v_main, 'req-1');
  assert v_plan ->> 'outletId' = v_new, 'plan for the same outlet: ' || v_plan::text;
  assert (select array_agg(p ->> 'from' order by p ->> 'from') from jsonb_array_elements(v_plan -> 'pictures') p)
       = array[v_main || '/banner/b.jpg', v_main || '/descriptions/pour.jpg', v_main || '/logo/logo.png',
               v_main || '/payment-qr/qr.png', v_main || '/products/kopi-2.jpg', v_main || '/products/kopi.jpg'],
    'every picture the outlet will show: ' || v_plan::text;
  assert exists (select 1 from jsonb_array_elements(v_plan -> 'pictures') p
                  where p ->> 'from' = v_main || '/products/kopi.jpg' and p ->> 'to' = v_new || '/products/kopi.jpg'), 'same name, its folder';
  -- add-outlet copies them; here all but the extra photo and the banner (a failed copy).
  insert into storage.objects (bucket_id, name) values
    ('product-images', v_new || '/logo/logo.png'), ('product-images', v_new || '/payment-qr/qr.png'),
    ('product-images', v_new || '/products/kopi.jpg'), ('product-images', v_new || '/descriptions/pour.jpg');

  -- 1. Adding an outlet with a copy of the main's menu.
  v_res := public.create_outlet(v_main, '  Jurong   East ', 'JEM, #B1-12', v_main, v_email, 'req-1');
  assert (v_res ->> 'created')::boolean, 'created: ' || v_res::text;
  v_outlet := v_res ->> 'id';
  assert v_outlet = v_new, 'the id add-outlet copied the pictures for';
  assert v_res ->> 'outletName' = 'Jurong East', 'name tidied: ' || v_res::text;
  assert (v_res ->> 'items')::int = 3, 'three items copied: ' || v_res::text;

  select * into v_row from public.tenants where id = v_outlet;
  assert v_row.main_tenant_id = v_main, 'linked to its main';
  assert v_row.name = 'Outlet Test Cafe' and v_row.outlet_name = 'Jurong East', 'brand + outlet name';
  assert v_row.slug = 'outlet-test-cafe-jurong-east' or v_row.slug like 'outlet-test-cafe-jurong-east-%', 'slug ' || v_row.slug;
  assert v_row.address = 'JEM, #B1-12', 'address';
  assert v_row.is_public = false, 'off Explore until the owner turns it on';
  assert v_row.status = 'trial' and v_row.billing_status = 'trial' and v_row.plan = 'pro', 'plan state from main: ' || v_row.status || '/' || v_row.billing_status || '/' || v_row.plan;
  assert v_row.owner_email = v_email and v_row.stripe_customer_id is null, 'owner, no Stripe customer';
  assert v_row.settings ->> 'branch_name' = 'Jurong East' and (v_row.settings ->> 'tax_rate')::int = 9, 'settings: ' || v_row.settings::text;
  assert v_row.payment_qr_url = v_prefix || v_new || '/payment-qr/qr.png', 'payment QR: its own copy';
  assert v_row.logo_url = v_prefix || v_new || '/logo/logo.png', 'logo: its own copy';
  assert app.tenant_plan(v_outlet) = 'pro', 'outlet plan pro';
  assert app.can_sell(v_outlet), 'outlet can sell';

  select * into v_row from public.subscriptions where tenant_id = v_outlet;
  assert v_row.billed_by_tenant_id = v_main and v_row.tier = 'pro' and v_row.status = 'trial', 'mirror row';
  assert v_row.stripe_subscription_id is null and v_row.stripe_customer_id is null and v_row.amount is null, 'no Stripe ids';
  assert v_row.current_period_end = (select current_period_end from public.subscriptions where tenant_id = v_main), 'same period';

  select count(*) into v_n from public.roles where tenant_id = v_outlet;
  assert v_n = 2, 'roles copied: ' || v_n;
  select count(*) into v_n from public.tenant_users tu join public.roles r on r.id = tu.role_id and r.tenant_id = tu.tenant_id
   where tu.tenant_id = v_outlet and tu.is_owner and tu.status = 'active' and tu.user_email = v_email and r.slug = 'owner'
     and tu.user_phone = '+6581234567';
  assert v_n = 1, 'owner login with the outlet''s Owner role';
  select count(*) into v_n from public.tenant_users where tenant_id = v_outlet;
  assert v_n = 1, 'only the owner';
  assert (select primary_color from public.theme_configs where tenant_id = v_outlet) = '#123456', 'theme copied';
  assert (select banner_headline from public.storefront_configs where tenant_id = v_outlet) = 'Hello', 'store page copied';
  assert (select banner_bg_image_url from public.storefront_configs where tenant_id = v_outlet) = v_prefix || v_main || '/banner/b.jpg',
    'a picture whose copy failed keeps its original link';
  assert (select count(*) from public.suppliers where tenant_id = v_outlet and name = 'Bean Co' and product_categories = array['coffee']) = 1,
    'suppliers copied';
  select count(*) into v_n from public.business_hours where tenant_id = v_outlet;
  assert v_n = 2, 'hours copied';

  select count(*) into v_n from public.categories where tenant_id = v_outlet;
  assert v_n = 2, 'categories copied';
  select count(*) into v_n from public.products p join public.categories c on c.id = p.category_id
   where p.tenant_id = v_outlet and c.tenant_id = v_outlet;
  assert v_n = 3, 'items in the outlet''s own categories';
  select * into v_row from public.products where tenant_id = v_outlet and name = 'Kopi O';
  assert v_row.stock_quantity = 0 and v_row.track_inventory, 'stock at 0, still tracked';
  assert v_row.image_url = v_prefix || v_new || '/products/kopi.jpg', 'item photo: its own copy';
  assert v_row.images = jsonb_build_array(v_prefix || v_main || '/products/kopi-2.jpg'), 'extra photo whose copy failed: the original';
  assert v_row.description = 'Strong and black.' || E'\n' || 'No sugar' or v_row.description like 'Strong and black.%', 'description text: ' || coalesce(v_row.description, 'null');
  assert jsonb_array_length(v_row.description_doc -> 'blocks') = 3, 'every block, in order: ' || v_row.description_doc::text;
  assert (v_row.description_doc -> 'blocks' -> 1 ->> 'url') = v_prefix || v_new || '/descriptions/pour.jpg', 'description photo: its own copy';
  assert (v_row.description_doc -> 'blocks' -> 2 ->> 'type') = 'bullets', 'order kept';
  select count(*) into v_n from public.product_variants v join public.products p on p.id = v.product_id
   where v.tenant_id = v_outlet and p.tenant_id = v_outlet;
  assert v_n = 2, 'options copied to the outlet''s items';
  select count(*) into v_n from public.inventory_items i join public.products p on p.id = i.product_id
   where i.tenant_id = v_outlet and p.tenant_id = v_outlet and i.current_stock = 0;
  assert v_n = 3, 'stock records at 0';
  assert (select i.unit || i.par_level from public.inventory_items i join public.products p on p.id = i.product_id
           where p.tenant_id = v_outlet and p.name = 'Kopi O') = 'cups30', 'stock settings copied';
  select count(*) into v_n from public.products where tenant_id = v_main;
  assert v_n = 3, 'main''s menu untouched';
  assert (select stock_quantity from public.products where id = v_p1) = 40, 'main''s stock untouched';

  -- No welcome email for an outlet.
  assert not exists (select 1 from app.welcome_emails w where w.tenant_id = v_outlet), 'no welcome email for the outlet';

  -- Removing the main (shop_files) would keep the pictures its outlet still shows; its own go.
  assert not exists (select 1 from app.shop_files(v_main) f
                      where f.name in (v_main || '/products/kopi-2.jpg', v_main || '/banner/b.jpg')), 'pictures the outlet shows stay';
  assert exists (select 1 from app.shop_files(v_main) f where f.name = v_main || '/products/kopi.jpg'), 'the main''s own pictures go';
  assert exists (select 1 from app.shop_files(v_outlet) f where f.name = v_new || '/products/kopi.jpg'), 'the outlet''s copies are its own files';

  -- 2. A retry of the same request: the same outlet.
  v_res2 := public.create_outlet(v_main, 'Jurong East', 'JEM, #B1-12', v_main, v_email, 'req-1');
  assert v_res2 ->> 'id' = v_outlet and not (v_res2 ->> 'created')::boolean, 'retry: ' || v_res2::text;

  -- 3. Refusals.
  v_failed := false;
  begin
    perform public.create_outlet(v_main, 'jurong east', null, null, v_email, 'req-2');
  exception when others then
    get stacked diagnostics v_hint = pg_exception_hint;
    v_failed := v_hint = 'outlet_name_taken';
  end;
  assert v_failed, 'same name refused';
  v_failed := false;
  begin
    perform public.create_outlet(v_main, 'BUGIS', null, null, v_email, 'req-3');
  exception when others then
    get stacked diagnostics v_hint = pg_exception_hint;
    v_failed := v_hint = 'outlet_name_taken';
  end;
  assert v_failed, 'the main''s branch name is taken too';
  v_failed := false;
  begin
    perform public.create_outlet(v_outlet, 'Tampines', null, null, v_email, 'req-4');
  exception when others then
    get stacked diagnostics v_hint = pg_exception_hint;
    v_failed := v_hint = 'not_main';
  end;
  assert v_failed, 'an outlet can''t add outlets';
  insert into public.tenant_entitlement_overrides (tenant_id, entitlement, value, reason, created_by)
  values (v_main, 'max_branches', '2', 'test', 'test');
  v_failed := false;
  begin
    perform public.create_outlet(v_main, 'Tampines', null, null, v_email, 'req-5');
  exception when others then
    get stacked diagnostics v_hint = pg_exception_hint;
    v_failed := v_hint = 'outlet_limit';
  end;
  assert v_failed, 'plan limit';
  update public.tenant_entitlement_overrides set value = '3' where tenant_id = v_main and entitlement = 'max_branches';
  v_res2 := public.create_outlet(v_main, 'Tampines', 'Tampines Hub', null, v_email, 'req-6');
  assert (v_res2 ->> 'created')::boolean and (v_res2 ->> 'items')::int = 0, 'empty-menu outlet: ' || v_res2::text;
  select count(*) into v_n from public.products where tenant_id = v_res2 ->> 'id';
  assert v_n = 0, 'empty menu';
  assert v_res2 ->> 'slug' <> v_outlet, 'own slug';

  -- 4. The plan follows the main's.
  update public.subscriptions set status = 'past_due', grace_period_ends_at = now() + interval '2 days',
         invoice_hosted_url = 'https://invoice.example/x', invoice_status = 'open'
   where tenant_id = v_main;
  select s.status, s.invoice_hosted_url, t.status as shop_status, t.billing_status into v_row
    from public.subscriptions s join public.tenants t on t.id = s.tenant_id where s.tenant_id = v_outlet;
  assert v_row.status = 'past_due' and v_row.shop_status = 'active' and v_row.billing_status = 'past_due'
     and v_row.invoice_hosted_url = 'https://invoice.example/x', 'past due within grace: ' || row_to_json(v_row)::text;
  update public.subscriptions set grace_period_ends_at = now() - interval '1 hour' where tenant_id = v_main;
  assert (select status from public.tenants where id = v_outlet) = 'suspended', 'locked when the grace is over';
  assert app.tenant_plan(v_outlet) = 'lapsed', 'outlet lapsed with the main';
  update public.subscriptions set status = 'active', grace_period_ends_at = null, tier = 'growth' where tenant_id = v_main;
  select s.status, s.tier, s.max_products, t.status as shop_status, t.plan into v_row
    from public.subscriptions s join public.tenants t on t.id = s.tenant_id where s.tenant_id = v_outlet;
  assert v_row.status = 'active' and v_row.tier = 'growth' and v_row.shop_status = 'active' and v_row.plan = 'growth',
    'active on growth: ' || row_to_json(v_row)::text;
  assert v_row.max_products = 50, 'the outlet''s own limits for its plan: ' || coalesce(v_row.max_products::text, 'null');
  -- The outlet's order count is its own.
  update public.subscriptions set orders_this_period = 7 where tenant_id = v_outlet;
  update public.subscriptions set current_period_end = now() + interval '30 days' where tenant_id = v_main;
  assert (select orders_this_period from public.subscriptions where tenant_id = v_outlet) = 7, 'own order count kept';
  assert (select current_period_end from public.subscriptions where tenant_id = v_outlet) > now() + interval '29 days', 'period follows';

  -- 5. What the owner sees (signed in as the owner).
  perform set_config('request.jwt.claims', jsonb_build_object('email', v_email, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_mine := public.my_outlets(v_outlet);
  assert v_mine ->> 'main' = v_main and (v_mine ->> 'count')::int = 3 and (v_mine ->> 'max')::int = 3, 'count/max: ' || v_mine::text;
  assert jsonb_array_length(v_mine -> 'outlets') = 3, 'three outlets listed';
  assert (v_mine -> 'outlets' -> 0 ->> 'id') = v_main and (v_mine -> 'outlets' -> 0 ->> 'outletName') = 'Bugis', 'main first, its branch name';
  assert (v_mine ->> 'isOwner')::boolean and not (v_mine ->> 'gate')::boolean and not (v_mine ->> 'canAdd')::boolean, 'not on the test list: ' || v_mine::text;
  -- A shop's team can't link or close outlets.
  v_failed := false;
  begin
    update public.tenants set main_tenant_id = null where id = v_outlet;
  exception when insufficient_privilege then
    v_failed := true;
  end;
  assert v_failed, 'unlinking refused';
  v_failed := false;
  begin
    update public.tenants set main_tenant_id = v_outlet where id = v_main;
  exception when insufficient_privilege then
    v_failed := true;
  end;
  assert v_failed, 'linking refused';
  update public.tenants set outlet_name = 'JEM' where id = v_outlet;
  assert (select outlet_name from public.tenants where id = v_outlet) = 'JEM', 'the owner renames an outlet';
  -- A file still shown can't be removed; one no shop shows can.
  assert app.shop_file_in_use(v_main || '/products/kopi.jpg'), 'item photo in use';
  assert app.shop_file_in_use(v_main || '/products/kopi-2.jpg'), 'extra photo in use';
  assert app.shop_file_in_use(v_main || '/banner/b.jpg'), 'banner in use';
  assert app.shop_file_in_use(v_main || '/payment-qr/qr.png'), 'payment QR in use';
  assert not app.shop_file_in_use(v_main || '/products/gone.jpg'), 'unused file';
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);

  -- On the test list (as Kopi's Yard), with room for one more: can add.
  insert into public.tenant_entitlement_overrides (tenant_id, entitlement, value, reason, created_by)
  values (v_main, 'can_add_outlets', 'true', 'test', 'test');
  update public.tenant_entitlement_overrides set value = '4' where tenant_id = v_main and entitlement = 'max_branches';
  perform set_config('request.jwt.claims', jsonb_build_object('email', v_email, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_mine := public.my_outlets(v_main);
  assert (v_mine ->> 'canAdd')::boolean, 'can add: ' || v_mine::text;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);

  -- The edge functions' view.
  v_res2 := public.outlet_info(v_outlet);
  assert (v_res2 ->> 'isOutlet')::boolean and v_res2 ->> 'main' = v_main and (v_res2 ->> 'open')::int = 2
     and v_res2 ->> 'stripeSubscriptionId' = 'sub_outlet_test_' || v_main and (v_res2 ->> 'gate')::boolean, 'outlet_info: ' || v_res2::text;

  -- A checkout from an outlet says so.
  v_res2 := public.shop_checkout_check(v_outlet, v_email, null, null);
  assert v_res2 ->> 'outletOf' = v_main, 'checkout check: ' || v_res2::text;
  v_res2 := public.shop_checkout_check(v_main, v_email, null, null);
  assert (v_res2 ->> 'openOutlets')::int = 2 and v_res2 ->> 'outletOf' is null, 'main checkout check: ' || v_res2::text;

  -- 6. Removing an outlet.
  update public.app_users set tenant_id = v_outlet where email = v_email;
  v_res2 := public.close_outlet(v_outlet, v_email);
  assert (v_res2 ->> 'closed')::boolean and not (v_res2 ->> 'already')::boolean, 'closed: ' || v_res2::text;
  select * into v_row from public.tenants where id = v_outlet;
  assert v_row.outlet_closed_at is not null and v_row.status = 'suspended' and not v_row.is_public, 'closed shop';
  assert not app.can_sell(v_outlet), 'stopped selling';
  assert (select status from public.subscriptions where tenant_id = v_outlet) = 'cancelled', 'its plan record ended';
  assert not exists (select 1 from public.tenant_users where tenant_id = v_outlet and status = 'active'), 'logins stopped';
  assert (select tenant_id from public.app_users where email = v_email) = v_main, 'the owner''s app opens on the main';
  select count(*) into v_n from public.products where tenant_id = v_outlet;
  assert v_n = 3, 'nothing deleted';
  update public.subscriptions set status = 'trial' where tenant_id = v_main;
  assert (select status from public.subscriptions where tenant_id = v_outlet) = 'cancelled', 'a closed outlet no longer follows';
  v_res2 := public.close_outlet(v_outlet, v_email);
  assert (v_res2 ->> 'already')::boolean, 'closing again is harmless';
  v_failed := false;
  begin
    perform public.close_outlet(v_main, v_email);
  exception when others then
    get stacked diagnostics v_hint = pg_exception_hint;
    v_failed := v_hint = 'main_outlet';
  end;
  assert v_failed, 'the main can''t be removed';
  v_mine := public.outlet_info(v_main);
  assert (v_mine ->> 'open')::int = 1, 'one open outlet left: ' || v_mine::text;

  raise exception 'OUTLET TESTS PASSED (main %, outlet %)', v_main, v_outlet;
end
$$;
