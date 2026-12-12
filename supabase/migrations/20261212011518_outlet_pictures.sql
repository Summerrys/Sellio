-- A new outlet gets everything the outlet it copies uses (Alvin, 12 Dec 2026: "whatever an outlet
-- is using will get copied"), with its own copies of the pictures:
--  * add-outlet asks outlet_picture_plan which pictures the new outlet will show (the main's logo,
--    payment QR, banner and favicon; the copied menu's category, item, extra and description
--    photos), copies each into the new outlet's folder through the Storage API, then calls
--    create_outlet, which makes the outlet with links to those copies (a picture whose copy isn't
--    there keeps its original link; a description photo is left out, since a description shows
--    only the shop's own photos). Only pictures in use are copied, never the rest of a folder.
--  * Photos in item descriptions now come across; stock tracking is kept as it is (stock at 0, so a
--    tracked item shows sold out until the outlet counts it); suppliers come from the main.
--  * Removing a shop (shop_files) keeps any picture another shop still shows, and the app's own
--    deletes (shop_file_in_use) now also see description photos and links with %20 in them.

-- The new outlet's id for an add-outlet request: the same every time for the same request, so
-- add-outlet can copy the pictures into its folder before create_outlet makes it. A UUID (v5
-- layout) from a SHA-256 of the main's id and the request id; null without a request id.
create or replace function app.outlet_id_for(p_main text, p_request text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when nullif(btrim(coalesce(p_request, '')), '') is null or nullif(btrim(coalesce(p_main, '')), '') is null
    then null
    else (select substr(h, 1, 8) || '-' || substr(h, 9, 4) || '-5' || substr(h, 14, 3) || '-' ||
                 substr('89ab', ((position(substr(h, 17, 1) in '0123456789abcdef') - 1) % 4) + 1, 1) ||
                 substr(h, 18, 3) || '-' || substr(h, 21, 12)
            from (select encode(sha256(convert_to(btrim(p_main) || ':' || btrim(p_request), 'UTF8')), 'hex') as h) x)
  end
$$;
revoke all on function app.outlet_id_for(text, text) from public, anon, authenticated;

-- A picture link as the outlet's own copy: the same file name in the outlet's folder, when that
-- copy is in storage (add-outlet made it); otherwise the link as it was.
create or replace function app.outlet_picture_link(p_url text, p_outlet text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m text[];
begin
  if p_url is null or p_outlet is null then
    return p_url;
  end if;
  m := regexp_match(p_url, '^(.*?/storage/v1/object/public/product-images/)(temp/onboarding/[^/?#]+|[^/?#]+)/([^?#]+)(.*)$');
  if m is null or m[2] = p_outlet then
    return p_url;
  end if;
  if exists (select 1 from storage.objects o
              where o.bucket_id = 'product-images' and o.name = p_outlet || '/' || app.url_decode(m[3])) then
    return m[1] || p_outlet || '/' || m[3] || m[4];
  end if;
  return p_url;
end
$$;
revoke all on function app.outlet_picture_link(text, text) from public, anon, authenticated;

-- The same for every picture link in a JSON value (an item's extra photos, its description).
-- Longer links first, so a link that starts another is never changed inside it.
create or replace function app.outlet_picture_links(p_doc jsonb, p_outlet text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v text;
  u text;
begin
  if p_doc is null or p_outlet is null then
    return p_doc;
  end if;
  v := p_doc::text;
  for u in
    select x.url
      from (select distinct m[1] as url
              from regexp_matches(v, '(https?://[^"\s]*?/storage/v1/object/public/product-images/[^"\s]+)', 'g') as m) x
     order by length(x.url) desc
  loop
    v := replace(v, u, app.outlet_picture_link(u, p_outlet));
  end loop;
  return v::jsonb;
end
$$;
revoke all on function app.outlet_picture_links(jsonb, text) from public, anon, authenticated;

-- A description shows only the shop's own photos (app.description_doc_problem): a photo whose
-- copy isn't in the outlet's folder is left out of the outlet's copy.
create or replace function app.outlet_description(p_doc jsonb, p_outlet text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case
    when p_doc is null or p_outlet is null or jsonb_typeof(p_doc -> 'blocks') is distinct from 'array' then p_doc
    else jsonb_set(p_doc, '{blocks}', coalesce((
      select jsonb_agg(b.value order by b.ord)
        from jsonb_array_elements(p_doc -> 'blocks') with ordinality as b(value, ord)
       where b.value ->> 'type' is distinct from 'photo'
          or left(coalesce(b.value ->> 'url', ''), length(app.product_photo_prefix() || p_outlet || '/'))
             = app.product_photo_prefix() || p_outlet || '/'), '[]'::jsonb))
  end
$$;
revoke all on function app.outlet_description(jsonb, text) from public, anon, authenticated;

-- What add-outlet copies before making an outlet: {"outletId", "pictures": [{from, to}]}, every
-- picture the new outlet will show that's in storage (the main's logo, payment QR, favicon and
-- banner; the copied menu's category, item, extra and description photos), each to the same name
-- in the outlet's folder.
create or replace function public.outlet_picture_plan(p_main text, p_copy_menu_from text, p_request_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_outlet text := app.outlet_id_for(p_main, p_request_id);
  -- The menu comes from the main or one of its outlets (create_outlet refuses anything else).
  v_copy text := (select t.id from public.tenants t
                   where t.id = p_copy_menu_from and (t.id = p_main or t.main_tenant_id = p_main));
  v_pictures jsonb;
begin
  if v_outlet is null then
    return jsonb_build_object('outletId', null, 'pictures', '[]'::jsonb);
  end if;
  with links as (
    select t.logo_url as v from public.tenants t where t.id = p_main
    union all select t.payment_qr_url from public.tenants t where t.id = p_main
    union all select c.logo_url from public.theme_configs c where c.tenant_id = p_main
    union all select c.favicon_url from public.theme_configs c where c.tenant_id = p_main
    union all select c.banner_bg_image_url from public.storefront_configs c where c.tenant_id = p_main
    union all select c.image_url from public.categories c where c.tenant_id = v_copy
    union all select p.image_url from public.products p where p.tenant_id = v_copy
    union all select p.images::text from public.products p where p.tenant_id = v_copy
    union all select p.description_doc::text from public.products p where p.tenant_id = v_copy
  ),
  found as (
    select distinct m[1] as folder, m[2] as rest
      from links l,
           regexp_matches(l.v, '/storage/v1/object/public/product-images/(temp/onboarding/[^/"\s?#]+|[^/"\s?#]+)/([^"\s?#]+)', 'g') as m
     where l.v is not null
  )
  select coalesce(jsonb_agg(jsonb_build_object('from', x.source, 'to', x.target) order by x.source), '[]'::jsonb)
    into v_pictures
    from (select distinct app.url_decode(f.folder || '/' || f.rest) as source, v_outlet || '/' || app.url_decode(f.rest) as target
            from found f
           where f.folder <> v_outlet) x
   where exists (select 1 from storage.objects o where o.bucket_id = 'product-images' and o.name = x.source);
  return jsonb_build_object('outletId', v_outlet, 'pictures', v_pictures);
end
$$;
revoke all on function public.outlet_picture_plan(text, text, text) from public, anon, authenticated;
grant execute on function public.outlet_picture_plan(text, text, text) to service_role;

-- The outlet itself (create_outlet as before, with the changes above).
create or replace function public.create_outlet(
  p_main text,
  p_outlet_name text,
  p_address text,
  p_copy_menu_from text,
  p_actor_email text,
  p_request_id text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_main public.tenants%rowtype;
  v_sub public.subscriptions%rowtype;
  v_owner public.tenant_users%rowtype;
  -- The same id for every try of one add-outlet request: add-outlet copies the pictures into
  -- this folder first (outlet_picture_plan).
  v_id text := coalesce(app.outlet_id_for(p_main, p_request_id), gen_random_uuid()::text);
  v_name text := nullif(btrim(regexp_replace(coalesce(p_outlet_name, ''), '\s+', ' ', 'g')), '');
  v_address text := nullif(btrim(regexp_replace(coalesce(p_address, ''), '\s+', ' ', 'g')), '');
  v_request text := nullif(btrim(coalesce(p_request_id, '')), '');
  v_existing public.tenants%rowtype;
  v_plan text;
  v_max integer;
  v_open integer;
  v_slug text;
  v_owner_role text;
  v_cat_map jsonb := '{}'::jsonb;
  v_prod_map jsonb := '{}'::jsonb;
  v_items integer := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('sellio-outlets:' || coalesce(p_main, ''), 0));

  select * into v_main from public.tenants t where t.id = p_main for update;
  if not found then
    raise exception 'Shop not found.' using errcode = 'P0002', hint = 'shop_not_found';
  end if;
  if v_main.main_tenant_id is not null then
    raise exception 'Outlets are added from the main outlet.' using errcode = '22023', hint = 'not_main';
  end if;

  if v_request is not null then
    select * into v_existing from public.tenants t
     where t.main_tenant_id = p_main and t.settings ->> 'outlet_request_id' = v_request;
    if found then
      return jsonb_build_object('id', v_existing.id, 'slug', v_existing.slug,
                                'outletName', v_existing.outlet_name, 'created', false);
    end if;
  end if;

  if v_name is null or char_length(v_name) > 60 then
    raise exception 'Give the outlet a name (up to 60 characters).' using errcode = '22023', hint = 'outlet_name';
  end if;
  if v_address is not null and char_length(v_address) > 300 then
    raise exception 'The address is too long.' using errcode = '22023', hint = 'outlet_address';
  end if;
  if exists (select 1 from public.tenants t
              where (t.id = p_main or t.main_tenant_id = p_main) and t.outlet_closed_at is null
                and lower(coalesce(t.outlet_name, btrim(t.settings ->> 'branch_name'), '')) = lower(v_name)) then
    raise exception 'Another outlet already has this name.' using errcode = '23505', hint = 'outlet_name_taken';
  end if;

  select * into v_sub from public.subscriptions s where s.tenant_id = p_main and s.billed_by_tenant_id is null;
  if not found then
    raise exception 'Outlets come with Growth and Professional.' using errcode = '42501', hint = 'plan';
  end if;
  v_plan := app.tenant_plan(p_main);
  if v_plan is null or v_plan not in ('growth', 'pro') then
    raise exception 'Outlets come with Growth and Professional.' using errcode = '42501', hint = 'plan';
  end if;
  v_max := app.entitlement_limit(p_main, 'max_branches');
  select count(*) into v_open from public.tenants t where t.main_tenant_id = p_main and t.outlet_closed_at is null;
  if v_max is not null and v_open + 2 > v_max then
    raise exception 'Your plan includes up to % outlets.', v_max using errcode = '42501', hint = 'outlet_limit';
  end if;

  if p_copy_menu_from is not null and not exists (
       select 1 from public.tenants t
        where t.id = p_copy_menu_from and (t.id = p_main or t.main_tenant_id = p_main) and t.outlet_closed_at is null) then
    raise exception 'That menu isn''t one of this business''s outlets.' using errcode = '22023', hint = 'copy_from';
  end if;

  select * into v_owner from public.tenant_users tu
   where tu.tenant_id = p_main and coalesce(tu.is_owner, false) and tu.status = 'active'
   order by (lower(tu.user_email) = lower(coalesce(v_main.owner_email, ''))) desc, tu.created_date
   limit 1;
  if not found then
    raise exception 'The main outlet has no owner login.' using errcode = 'P0002', hint = 'no_owner';
  end if;

  v_slug := app.free_slug_from(coalesce(app.slug_for_name(v_main.name || ' ' || v_name), 'outlet'), v_id);

  insert into public.tenants (
    id, name, slug, logo_url, industry, status, plan, owner_email, address, phone, country, currency,
    timezone, settings, created_by, seller_type, is_public, payment_qr_url, payment_qr_label,
    payment_reference, order_id_prefix, receipt_paper_size, receipt_footer, receipt_show_tax,
    receipt_show_order_number, receipt_show_logo, has_used_trial, billing_status,
    main_tenant_id, outlet_name)
  values (
    v_id, v_main.name, v_slug, app.outlet_picture_link(v_main.logo_url, v_id), v_main.industry, 'trial', v_main.plan, v_main.owner_email,
    v_address, v_main.phone, v_main.country, v_main.currency, v_main.timezone,
    coalesce(v_main.settings, '{}'::jsonb) - 'outlet_request_id'
      || jsonb_build_object('branch_name', v_name)
      || case when v_request is null then '{}'::jsonb else jsonb_build_object('outlet_request_id', v_request) end,
    p_actor_email, 'merchant', false, app.outlet_picture_link(v_main.payment_qr_url, v_id), v_main.payment_qr_label,
    v_main.payment_reference, v_main.order_id_prefix, v_main.receipt_paper_size, v_main.receipt_footer,
    v_main.receipt_show_tax, v_main.receipt_show_order_number, v_main.receipt_show_logo, true, 'none',
    p_main, v_name);

  -- Its plan record (and shop status) from the main's.
  perform app.sync_outlet_plans(p_main);

  -- The main's roles, and the owner's login.
  insert into public.roles (tenant_id, name, slug, permissions, is_system, description, created_by)
  select v_id, r.name, r.slug, r.permissions, r.is_system, r.description, p_actor_email
    from public.roles r where r.tenant_id = p_main
   order by r.created_date;
  select r.id into v_owner_role from public.roles r
   where r.tenant_id = v_id and lower(coalesce(r.slug, r.name, '')) = 'owner'
   order by r.created_date limit 1;
  if v_owner_role is null then
    insert into public.roles (tenant_id, name, slug, permissions, is_system, description, created_by)
    values (v_id, 'Owner', 'owner', '["*"]'::jsonb, true, 'Business owner with full access', p_actor_email)
    returning id into v_owner_role;
  end if;
  insert into public.tenant_users (tenant_id, user_email, role_id, role_name, status, is_owner, user_phone, user_name, created_by)
  values (v_id, v_owner.user_email, v_owner_role, 'Owner', 'active', true, v_owner.user_phone, v_owner.user_name, p_actor_email);

  -- Its look, store page settings and opening hours start as the main's.
  insert into public.theme_configs (tenant_id, color_set_name, primary_color, primary_dark, accent_color,
    background_color, logo_url, favicon_url, font_family, custom_css, created_by)
  select v_id, c.color_set_name, c.primary_color, c.primary_dark, c.accent_color, c.background_color,
         app.outlet_picture_link(c.logo_url, v_id), app.outlet_picture_link(c.favicon_url, v_id),
         c.font_family, c.custom_css, p_actor_email
    from public.theme_configs c where c.tenant_id = p_main;
  insert into public.storefront_configs (tenant_id, banner_headline, banner_tagline, banner_bg_color,
    banner_bg_image_url, banner_height, featured_section_title, show_featured, show_category_tabs,
    product_layout, show_product_description, show_stock_badge, font_family, banner_position_x,
    banner_position_y, banner_height_px, banner_zoom, show_promo_ticker, menu_density,
    banner_edge_left_color, banner_edge_right_color, typography_scale)
  select v_id, c.banner_headline, c.banner_tagline, c.banner_bg_color, app.outlet_picture_link(c.banner_bg_image_url, v_id),
         c.banner_height, c.featured_section_title, c.show_featured, c.show_category_tabs,
         c.product_layout, c.show_product_description, c.show_stock_badge, c.font_family,
         c.banner_position_x, c.banner_position_y, c.banner_height_px, c.banner_zoom,
         c.show_promo_ticker, c.menu_density, c.banner_edge_left_color, c.banner_edge_right_color,
         c.typography_scale
    from public.storefront_configs c where c.tenant_id = p_main;
  insert into public.business_hours (tenant_id, day_of_week, open_time, close_time, is_closed, created_by)
  select v_id, h.day_of_week, h.open_time, h.close_time, h.is_closed, p_actor_email
    from public.business_hours h where h.tenant_id = p_main;
  -- And its suppliers (Alvin, 12 Dec 2026: whatever an outlet uses comes across).
  insert into public.suppliers (tenant_id, name, phone, email, contact_person, product_categories, notes, is_active)
  select v_id, s.name, s.phone, s.email, s.contact_person, s.product_categories, s.notes, s.is_active
    from public.suppliers s where s.tenant_id = p_main
   order by s.created_date;

  -- The menu.
  if p_copy_menu_from is not null then
    select coalesce(jsonb_object_agg(c.id, gen_random_uuid()::text), '{}'::jsonb) into v_cat_map
      from public.categories c where c.tenant_id = p_copy_menu_from;
    insert into public.categories (id, tenant_id, name, slug, description, image_url, sort_order, is_active, created_by)
    select v_cat_map ->> c.id, v_id, c.name, c.slug, c.description, app.outlet_picture_link(c.image_url, v_id),
           c.sort_order, c.is_active, p_actor_email
      from public.categories c where c.tenant_id = p_copy_menu_from;

    select coalesce(jsonb_object_agg(p.id, gen_random_uuid()::text), '{}'::jsonb) into v_prod_map
      from public.products p where p.tenant_id = p_copy_menu_from;
    insert into public.products (id, tenant_id, category_id, name, slug, description, description_doc, price,
      cost_price, image_url, sku, stock_quantity, low_stock_threshold, is_active, is_featured, tags, variants,
      images, compare_at_price, suggested_category, track_inventory, sort_order, image_credits, food_info,
      explore_kind, created_by)
    -- Every item as it is, with its pictures as the outlet's own copies (add-outlet made them
    -- first: outlet_picture_plan), photos in its description included. Stock starts at 0; an item
    -- that tracks stock keeps doing so, so it shows sold out until the outlet counts it.
    select v_prod_map ->> p.id, v_id, v_cat_map ->> p.category_id, p.name, p.slug, p.description,
           app.outlet_description(app.outlet_picture_links(p.description_doc, v_id), v_id),
           p.price, p.cost_price, app.outlet_picture_link(p.image_url, v_id), p.sku, 0, p.low_stock_threshold,
           p.is_active, p.is_featured, p.tags, p.variants, app.outlet_picture_links(p.images, v_id),
           p.compare_at_price, p.suggested_category, p.track_inventory, p.sort_order,
           p.image_credits, p.food_info, p.explore_kind, p_actor_email
      from public.products p where p.tenant_id = p_copy_menu_from
     order by p.created_date;
    get diagnostics v_items = row_count;

    insert into public.product_variants (tenant_id, product_id, name, type, price_modifier, sku, sort_order, is_active, created_by)
    select v_id, v_prod_map ->> v.product_id, v.name, v.type, v.price_modifier, v.sku, v.sort_order, v.is_active, p_actor_email
      from public.product_variants v
     where v.tenant_id = p_copy_menu_from and v_prod_map ? v.product_id;

    insert into public.inventory_items (tenant_id, product_id, current_stock, low_stock_threshold, unit, par_level, created_by)
    select v_id, v_prod_map ->> p.id, 0, coalesce(i.low_stock_threshold, p.low_stock_threshold, 5),
           coalesce(i.unit, 'pcs'), coalesce(i.par_level, 0), p_actor_email
      from public.products p
      left join lateral (select * from public.inventory_items ii
                          where ii.product_id = p.id order by ii.created_date limit 1) i on true
     where p.tenant_id = p_copy_menu_from;
  end if;

  return jsonb_build_object('id', v_id, 'slug', v_slug, 'outletName', v_name, 'items', v_items, 'created', true);
end
$$;


-- Whether a shop other than p_tenant (any shop, when p_tenant is null) shows this picture
-- (a product-images file name): its logo, payment QR, favicon, banner, a category, an item or
-- its extra or description photos. Links are compared decoded ("%20").
create or replace function app.picture_used_elsewhere(p_name text, p_tenant text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with f as (select app.product_photo_prefix() || p_name as url)
  select exists (select 1 from public.products p, f
                  where p.tenant_id is distinct from p_tenant
                    and (app.url_decode(split_part(coalesce(p.image_url, ''), '?', 1)) = f.url
                         or position(f.url in app.url_decode(coalesce(p.images::text, '') || ' ' || coalesce(p.description_doc::text, ''))) > 0))
      or exists (select 1 from public.categories c, f
                  where c.tenant_id is distinct from p_tenant
                    and app.url_decode(split_part(coalesce(c.image_url, ''), '?', 1)) = f.url)
      or exists (select 1 from public.tenants t, f
                  where t.id is distinct from p_tenant
                    and (app.url_decode(split_part(coalesce(t.logo_url, ''), '?', 1)) = f.url
                         or app.url_decode(split_part(coalesce(t.payment_qr_url, ''), '?', 1)) = f.url))
      or exists (select 1 from public.theme_configs c, f
                  where c.tenant_id is distinct from p_tenant
                    and (app.url_decode(split_part(coalesce(c.logo_url, ''), '?', 1)) = f.url
                         or app.url_decode(split_part(coalesce(c.favicon_url, ''), '?', 1)) = f.url))
      or exists (select 1 from public.storefront_configs c, f
                  where c.tenant_id is distinct from p_tenant
                    and app.url_decode(split_part(coalesce(c.banner_bg_image_url, ''), '?', 1)) = f.url)
$$;
revoke all on function app.picture_used_elsewhere(text, text) from public, anon, authenticated;

-- The app's own deletes in product-images (storage policy "Shop files: not while a shop still
-- shows them"): any shop, description photos and encoded links included.
create or replace function app.shop_file_in_use(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.picture_used_elsewhere(p_name, null)
$$;

-- A shop's files, for removing it: as before, but a picture another shop still shows stays
-- (an outlet made before outlets had their own copies, or one whose copy failed).
create or replace function app.shop_files(p_tenant_id text)
returns table (bucket_id text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.bucket_id, o.name
    from storage.objects o
   where (o.bucket_id = 'product-images'
          and (left(o.name, length(p_tenant_id) + 1) = p_tenant_id || '/'
               or left(o.name, length(p_tenant_id) + 17) = 'temp/onboarding/' || p_tenant_id || '/')
          and not app.picture_used_elsewhere(o.name, p_tenant_id))
      or (o.bucket_id = 'exports' and left(o.name, length(p_tenant_id) + 1) = p_tenant_id || '/')
  union
  select o.bucket_id, o.name
    from public.chat_conversations c
    join public.chat_messages m on m.conversation_id = c.id and m.image_path is not null
    join storage.objects o on o.bucket_id = 'chat-images' and o.name = m.image_path
   where c.tenant_id = p_tenant_id
  union
  select o.bucket_id, o.name
    from app.shop_staff_logins(p_tenant_id) s
    join storage.objects o on o.bucket_id = 'profile-photos' and left(o.name, 37) = s.user_id::text || '/'
$$;
