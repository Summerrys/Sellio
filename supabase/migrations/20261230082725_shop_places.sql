-- Where shops are, for the map on Sellio's Home (Alvin, 30 Dec 2026: "the map in 3D … to show the
-- location of the users", with the shops near them).
--
-- A shop is on the map only after it says where it is; nothing is filled in for anyone.
--   - A merchant's place is its door. The owner sets it, or staff who may edit the shop's settings.
--   - A home seller's place is only an area: the middle of a square about 550 m wide. The phone sends
--     no more than that, and it is rounded again here before it is kept, so a home can't end up in this
--     table even from a changed app. It is rounded once more before it is shown, so a business that
--     becomes a home seller shows only its area from then on.
--   - Taken off the map (Alvin, 30 Dec 2026: at once, and restorable), the pin goes straight away and the place is
--     kept, so that the shop, or one of Sellio's admins, can put it back. The shop's owner is told when an admin does.
--
-- One new private table and new functions; no table or function that exists is changed, and nothing else
-- uses these, so they can be taken away again.

create table app.shop_places (
  tenant_id  text primary key references public.tenants (id) on delete cascade,
  lat        double precision not null check (lat between -85 and 85),
  lng        double precision not null check (lng between -180 and 180),
  exact      boolean not null, -- true: a merchant's door. false: only the area
  area       text check (char_length(area) <= 60),
  set_by     uuid,
  updated_at timestamptz not null default now(),
  off_at     timestamptz, -- when it was taken off the map; null: it is on it
  off_by     uuid
);
comment on table app.shop_places is 'Where each shop is on the map of Sellio''s Home: a merchant''s door, a home seller''s area only. Read and written through functions alone.';
alter table app.shop_places enable row level security;
revoke all on table app.shop_places from public, anon, authenticated, service_role;

-- The middle of the square a place falls in: 0.005 degrees, about 550 m, each way.
create function app.place_square(p double precision)
 returns double precision
 language sql
 immutable
 set search_path to ''
as $function$
  select round(((floor(p / 0.005) + 0.5) * 0.005)::numeric, 4)::double precision
$function$;
revoke all on function app.place_square(double precision) from public;

-- Metres between two places (the same sum as src/home/geo.js).
create function app.metres_between(p_lat double precision, p_lng double precision, p_lat2 double precision, p_lng2 double precision)
 returns double precision
 language sql
 immutable
 set search_path to ''
as $function$
  select 6371008 * sqrt(power(radians(p_lng2 - p_lng) * cos(radians((p_lat + p_lat2) / 2)), 2) + power(radians(p_lat2 - p_lat), 2))
$function$;
revoke all on function app.metres_between(double precision, double precision, double precision, double precision) from public;

-- Stops anyone who may not set this shop's place; else says what kind of shop it is.
create function app.place_editor(p_tenant_id text)
 returns text
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare v_type text;
begin
  select coalesce(t.seller_type, 'merchant') into v_type from public.tenants t where t.id = p_tenant_id;
  if v_type is null then
    raise exception 'Shop not found.' using errcode = '22023', hint = 'not_a_shop';
  end if;
  if v_type = 'merchant' then
    if not app.has_permission(p_tenant_id, 'settings.edit') then
      raise exception 'You can''t change this shop''s settings.' using errcode = '42501', hint = 'not_allowed';
    end if;
  elsif not app.is_owner(p_tenant_id) then
    raise exception 'Only the shop owner can change these settings.' using errcode = '42501', hint = 'not_owner';
  end if;
  return v_type;
end $function$;
revoke all on function app.place_editor(text) from public;

