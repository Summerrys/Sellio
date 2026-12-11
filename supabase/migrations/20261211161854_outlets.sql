-- Outlets: one business, several shops on one plan and one bill (Alvin, 11 Dec 2026).
--
-- The main outlet is the shop that holds the plan. Its Stripe subscription carries the plan and
-- an "Extra outlet" item whose quantity is the number of extra outlets (add-outlet and
-- remove-outlet edge functions). Each extra outlet is a shop of its own, with the same owner:
-- its own menu, stock, tables, staff, orders and store page. Its plan record follows the main's
-- (app.sync_outlet_plans), so its limits, store page and lock work as any shop's. Removing an
-- outlet closes it (public.close_outlet): nothing is deleted.
--
-- Until Alvin has tried it, only his test shop can add outlets (entitlement can_add_outlets,
-- off on every plan, on for Kopi's Yard by override). Launch: set it true for growth and pro.

-- 1. Which shop is an outlet of which main ---------------------------------------------------
alter table public.tenants
  add column main_tenant_id text references public.tenants(id) on delete set null,
  add column outlet_name text,
  add column outlet_closed_at timestamptz;

alter table public.tenants
  add constraint tenants_outlet_not_own_main check (main_tenant_id is null or main_tenant_id <> id),
  add constraint tenants_outlet_name_length check (outlet_name is null or char_length(outlet_name) between 1 and 60);

create index tenants_main_tenant_id_idx on public.tenants (main_tenant_id) where main_tenant_id is not null;

comment on column public.tenants.main_tenant_id is
  'An extra outlet: the main outlet, whose plan and Stripe subscription it shares. Null for a main or a single shop.';
comment on column public.tenants.outlet_name is
  'The outlet''s name in the outlet list (Bugis, Tampines). A main without one shows settings.branch_name.';
comment on column public.tenants.outlet_closed_at is
  'When the outlet was removed (public.close_outlet). Closed outlets are kept, hidden and locked.';

alter table public.subscriptions
  add column extra_outlets integer not null default 0 check (extra_outlets >= 0),
  add column billed_by_tenant_id text references public.tenants(id) on delete set null;

comment on column public.subscriptions.extra_outlets is
  'A main outlet: how many extra outlets its Stripe subscription pays for (the Extra outlet item''s quantity).';
comment on column public.subscriptions.billed_by_tenant_id is
  'An extra outlet: the main outlet that pays. Its row follows the main''s (app.sync_outlet_plans) and has no Stripe ids.';

-- Only Sellio links a shop to a main or closes an outlet; a shop's team can't (it would give a
-- shop another shop's plan). The name of an outlet is theirs to change.
create or replace function app.guard_outlet_link()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      if new.main_tenant_id is not null or new.outlet_closed_at is not null then
        raise exception 'Outlets are added from the main outlet.' using errcode = '42501';
      end if;
    elsif new.main_tenant_id is distinct from old.main_tenant_id
       or new.outlet_closed_at is distinct from old.outlet_closed_at then
      raise exception 'Outlets are added and removed from the main outlet.' using errcode = '42501';
    end if;
  end if;
  return new;
end
$$;

create trigger tenants_guard_outlet_link
  before insert or update on public.tenants
  for each row execute function app.guard_outlet_link();

-- 2. An outlet's plan follows its main's ------------------------------------------------------
-- Each open outlet's plan record: the main's plan, status, period, grace and bill, with no
-- Stripe ids (the main's subscription pays); its order count and limits stay its own
-- (check_order_limit, sync_subscription_limits). Its shop status as sync_stripe_billing_state
-- sets a main's.
create or replace function app.sync_outlet_plans(p_main text)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_sub public.subscriptions%rowtype;
  v_status text;
  v_rows integer := 0;
begin
  select * into v_sub
    from public.subscriptions s
   where s.tenant_id = p_main and s.billed_by_tenant_id is null;
  if not found then
    return 0;
  end if;

  v_status := case
    when v_sub.status = 'trial' then 'trial'
    when v_sub.status = 'active' then 'active'
    when v_sub.status = 'past_due' then case when v_sub.grace_period_ends_at > now() then 'active' else 'suspended' end
    else 'suspended'
  end;

  insert into public.subscriptions as s (
    tenant_id, tier, billing_cycle, status, amount, currency,
    current_period_start, current_period_end, cancel_at, cancelled_at, grace_period_ends_at,
    last_invoice_id, invoice_status, invoice_amount_due_minor, invoice_currency, invoice_hosted_url,
    next_payment_attempt, last_payment_error_code, last_payment_error_message,
    billed_by_tenant_id, orders_this_period, orders_period_reset_at)
  select t.id, v_sub.tier, v_sub.billing_cycle, v_sub.status, null, v_sub.currency,
         v_sub.current_period_start, v_sub.current_period_end, v_sub.cancel_at, v_sub.cancelled_at, v_sub.grace_period_ends_at,
         v_sub.last_invoice_id, v_sub.invoice_status, v_sub.invoice_amount_due_minor, v_sub.invoice_currency, v_sub.invoice_hosted_url,
         v_sub.next_payment_attempt, v_sub.last_payment_error_code, v_sub.last_payment_error_message,
         p_main, 0, now()
    from public.tenants t
   where t.main_tenant_id = p_main and t.outlet_closed_at is null
  on conflict (tenant_id) do update set
    tier = excluded.tier,
    billing_cycle = excluded.billing_cycle,
    status = excluded.status,
    currency = excluded.currency,
    current_period_start = excluded.current_period_start,
    current_period_end = excluded.current_period_end,
    cancel_at = excluded.cancel_at,
    cancelled_at = excluded.cancelled_at,
    grace_period_ends_at = excluded.grace_period_ends_at,
    last_invoice_id = excluded.last_invoice_id,
    invoice_status = excluded.invoice_status,
    invoice_amount_due_minor = excluded.invoice_amount_due_minor,
    invoice_currency = excluded.invoice_currency,
    invoice_hosted_url = excluded.invoice_hosted_url,
    next_payment_attempt = excluded.next_payment_attempt,
    last_payment_error_code = excluded.last_payment_error_code,
    last_payment_error_message = excluded.last_payment_error_message,
    billed_by_tenant_id = excluded.billed_by_tenant_id,
    updated_date = now()
  -- Never another subscription's record (an outlet can't hold a plan of its own).
  where s.stripe_subscription_id is null;

  update public.tenants t
     set billing_status = v_sub.status,
         plan = case when v_sub.tier in ('starter', 'growth', 'pro') then v_sub.tier else t.plan end,
         status = v_status,
         updated_date = now()
   where t.main_tenant_id = p_main
     and t.outlet_closed_at is null
     and (t.billing_status is distinct from v_sub.status
          or t.status is distinct from v_status
          or (v_sub.tier in ('starter', 'growth', 'pro') and t.plan is distinct from v_sub.tier));
  get diagnostics v_rows = row_count;
  return v_rows;
end
$$;

create or replace function app.outlets_follow_main_plan()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.billed_by_tenant_id is null
     and exists (select 1 from public.tenants t
                  where t.main_tenant_id = new.tenant_id and t.outlet_closed_at is null) then
    perform app.sync_outlet_plans(new.tenant_id);
  end if;
  return null;
end
$$;

create trigger subscriptions_outlets_follow
  after insert or update of tier, billing_cycle, status, currency, current_period_start, current_period_end,
    cancel_at, cancelled_at, grace_period_ends_at, last_invoice_id, invoice_status, invoice_amount_due_minor,
    invoice_currency, invoice_hosted_url, next_payment_attempt, last_payment_error_code, last_payment_error_message
  on public.subscriptions
  for each row execute function app.outlets_follow_main_plan();

-- 3. A new outlet gets no welcome email (its owner has one already) ---------------------------
create or replace function app.tenants_welcome_email()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_business_now    boolean;
  v_business_before boolean := false;
begin
  begin
    if new.main_tenant_id is not null then
      return null;
    end if;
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
end $function$;

-- 4. Who may add outlets (until launch: Alvin's test shop) ------------------------------------
insert into public.entitlement_definitions (key, kind, description, enforced_in)
values ('can_add_outlets', 'boolean', 'Add outlets: more shops on one plan and one bill',
        'add-outlet edge function via public.outlet_info; public.my_outlets (can_add)');

insert into public.plan_entitlements (plan_key, entitlement, value) values
  ('starter', 'can_add_outlets', 'false'),
  ('growth', 'can_add_outlets', 'false'),
  ('pro', 'can_add_outlets', 'false'),
  ('personal', 'can_add_outlets', 'false'),
  ('lapsed', 'can_add_outlets', 'false');

insert into public.tenant_entitlement_overrides (tenant_id, entitlement, value, reason, created_by)
values ('d708cbbc-02f4-4349-b89c-7177c1778b99', 'can_add_outlets', 'true',
        'Outlets: Alvin''s test (Kopi''s Yard) before launch, 12 Dec 2026', 'outlets-beta');

-- 5. The outlets of a business, for its team ---------------------------------------------------
-- The open outlets of the business p_tenant_id belongs to that the signed-in person works in,
-- main first, and what adding one would take.
create or replace function public.my_outlets(p_tenant_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_main text;
  v_main_row public.tenants%rowtype;
  v_sub public.subscriptions%rowtype;
  v_plan text;
  v_max integer;
  v_count integer;
  v_owner boolean;
  v_gate boolean;
begin
  if not app.is_member(p_tenant_id) then
    raise exception 'Not a member of this store' using errcode = '42501';
  end if;
  select coalesce(t.main_tenant_id, t.id) into v_main from public.tenants t where t.id = p_tenant_id;
  select * into v_main_row from public.tenants t where t.id = v_main;
  select * into v_sub from public.subscriptions s where s.tenant_id = v_main;
  v_plan := app.tenant_plan(v_main);
  v_max := app.entitlement_limit(v_main, 'max_branches');
  select 1 + count(*) into v_count
    from public.tenants t where t.main_tenant_id = v_main and t.outlet_closed_at is null;
  v_owner := app.is_owner(v_main);
  v_gate := coalesce(app.entitled(v_main, 'can_add_outlets'), false);

  return jsonb_build_object(
    'main', v_main,
    'mainName', v_main_row.name,
    'country', v_main_row.country,
    'plan', v_plan,
    'cycle', v_sub.billing_cycle,
    'periodEnd', v_sub.current_period_end,
    'count', v_count,
    'max', v_max,
    'isOwner', v_owner,
    'gate', v_gate,
    'canAdd', v_owner and v_gate and v_plan in ('growth', 'pro')
              and v_sub.stripe_subscription_id is not null
              and (v_max is null or v_count < v_max),
    'outlets', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id,
               'name', t.name,
               'outletName', coalesce(t.outlet_name, nullif(btrim(t.settings ->> 'branch_name'), '')),
               'address', t.address,
               'slug', t.slug,
               'main', t.main_tenant_id is null)
             order by (t.main_tenant_id is not null), t.created_date)
        from public.tenants t
       where (t.id = v_main or t.main_tenant_id = v_main)
         and t.outlet_closed_at is null
         and app.is_member(t.id)), '[]'::jsonb)
  );
