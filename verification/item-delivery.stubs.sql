-- Stand-ins for Supabase's tables and helpers, for verification/item-delivery.test.mjs (PGlite), then
-- the live database's own functions as they are on 1 Jan 2027 (place_order, place_order_once and how
-- a home shop sells), which the migration's functions call.
create role anon; create role authenticated; create role service_role;
create schema app; create schema auth;
grant usage on schema public, app, auth to anon, authenticated;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
create type public.order_status as enum ('pending', 'confirmed', 'preparing', 'ready', 'served', 'completed', 'cancelled');
create table public.tenants (id text primary key, name text, slug text, logo_url text, owner_email text, seller_type text,
  status text, is_public boolean, currency text, country text, industry text, timezone text, created_date timestamptz default now());
create table public.tenant_users (tenant_id text, user_email text, status text, is_owner boolean, user_name text);
create table public.subscriptions (tenant_id text, tier text, status text, current_period_end timestamptz);
create table public.products (id text primary key default gen_random_uuid()::text, tenant_id text, name text, description text,
  price numeric, cost_price numeric, compare_at_price numeric, image_url text, images jsonb, image_credits jsonb, variants jsonb,
  description_doc jsonb, food_info jsonb, explore_kind text, is_active boolean default true, track_inventory boolean, stock_quantity integer,
  created_date timestamptz default now());
create table public.tables (id text primary key, tenant_id text, name text, status text, updated_date timestamptz);
create table public.table_sessions (tenant_id text, table_id text, table_name text, status text, started_at timestamptz, order_ids jsonb, total_amount numeric, updated_date timestamptz);
create table public.customers (id uuid primary key default gen_random_uuid(), tenant_id text, name text, phone text, total_orders int, total_spent numeric,
  first_order_at timestamptz, last_order_at timestamptz, updated_date timestamptz);
create table public.orders (id text primary key default gen_random_uuid()::text, tenant_id text, order_number text, status public.order_status,
  type text, table_id text, table_name text, notes text, items jsonb, subtotal numeric, tax_amount numeric, discount_amount numeric, total_amount numeric,
  payment_status text, payment_method text, customer_id uuid, customer_name text, customer_phone text, fulfilment jsonb, updated_date timestamptz);
create table public.order_items (tenant_id text, order_id text, product_id text, product_name text, variant_name text, quantity int, unit_price numeric,
  total_price numeric, special_instructions text);
create table public.listing_likes (product_id text, user_id uuid);
create table public.chat_conversations (id uuid, product_id text, buyer_email text);
create table app.checkout_requests (tenant_id text, request_id uuid, actor_id text, request_hash text, response jsonb, primary key (tenant_id, request_id));
create table app.shop_selling (tenant_id text primary key, settings_saved boolean default false, collection_enabled boolean default true,
  collection_area text, collection_address text, collection_notes text, delivery_enabled boolean default false, delivery_fee_mode text default 'included',
  delivery_fee numeric default 0, delivery_free_above numeric, delivery_areas text, delivery_notes text, preorder_enabled boolean default false,
  preorder_min_days integer default 1, setup_finished_at timestamptz, updated_at timestamptz default now());
create function app.jwt_email() returns text language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email' $$;
create function app.is_member(p_tenant_id text) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.tenant_users u where u.tenant_id = p_tenant_id and u.user_email = app.jwt_email() and u.status = 'active') $$;
create function app.tenant_timezone(p_tenant_id text) returns text language sql stable as $$ select 'Asia/Singapore' $$;
create function app.can_sell(p_tenant_id text) returns boolean language sql stable as $$ select true $$;
create function app.my_blocks() returns text[] language sql stable as $$ select '{}'::text[] $$;
create function public.get_next_order_number(p_tenant_id text) returns text language sql as $$
  select 'ORD-' || lpad((count(*) + 1)::text, 6, '0') from public.orders o where o.tenant_id = p_tenant_id $$;