-- For the shop: its place ('set': on the map; 'off': taken off, and kept), and whether shoppers can see it there yet.
create function public.my_shop_place(p_tenant_id text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
  v_type text := app.place_editor(p_tenant_id);
  r app.shop_places;
begin
  select * into r from app.shop_places s where s.tenant_id = p_tenant_id;
  return jsonb_build_object(
    'type', v_type,
    'set', r.tenant_id is not null and r.off_at is null,
    'off', r.off_at is not null,
    'lat', case when v_type = 'merchant' then r.lat else app.place_square(r.lat) end,
    'lng', case when v_type = 'merchant' then r.lng else app.place_square(r.lng) end,
    'exact', coalesce(r.exact, false) and v_type = 'merchant',
    'area', r.area,
    'updated_at', r.updated_at,
    -- (what it sells: the picture on its pin)
    'kinds', (select coalesce(jsonb_agg(distinct app.listing_kind(p.explore_kind, t.industry)) filter (where app.listing_kind(p.explore_kind, t.industry) is not null), '[]'::jsonb)
                from public.products p join public.tenants t on t.id = p.tenant_id where p.tenant_id = p_tenant_id and coalesce(p.is_active, true)),
    'on_sale', (select t.is_public and t.slug is not null and app.can_sell(t.id)
                       and exists (select 1 from public.products p where p.tenant_id = t.id and coalesce(p.is_active, true))
                  from public.tenants t where t.id = p_tenant_id));
end $function$;

create function public.save_shop_place(p_tenant_id text, p_lat double precision, p_lng double precision, p_area text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_type text := app.place_editor(p_tenant_id);
  v_door boolean := v_type = 'merchant';
  v_area text := app.shop_text(to_jsonb(p_area), 60, 'The area');
begin
  -- ("NaN" is above every number here, so it fails this too)
  if p_lat is null or p_lng is null or not (p_lat between -85 and 85) or not (p_lng between -180 and 180) or (p_lat = 0 and p_lng = 0) then
    raise exception 'Choose where your shop is on the map.' using errcode = '22023', hint = 'no_place';
  end if;
  insert into app.shop_places as s (tenant_id, lat, lng, exact, area, set_by, updated_at)
  values (p_tenant_id,
          case when v_door then round(p_lat::numeric, 5)::double precision else app.place_square(p_lat) end,
          case when v_door then round(p_lng::numeric, 5)::double precision else app.place_square(p_lng) end,
          v_door, v_area, auth.uid(), now())
  on conflict (tenant_id) do update set
    lat = excluded.lat, lng = excluded.lng, exact = excluded.exact, area = excluded.area,
    set_by = excluded.set_by, updated_at = excluded.updated_at, off_at = null, off_by = null;
  return public.my_shop_place(p_tenant_id);
end $function$;

-- Off the map, at once, and back on it. (The place is kept; the shop itself stays on Sellio.)
create function public.hide_shop_place(p_tenant_id text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  perform app.place_editor(p_tenant_id);
  update app.shop_places s set off_at = now(), off_by = auth.uid() where s.tenant_id = p_tenant_id and s.off_at is null;
  return public.my_shop_place(p_tenant_id);
end $function$;

create function public.show_shop_place(p_tenant_id text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  perform app.place_editor(p_tenant_id);
  update app.shop_places s set off_at = null, off_by = null where s.tenant_id = p_tenant_id and s.off_at is not null;
  return public.my_shop_place(p_tenant_id);
end $function$;

-- For Sellio's admins: the shops that have taken their pin off, the latest first (never where they are), ...
create function public.admin_hidden_places()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
begin
  if not app.is_sellio_admin() then
    raise exception 'This is for Sellio''s admins.' using errcode = '42501', hint = 'not_admin';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('tenant_id', t.id, 'name', btrim(t.name), 'slug', t.slug, 'logo_url', t.logo_url,
                                        'type', coalesce(t.seller_type, 'merchant'), 'area', s.area, 'off_at', s.off_at)
                     order by s.off_at desc, t.id)
      from app.shop_places s
      join public.tenants t on t.id = s.tenant_id
     where s.off_at is not null), '[]'::jsonb);
end $function$;

-- ... and one of them back on the map, for a shop that has asked. Its owner is told. False: it wasn't off.
create function public.admin_show_place(p_tenant_id text)
 returns boolean
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if not app.is_sellio_admin() then
    raise exception 'This is for Sellio''s admins.' using errcode = '42501', hint = 'not_admin';
  end if;
  update app.shop_places s set off_at = null, off_by = null where s.tenant_id = p_tenant_id and s.off_at is not null;
  if not found then return false; end if;
  begin
    insert into public.notifications (user_email, type, title, message, data, link, priority)
    select o.e, 'shop_place', 'Your shop is back on the map', left('Sellio put ' || btrim(t.name) || ' back on its map. You can take it off again in Settings.', 2000),
           jsonb_build_object('shop_id', p_tenant_id), '/TenantSettings', 'normal'
      from public.tenants t cross join lateral app.referral_owner_emails(t.id) o(e)
     where t.id = p_tenant_id;
  exception when others then
    raise warning 'The shop was not told that its pin is back: %', sqlerrm;
  end;
  return true;
end $function$;

-- For everyone: the shops on the map. The same shops as on Explore (explore_shops), when they have said
-- where they are.
create function public.explore_places()
 returns table (id text, slug text, name text, logo_url text, type text, industry text, country text, currency text,
                lat double precision, lng double precision, exact boolean, area text, kinds text[],
                open_now boolean, opens text, closes text, in_world boolean, picks jsonb)
 language sql
 stable security definer
 set search_path to ''
as $function$
  with shops as materialized (
    select t.id, t.slug, btrim(t.name) as name, t.logo_url, coalesce(t.seller_type, 'merchant') as type, t.industry, t.country,
           coalesce(t.currency, 'SGD') as currency, app.world_local_now(t.timezone) as local_now,
           s.lat, s.lng, s.exact, s.area, i.kinds, i.last_listed
      from app.shop_places s
      join public.tenants t on t.id = s.tenant_id
      cross join lateral (
        select max(p.created_date) as last_listed, count(*) as items,
               array_agg(distinct app.listing_kind(p.explore_kind, t.industry)) filter (where app.listing_kind(p.explore_kind, t.industry) is not null) as kinds
          from public.products p
         where p.tenant_id = t.id and coalesce(p.is_active, true)
      ) i
     where s.off_at is null
       and t.is_public
       and t.slug is not null
       and app.can_sell(t.id)
       and i.items > 0
     order by i.last_listed desc nulls last, t.id
     limit 500
  ),
  street as materialized (
    select l.tenant_id from app.world_live_shops('popup') l
    union all
    select l.tenant_id from app.world_live_shops('fnb') l
  )
  select s.id, s.slug, s.name, s.logo_url, s.type, s.industry, s.country, s.currency,
         case when s.type = 'merchant' then s.lat else app.place_square(s.lat) end,
         case when s.type = 'merchant' then s.lng else app.place_square(s.lng) end,
         s.exact and s.type = 'merchant',
         -- (a home seller's own words for where buyers collect, when they have written any)
         case when s.type = 'merchant' then s.area
              else coalesce((select nullif(btrim(c.collection_area), '') from app.shop_selling c where c.tenant_id = s.id and c.settings_saved), s.area) end,
         coalesce(s.kinds, '{}'::text[]),
         h.open_now,
         -- (closed: when it opens next, today or tomorrow)
         case when h.open_now = false then to_char(coalesce(h.opens_today, h.opens_tomorrow), 'HH24:MI') end,
         case when h.open_now then to_char(h.closes, 'HH24:MI') end,
         exists (select 1 from street x where x.tenant_id = s.id),
         coalesce((
           select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'price', x.price, 'image_url', x.image_url)
                            order by x.created_date desc nulls last, x.id)
             from (select p.id, btrim(p.name) as name, p.price, btrim(p.image_url) as image_url, p.created_date
                     from public.products p
                    where p.tenant_id = s.id
                      and coalesce(p.is_active, true)
                      and nullif(btrim(coalesce(p.image_url, '')), '') is not null
                    order by p.created_date desc nulls last, p.id
                    limit 3) x
         ), '[]'::jsonb)
    from shops s
    left join lateral (
      select case when a.shut then false
                  when a.opens is null or a.closes is null then null
                  when a.closes > a.opens then s.local_now::time >= a.opens and s.local_now::time < a.closes
                  else s.local_now::time >= a.opens or s.local_now::time < a.closes end as open_now,
             a.closes,
             case when not a.shut and s.local_now::time < a.opens then a.opens end as opens_today,
             case when not b.shut then b.opens end as opens_tomorrow
        from (select coalesce(d.is_closed, false) as shut, app.world_hhmm(d.open_time) as opens, app.world_hhmm(d.close_time) as closes
                from public.business_hours d
               where d.tenant_id = s.id and lower(btrim(d.day_of_week)) = lower(to_char(s.local_now, 'FMday'))
               order by d.updated_date desc nulls last limit 1) a
        left join lateral (
             select coalesce(d.is_closed, false) as shut, app.world_hhmm(d.open_time) as opens
                from public.business_hours d
               where d.tenant_id = s.id and lower(btrim(d.day_of_week)) = lower(to_char(s.local_now + interval '1 day', 'FMday'))
               order by d.updated_date desc nulls last limit 1) b on true
    ) h on s.type = 'merchant'
   order by s.last_listed desc nulls last, s.id