end
$$;

-- 6. For the add-outlet and remove-outlet edge functions (service role) ------------------------
create or replace function public.outlet_info(p_tenant_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_t public.tenants%rowtype;
  v_main public.tenants%rowtype;
  v_sub public.subscriptions%rowtype;
begin
  select * into v_t from public.tenants t where t.id = p_tenant_id;
  if not found then
    return jsonb_build_object('found', false);
  end if;
  select * into v_main from public.tenants t where t.id = coalesce(v_t.main_tenant_id, v_t.id);
  select * into v_sub from public.subscriptions s where s.tenant_id = v_main.id;
  return jsonb_build_object(
    'found', true,
    'id', v_t.id,
    'isOutlet', v_t.main_tenant_id is not null,
    'closed', v_t.outlet_closed_at is not null,
    'outletName', coalesce(v_t.outlet_name, nullif(btrim(v_t.settings ->> 'branch_name'), '')),
    'main', v_main.id,
    'mainName', v_main.name,
    'country', v_main.country,
    'plan', app.tenant_plan(v_main.id),
    'tier', v_sub.tier,
    'cycle', v_sub.billing_cycle,
    'status', v_sub.status,
    'periodEnd', v_sub.current_period_end,
    'stripeSubscriptionId', v_sub.stripe_subscription_id,
    'extraOutlets', coalesce(v_sub.extra_outlets, 0),
    'open', (select count(*) from public.tenants o where o.main_tenant_id = v_main.id and o.outlet_closed_at is null),
    'max', app.entitlement_limit(v_main.id, 'max_branches'),
    'gate', coalesce(app.entitled(v_main.id, 'can_add_outlets'), false)
  );
end
$$;

-- A new outlet of p_main, after its extra outlet is paid for (add-outlet). Its roles and the
-- owner's login are the main's; its look, store page settings and opening hours are copied from
-- the main; its menu is copied from p_copy_menu_from (any open outlet of the business) or starts
-- empty. Copied items keep their photos (the same files: see app.shop_file_in_use), track no
-- stock until the owner counts it, and drop photos inside descriptions (those must be the shop's
-- own files). A retry with the same p_request_id gets the same outlet.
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
  v_id text := gen_random_uuid()::text;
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
    v_id, v_main.name, v_slug, v_main.logo_url, v_main.industry, 'trial', v_main.plan, v_main.owner_email,
    v_address, v_main.phone, v_main.country, v_main.currency, v_main.timezone,
    coalesce(v_main.settings, '{}'::jsonb) - 'outlet_request_id'
      || jsonb_build_object('branch_name', v_name)
      || case when v_request is null then '{}'::jsonb else jsonb_build_object('outlet_request_id', v_request) end,
    p_actor_email, 'merchant', false, v_main.payment_qr_url, v_main.payment_qr_label,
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
         c.logo_url, c.favicon_url, c.font_family, c.custom_css, p_actor_email
    from public.theme_configs c where c.tenant_id = p_main;
  insert into public.storefront_configs (tenant_id, banner_headline, banner_tagline, banner_bg_color,
    banner_bg_image_url, banner_height, featured_section_title, show_featured, show_category_tabs,
    product_layout, show_product_description, show_stock_badge, font_family, banner_position_x,
    banner_position_y, banner_height_px, banner_zoom, show_promo_ticker, menu_density,
    banner_edge_left_color, banner_edge_right_color, typography_scale)
  select v_id, c.banner_headline, c.banner_tagline, c.banner_bg_color, c.banner_bg_image_url,
         c.banner_height, c.featured_section_title, c.show_featured, c.show_category_tabs,
         c.product_layout, c.show_product_description, c.show_stock_badge, c.font_family,
         c.banner_position_x, c.banner_position_y, c.banner_height_px, c.banner_zoom,
         c.show_promo_ticker, c.menu_density, c.banner_edge_left_color, c.banner_edge_right_color,
         c.typography_scale
    from public.storefront_configs c where c.tenant_id = p_main;
  insert into public.business_hours (tenant_id, day_of_week, open_time, close_time, is_closed, created_by)
  select v_id, h.day_of_week, h.open_time, h.close_time, h.is_closed, p_actor_email
    from public.business_hours h where h.tenant_id = p_main;

  -- The menu.
  if p_copy_menu_from is not null then
    select coalesce(jsonb_object_agg(c.id, gen_random_uuid()::text), '{}'::jsonb) into v_cat_map
      from public.categories c where c.tenant_id = p_copy_menu_from;
    insert into public.categories (id, tenant_id, name, slug, description, image_url, sort_order, is_active, created_by)
    select v_cat_map ->> c.id, v_id, c.name, c.slug, c.description, c.image_url, c.sort_order, c.is_active, p_actor_email
      from public.categories c where c.tenant_id = p_copy_menu_from;

    select coalesce(jsonb_object_agg(p.id, gen_random_uuid()::text), '{}'::jsonb) into v_prod_map
      from public.products p where p.tenant_id = p_copy_menu_from;
    insert into public.products (id, tenant_id, category_id, name, slug, description, description_doc, price,
      cost_price, image_url, sku, stock_quantity, low_stock_threshold, is_active, is_featured, tags, variants,
      images, compare_at_price, suggested_category, track_inventory, sort_order, image_credits, food_info,
      explore_kind, created_by)
    select v_prod_map ->> p.id, v_id, v_cat_map ->> p.category_id, p.name, p.slug, p.description,
           case
             when p.description_doc is null then null
             when exists (select 1 from jsonb_array_elements(p.description_doc -> 'blocks') b
                           where b.value ->> 'type' = 'photo')
               then jsonb_set(p.description_doc, '{blocks}', coalesce(
                      (select jsonb_agg(b.value order by b.ord)
                         from jsonb_array_elements(p.description_doc -> 'blocks') with ordinality b(value, ord)
                        where b.value ->> 'type' <> 'photo'), '[]'::jsonb))
             else p.description_doc
           end,
           p.price, p.cost_price, p.image_url, p.sku, 0, p.low_stock_threshold, p.is_active, p.is_featured,
           p.tags, p.variants, p.images, p.compare_at_price, p.suggested_category, false, p.sort_order,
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

-- Removing an outlet (remove-outlet, after its extra outlet is taken off the bill): it stops
-- selling, leaves its store page and the outlet list, and its logins stop. Nothing is deleted.
create or replace function public.close_outlet(p_outlet text, p_actor_email text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_t public.tenants%rowtype;
begin
  select * into v_t from public.tenants t where t.id = p_outlet for update;
  if not found then
    raise exception 'Outlet not found.' using errcode = 'P0002', hint = 'outlet_not_found';
  end if;
  if v_t.main_tenant_id is null then
    raise exception 'The main outlet can''t be removed.' using errcode = '22023', hint = 'main_outlet';
  end if;
  if v_t.outlet_closed_at is not null then
    return jsonb_build_object('closed', true, 'already', true);
  end if;

  update public.tenants
     set outlet_closed_at = now(), status = 'suspended', is_public = false, updated_date = now()
   where id = p_outlet;
  insert into public.tenant_entitlement_overrides (tenant_id, entitlement, value, reason, created_by)
  values (p_outlet, 'can_sell', 'false', 'Outlet removed by ' || coalesce(p_actor_email, 'Sellio'), 'outlet-removed')
  on conflict (tenant_id, entitlement) do update
    set value = excluded.value, reason = excluded.reason, created_by = excluded.created_by, expires_at = null;
  update public.subscriptions
     set status = 'cancelled', cancelled_at = now(), updated_date = now()
   where tenant_id = p_outlet and stripe_subscription_id is null;
  update public.tenant_users set status = 'suspended' where tenant_id = p_outlet and status = 'active';
  -- Anyone whose app opened on it opens on another of their shops (the main, for the owner).
  update public.app_users u
     set tenant_id = (select tu.tenant_id from public.tenant_users tu
                       where lower(tu.user_email) = lower(u.email) and tu.status = 'active'
                       order by (tu.tenant_id = v_t.main_tenant_id) desc, tu.created_date
                       limit 1)
   where u.tenant_id = p_outlet;
  return jsonb_build_object('closed', true, 'already', false);
end
$$;

revoke all on function app.sync_outlet_plans(text) from public, anon, authenticated;
revoke all on function public.my_outlets(text) from public, anon;
grant execute on function public.my_outlets(text) to authenticated;
revoke all on function public.outlet_info(text) from public, anon, authenticated;
revoke all on function public.create_outlet(text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.close_outlet(text, text) from public, anon, authenticated;
grant execute on function public.outlet_info(text) to service_role;
grant execute on function public.create_outlet(text, text, text, text, text, text) to service_role;
grant execute on function public.close_outlet(text, text) to service_role;

-- 7. A photo, logo or banner a shop still shows can't be removed ------------------------------
-- Copied items share their photo files with the shop they were copied from, and a copied store
-- page its banner: removing one in one outlet must not break it in another. A file no shop shows
-- any more can be removed as before.
create or replace function app.shop_file_in_use(p_name text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  with f as (select app.product_photo_prefix() || p_name as url)
  select exists (select 1 from public.products p, f
                  where split_part(p.image_url, '?', 1) = f.url
                     or coalesce(p.images, '[]'::jsonb) @> jsonb_build_array(f.url))
      or exists (select 1 from public.categories c, f where split_part(c.image_url, '?', 1) = f.url)
      or exists (select 1 from public.tenants t, f
                  where split_part(t.logo_url, '?', 1) = f.url or split_part(t.payment_qr_url, '?', 1) = f.url)
      or exists (select 1 from public.theme_configs c, f
                  where split_part(c.logo_url, '?', 1) = f.url or split_part(c.favicon_url, '?', 1) = f.url)
      or exists (select 1 from public.storefront_configs c, f where split_part(c.banner_bg_image_url, '?', 1) = f.url)
$$;
grant execute on function app.shop_file_in_use(text) to authenticated;

create policy "Shop files: not while a shop still shows them"
  on storage.objects
  as restrictive
  for delete
  to authenticated
  using (bucket_id is distinct from 'product-images' or not app.shop_file_in_use(name));

-- 8. A checkout from an outlet is not attached (its plan is the main's) -----------------------
create or replace function public.shop_checkout_check(p_tenant_id text, p_email text, p_phone text, p_customer_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_tenant public.tenants%rowtype;
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '');
  v_owners text[];
  v_via text;
begin
  if p_tenant_id is null or btrim(p_tenant_id) = '' then
    return jsonb_build_object('found', false);
  end if;
  select * into v_tenant from public.tenants t where t.id = p_tenant_id;
  if not found then
    return jsonb_build_object('found', false);
  end if;

  select coalesce(array_agg(distinct x.email), '{}'::text[]) into v_owners
    from (select lower(btrim(v_tenant.owner_email)) as email
          union
          select lower(btrim(tu.user_email))
            from public.tenant_users tu
           where tu.tenant_id = p_tenant_id
             and coalesce(tu.is_owner, false)
             and coalesce(tu.status, 'active') = 'active') x
   where x.email is not null and x.email <> '';

  if v_email is not null and v_email = any(v_owners) then
    v_via := 'email';
  elsif v_phone is not null and length(v_phone) >= 8 and (
        exists (select 1 from public.app_users au
                 where lower(btrim(au.email)) = any(v_owners)
                   and regexp_replace(coalesce(au.phone, ''), '\D', '', 'g') = v_phone)
     or exists (select 1 from public.tenant_users tu
                 where tu.tenant_id = p_tenant_id
                   and coalesce(tu.is_owner, false)
                   and coalesce(tu.status, 'active') = 'active'
                   and regexp_replace(coalesce(tu.user_phone, ''), '\D', '', 'g') = v_phone)) then
    v_via := 'phone';
  elsif p_customer_id is not null and (
        p_customer_id = v_tenant.stripe_customer_id
     or exists (select 1 from public.subscriptions s
                 where s.tenant_id = p_tenant_id and s.stripe_customer_id = p_customer_id)) then
    v_via := 'customer';
  end if;

  return jsonb_build_object(
    'found', true,
    'matched', v_via is not null,
    'via', v_via,
    'name', btrim(v_tenant.name),
    'ownerEmail', nullif(array_to_string(v_owners, ', '), ''),
    'hasUsedTrial', coalesce(v_tenant.has_used_trial, false),
    'sellerType', v_tenant.seller_type,
    'outletOf', v_tenant.main_tenant_id,
    'openOutlets', (select count(*) from public.tenants o
                     where o.main_tenant_id = v_tenant.id and o.outlet_closed_at is null));
end
$function$;