-- Who can read and change items, as live: a shop's own people, and everyone reads the ones on sale
-- (signed out, only the columns granted).
alter table public.products enable row level security;
create policy tenant_members_all on public.products for all using (app.is_member(tenant_id)) with check (app.is_member(tenant_id));
create policy storefront_public_read on public.products for select using (coalesce(is_active, true));
grant select, insert, update on public.products to authenticated;
grant select (id, tenant_id, name, description, price, compare_at_price, image_url, images, variants, is_active) on public.products to anon;

CREATE OR REPLACE FUNCTION app.shop_today()
 RETURNS date
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select (now() at time zone 'Asia/Singapore')::date $function$;

CREATE OR REPLACE FUNCTION app.shop_today(p_tenant_id text)
 RETURNS date
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select (now() at time zone app.tenant_timezone(p_tenant_id))::date $function$;

CREATE OR REPLACE FUNCTION app.listing_kind(p_item_kind text, p_industry text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select coalesce(p_item_kind,
    case when coalesce(p_industry, '') = 'f&b' then 'food'
         when nullif(btrim(coalesce(p_industry, '')), '') is not null then 'goods'
    end)
$function$;

CREATE OR REPLACE FUNCTION app.shop_selling_for(p_tenant_id text)
 RETURNS app.shop_selling
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r app.shop_selling;
begin
  select * into r from app.shop_selling s where s.tenant_id = p_tenant_id and s.settings_saved;
  if not found then
    r := row(p_tenant_id, false, true, null, null, null, false, 'included', 0, null, null, null, false, 1, null, now())::app.shop_selling;
    select s.setup_finished_at into r.setup_finished_at from app.shop_selling s where s.tenant_id = p_tenant_id;
  end if;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public.get_shop_selling(p_tenant_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r app.shop_selling;
  v_today date := app.shop_today(p_tenant_id);
begin
  if not exists (select 1 from public.tenants t where t.id = p_tenant_id and t.seller_type = 'individual') then
    return null;
  end if;
  r := app.shop_selling_for(p_tenant_id);
  return jsonb_build_object(
    'collection', jsonb_build_object('enabled', r.collection_enabled, 'area', r.collection_area, 'notes', r.collection_notes),
    'delivery', jsonb_build_object('enabled', r.delivery_enabled, 'fee_mode', r.delivery_fee_mode,
                                   'fee', case when r.delivery_fee_mode = 'extra' then r.delivery_fee else 0 end,
                                   'free_above', case when r.delivery_fee_mode = 'extra' then r.delivery_free_above end,
                                   'areas', r.delivery_areas, 'notes', r.delivery_notes),
    'preorder', jsonb_build_object('enabled', r.preorder_enabled, 'min_days', r.preorder_min_days,
                                   'earliest', to_char(v_today + r.preorder_min_days, 'YYYY-MM-DD'),
                                   'latest', to_char(v_today + 60, 'YYYY-MM-DD')),
    'today', to_char(v_today, 'YYYY-MM-DD')
  );
end $function$;

CREATE OR REPLACE FUNCTION public.place_order(p_tenant_id text, p_items jsonb, p_type text DEFAULT 'takeaway'::text, p_table_id text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_customer_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_item        jsonb;
  v_product     record;
  v_qty         int;
  v_opts        jsonb;   -- flat label -> modifier (legacy string selections)
  v_gmap        jsonb;   -- group name -> { label -> modifier }
  v_gopts       jsonb;
  v_gname       text;
  v_sel         jsonb;
  v_label       text;
  v_grp         text;
  v_mod         numeric;
  v_mods_total  numeric;
  v_unit        numeric;
  v_line_items  jsonb := '[]'::jsonb;
  v_subtotal    numeric := 0;
  v_table_name  text;
  v_order_no    text;
  v_order       public.orders%ROWTYPE;
  v_customer    uuid;
  v_known       text[] := ARRAY['size','color','colour','addon','flavour','flavor','type','option','variant'];
  v_first       jsonb;
  v_vkey        text;
  v_base        numeric;
  v_group       jsonb;
  v_opt         jsonb;
  v_variant_str text;
  v_seen        jsonb;
  v_group_counts jsonb;
  v_group_modes jsonb;
  v_sel_key     text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tenants WHERE id = p_tenant_id) THEN
    RAISE EXCEPTION 'Unknown store' USING ERRCODE = 'P0002';
  END IF;
  IF p_type NOT IN ('dine_in', 'takeaway') THEN
    RAISE EXCEPTION 'Invalid order type' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Cart is empty' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'Too many items in one order' USING ERRCODE = '22023';
  END IF;

  IF p_table_id IS NOT NULL THEN
    SELECT name INTO v_table_name FROM tables WHERE id = p_table_id AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Unknown table' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  IF p_customer_id IS NOT NULL THEN
    SELECT id INTO v_customer FROM customers
     WHERE id::text = p_customer_id AND tenant_id = p_tenant_id;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := (v_item->>'quantity')::int;
    IF v_qty IS NULL OR v_qty < 1 OR v_qty > 99 THEN
      RAISE EXCEPTION 'Invalid quantity' USING ERRCODE = '22023';
    END IF;

    SELECT id, name, price, image_url, variants INTO v_product
      FROM products
     WHERE id = v_item->>'product_id'
       AND tenant_id = p_tenant_id
       AND coalesce(is_active, true);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'An item in your cart is no longer available' USING ERRCODE = 'P0002';
    END IF;

    -- Build both a flat label map (legacy) and a per-group map (exact).
    v_opts := '{}'::jsonb;
    v_gmap := '{}'::jsonb;
    v_seen := '{}'::jsonb;
    v_group_counts := '{}'::jsonb;
    v_group_modes := '{}'::jsonb;
    IF jsonb_typeof(v_product.variants) = 'array' AND jsonb_array_length(v_product.variants) > 0 THEN
      v_first := v_product.variants->0;
      IF v_first ? 'options' THEN
        FOR v_group IN SELECT * FROM jsonb_array_elements(v_product.variants) LOOP
          IF jsonb_typeof(v_group->'options') = 'array' THEN
            v_gname := coalesce(nullif(v_group->>'name', ''), 'Options');
            v_group_modes := v_group_modes || jsonb_build_object(v_gname, lower(coalesce(v_group->>'type', 'other')) = 'addon');
            v_gopts := coalesce(v_gmap->v_gname, '{}'::jsonb);
            FOR v_opt IN SELECT * FROM jsonb_array_elements(v_group->'options') LOOP
              v_mod := coalesce((v_opt->>'price_modifier')::numeric, 0);
              v_opts  := v_opts  || jsonb_build_object(coalesce(v_opt->>'label', ''), v_mod);
              v_gopts := v_gopts || jsonb_build_object(coalesce(v_opt->>'label', ''), v_mod);
            END LOOP;
            v_gmap := v_gmap || jsonb_build_object(v_gname, v_gopts);
          END IF;
        END LOOP;
      ELSE
        SELECT k INTO v_vkey FROM jsonb_object_keys(v_first) k WHERE lower(k) = ANY(v_known) LIMIT 1;
        IF v_vkey IS NULL THEN
          SELECT k INTO v_vkey FROM jsonb_object_keys(v_first) k
           WHERE k NOT IN ('price', 'price_modifier') LIMIT 1;
        END IF;
        v_gopts := '{}'::jsonb;
        IF v_vkey IS NOT NULL THEN
          IF coalesce(v_product.price, 0) > 0 THEN
            v_base := v_product.price;
          ELSE
            SELECT coalesce(min((e->>'price')::numeric), 0) INTO v_base
              FROM jsonb_array_elements(v_product.variants) e
             WHERE coalesce((e->>'price')::numeric, 0) > 0;
          END IF;
          v_gname := upper(left(v_vkey, 1)) || lower(substr(v_vkey, 2));
          FOR v_opt IN SELECT * FROM jsonb_array_elements(v_product.variants) LOOP
            v_mod := greatest(0, round(coalesce((v_opt->>'price')::numeric, 0) - v_base, 2));
            v_opts  := v_opts  || jsonb_build_object(coalesce(v_opt->>v_vkey, ''), v_mod);
            v_gopts := v_gopts || jsonb_build_object(coalesce(v_opt->>v_vkey, ''), v_mod);
          END LOOP;
        ELSE
          v_gname := 'Options';
          FOR v_opt IN SELECT * FROM jsonb_array_elements(v_product.variants) LOOP
            v_mod := coalesce((v_opt->>'price_modifier')::numeric, 0);
            v_opts  := v_opts  || jsonb_build_object(coalesce(v_opt->>'name', v_opt->>'label', ''), v_mod);
            v_gopts := v_gopts || jsonb_build_object(coalesce(v_opt->>'name', v_opt->>'label', ''), v_mod);
          END LOOP;
        END IF;
        v_gmap := jsonb_build_object(v_gname, v_gopts);
      END IF;
    END IF;

    -- Selections: {"group","label"} objects are priced from that exact group;
    -- plain strings (storefront) fall back to the flat label map.
    v_mods_total := 0;
    v_variant_str := NULL;
    IF jsonb_typeof(v_item->'options') = 'array' THEN
      FOR v_sel IN SELECT * FROM jsonb_array_elements(v_item->'options') LOOP
        IF jsonb_typeof(v_sel) = 'object' THEN
          v_grp := v_sel->>'group';
          v_label := v_sel->>'label';
          IF v_grp IS NULL OR v_label IS NULL OR NOT (coalesce(v_gmap->v_grp, '{}'::jsonb) ? v_label) THEN
            RAISE EXCEPTION 'Option "%" is no longer available for %', coalesce(v_label, '?'), v_product.name
              USING ERRCODE = 'P0002';
          END IF;
          v_mod := (v_gmap->v_grp->>v_label)::numeric;
        ELSE
          v_label := v_sel #>> '{}';
          SELECT CASE WHEN count(*) = 1 THEN min(key) ELSE NULL END INTO v_grp
            FROM jsonb_each(v_gmap) WHERE value ? v_label;
          IF NOT (v_opts ? v_label) THEN
            RAISE EXCEPTION 'Option "%" is no longer available for %', v_label, v_product.name
              USING ERRCODE = 'P0002';
          END IF;
          v_mod := (v_opts->>v_label)::numeric;
        END IF;
        -- Never charge for the same selection twice, and honor the editor's
        -- single-choice mode independently of the group's display name.
        v_sel_key := jsonb_build_array(v_grp, v_label)::text;
        IF v_seen ? v_sel_key THEN
          RAISE EXCEPTION 'Option "%" was selected more than once for %', v_label, v_product.name
            USING ERRCODE = '22023';
        END IF;
        v_seen := v_seen || jsonb_build_object(v_sel_key, true);
        IF v_grp IS NOT NULL THEN
          IF NOT coalesce((v_group_modes->>v_grp)::boolean, false)
             AND coalesce((v_group_counts->>v_grp)::int, 0) >= 1 THEN
            RAISE EXCEPTION 'Choose only one option for % on %', v_grp, v_product.name
              USING ERRCODE = '22023';
          END IF;
          v_group_counts := v_group_counts || jsonb_build_object(v_grp, coalesce((v_group_counts->>v_grp)::int, 0) + 1);
        END IF;
        v_mods_total := v_mods_total + v_mod;
        v_variant_str := CASE WHEN v_variant_str IS NULL THEN v_label ELSE v_variant_str || ', ' || v_label END;
      END LOOP;
    END IF;

    v_unit := round(v_product.price + v_mods_total, 2);
    v_subtotal := v_subtotal + v_unit * v_qty;

    v_line_items := v_line_items || jsonb_build_array(jsonb_build_object(
      'key',        coalesce(v_item->>'key', v_product.id || '-' || coalesce(v_variant_str, 'default')),
      'product_id', v_product.id,
      'name',       v_product.name,
      'price',      v_unit,
      'image_url',  v_product.image_url,
      'quantity',   v_qty,
      'variant',    v_variant_str,
      'notes',      nullif(left(coalesce(v_item->>'notes', ''), 500), '')
    ));
  END LOOP;

  v_subtotal := round(v_subtotal, 2);

  v_order_no := public.get_next_order_number(p_tenant_id);

  INSERT INTO orders (tenant_id, order_number, status, type, table_id, table_name,
                      notes, items, subtotal, total_amount, payment_status, payment_method, customer_id)
  VALUES (p_tenant_id, v_order_no, 'pending', p_type, p_table_id, v_table_name,
          nullif(left(coalesce(p_notes, ''), 1000), ''), v_line_items, v_subtotal, v_subtotal,
          'unpaid', 'pending', v_customer)
  RETURNING * INTO v_order;

  INSERT INTO order_items (tenant_id, order_id, product_id, product_name, variant_name,
                           quantity, unit_price, total_price, special_instructions)
  SELECT p_tenant_id, v_order.id, li->>'product_id', li->>'name', li->>'variant',
         (li->>'quantity')::int, (li->>'price')::numeric,
         round((li->>'price')::numeric * (li->>'quantity')::int, 2), li->>'notes'
    FROM jsonb_array_elements(v_line_items) li;

  IF p_table_id IS NOT NULL THEN
    -- One running bill per table: open it on the first order if none is active.
    PERFORM pg_advisory_xact_lock(hashtext('table_session:' || p_table_id));
    IF NOT EXISTS (SELECT 1 FROM table_sessions
                    WHERE table_id = p_table_id AND tenant_id = p_tenant_id AND status = 'active') THEN
      INSERT INTO table_sessions (tenant_id, table_id, table_name, status, started_at, order_ids, total_amount)
      VALUES (p_tenant_id, p_table_id, v_table_name, 'active', now(), '[]'::jsonb, 0);
    END IF;
    UPDATE table_sessions
       SET order_ids    = coalesce(order_ids, '[]'::jsonb) || to_jsonb(v_order.id),
           table_name   = v_table_name,
           total_amount = coalesce(total_amount, 0) + v_subtotal,
           updated_date = now()
     WHERE table_id = p_table_id AND tenant_id = p_tenant_id AND status = 'active';
    UPDATE tables SET status = 'occupied', updated_date = now()
     WHERE id = p_table_id AND tenant_id = p_tenant_id;
  END IF;

  IF v_customer IS NOT NULL THEN
    UPDATE customers
       SET total_orders   = coalesce(total_orders, 0) + 1,
           total_spent    = coalesce(total_spent, 0) + v_subtotal,
           last_order_at  = now(),
           first_order_at = coalesce(first_order_at, now()),
           updated_date   = now()
     WHERE id = v_customer;
  END IF;

  RETURN to_jsonb(v_order);
END;
$function$;

CREATE OR REPLACE FUNCTION public.place_order_once(p_tenant_id text, p_items jsonb, p_request_id uuid, p_type text DEFAULT 'takeaway'::text, p_table_id text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_customer_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_actor text := coalesce(auth.uid()::text, 'guest');
 v_hash text := md5(jsonb_build_object('items',p_items,'type',p_type,'table',p_table_id,'notes',p_notes,'customer',p_customer_id)::text);
 v_previous app.checkout_requests%rowtype;
 v_response jsonb;
begin
 if p_request_id is null then raise exception 'Checkout request key required' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('checkout:' || p_tenant_id || ':' || p_request_id::text,0));
 select * into v_previous from app.checkout_requests where tenant_id=p_tenant_id and request_id=p_request_id;
 if found then
   if v_previous.actor_id<>v_actor then raise exception 'Return to the original signed-in account to retry this checkout' using errcode='42501',hint='checkout_actor_changed'; end if;
   if v_previous.request_hash <> v_hash then raise exception 'This checkout key belongs to a different cart' using errcode='22023'; end if;
   return v_previous.response;
 end if;
 v_response := public.place_order(p_tenant_id,p_items,p_type,p_table_id,p_notes,p_customer_id);
 insert into app.checkout_requests(tenant_id,request_id,actor_id,request_hash,response) values(p_tenant_id,p_request_id,v_actor,v_hash,v_response);
 return v_response;
end $function$;