$function$;

-- For everyone: what is for sale, the nearest shops' first. The place asked about is used for the sum and
-- kept nowhere. The rows are explore_search's. An item counts 420 m further for each newer one of its shop
-- before it, so one shop doesn't fill the list; shops that haven't said where they are come last.
create function public.explore_near(p_lat double precision, p_lng double precision, p_kind text default null, p_country text default null, p_limit integer default 14)
 returns table (product_id text, product_name text, price numeric, compare_at_price numeric, image_url text, listed_at timestamptz,
                shop_id text, shop_name text, shop_slug text, shop_logo_url text, shop_type text, currency text, total_count bigint)
 language sql
 stable security definer
 set search_path to ''
as $function$
  with shops as materialized (
    select t.id, btrim(t.name) as name, t.slug, t.logo_url, t.seller_type, t.industry, coalesce(t.currency, 'SGD') as currency,
           case when t.seller_type = 'individual' then app.metres_between(p_lat, p_lng, app.place_square(s.lat), app.place_square(s.lng))
                else app.metres_between(p_lat, p_lng, s.lat, s.lng) end as away
      from public.tenants t
      left join app.shop_places s on s.tenant_id = t.id and s.off_at is null
     where t.is_public
       and t.slug is not null
       and app.can_sell(t.id)
       and (p_country is null or t.country = p_country)
       and (case coalesce(p_kind, 'all')
              when 'home'      then t.seller_type = 'individual'
              when 'shops'     then t.seller_type = 'merchant'
              when 'merchants' then t.seller_type = 'merchant'
              else true
            end)
  ),
  items as (
    select p.id, btrim(p.name) as name, p.price, p.compare_at_price, btrim(p.image_url) as image_url, p.created_date,
           s.id as shop_id, s.name as shop_name, s.slug, s.logo_url, s.seller_type, s.currency, s.away,
           row_number() over (partition by s.id order by p.created_date desc nulls last, p.id) as shop_rank
      from shops s
      join public.products p on p.tenant_id = s.id
     where coalesce(p.is_active, true)
       and nullif(btrim(coalesce(p.image_url, '')), '') is not null
       and (coalesce(p_kind, 'all') not in ('food', 'goods') or app.listing_kind(p.explore_kind, s.industry) = p_kind)
  )
  select i.id, i.name, i.price, i.compare_at_price, i.image_url, i.created_date,
         i.shop_id, i.shop_name, i.slug, i.logo_url, i.seller_type, i.currency,
         count(*) over ()
    from items i
   order by i.away + (i.shop_rank - 1) * 420 nulls last, i.shop_rank, i.created_date desc nulls last, i.id
   limit least(greatest(coalesce(p_limit, 14), 1), 60)
$function$;

-- Shoppers read (visitors too). Only a signed-in person can ask about or change a shop's place, and
-- app.place_editor stops anyone but its own people.
revoke all on function public.explore_places() from public;
revoke all on function public.explore_near(double precision, double precision, text, text, integer) from public;
revoke all on function public.my_shop_place(text) from public, anon;
revoke all on function public.save_shop_place(text, double precision, double precision, text) from public, anon;
revoke all on function public.hide_shop_place(text) from public, anon;
revoke all on function public.show_shop_place(text) from public, anon;
revoke all on function public.admin_hidden_places() from public, anon;
revoke all on function public.admin_show_place(text) from public, anon;
grant execute on function public.explore_places() to anon, authenticated, service_role;
grant execute on function public.explore_near(double precision, double precision, text, text, integer) to anon, authenticated, service_role;
grant execute on function public.my_shop_place(text) to authenticated, service_role;
grant execute on function public.save_shop_place(text, double precision, double precision, text) to authenticated, service_role;
grant execute on function public.hide_shop_place(text) to authenticated, service_role;
grant execute on function public.show_shop_place(text) to authenticated, service_role;
grant execute on function public.admin_hidden_places() to authenticated, service_role;
grant execute on function public.admin_show_place(text) to authenticated, service_role;
