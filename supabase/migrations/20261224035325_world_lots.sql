-- Sellio World: every shop has its own lot, and keeps it.
--
-- Alvin, 24 Dec 2026: "for now home seller lot 1 should be mine - Apptelier while the f&b lot 1
-- should be Kopi's Yard. Keep it reserved as I might delete account from time to time to test a
-- full UAT." And 17 Nov 2026: "Other stores who have already signed up, it should be based on the
-- sequence and time of their sign up to allocate."
--
-- Until now Pop-up Street was reshuffled every day with the viewer's own stall first, and the F&B
-- District went by sign-up date, so shops moved whenever an older one came or went. From now on:
--   - app.world_lots says which shop has which lot. A shop gets the lowest free lot of its
--     district the first time it can be seen there (older sign-ups first) and keeps it, also while
--     it is closed for a while. A shop deleted for good leaves its lot free.
--   - A reserved lot (reserved_email) only ever goes to a shop of that owner, and it outlives the
--     shop and the account: sign up again with the same email and the shop has its lot back.
--     public.shop_removal clears a shop table by table; world_lots is not in its list on purpose:
--     deleting the shop empties the lot (the foreign key) and leaves the reservation.
--   - world_get_street and world_get_district answer with each shop's lot, in lot order and the
--     same for everyone, and with the lots kept for a shop that isn't there now ("reserved").
--
-- One new table and three functions private to the database. Replaced: the two shop lists and the
-- street's length, whose live definitions are checked first (md5, 24 Dec 2026). No shop, order,
-- coin or account is changed.

do $guard$
declare
  r record;
begin
  for r in select * from (values
    ('public.world_get_street(text)', 'de19e19227f24531ea078504a6f0cf58'),
    ('public.world_get_district(text)', '258455d9dc6bd3aadb9008bfa2ded8b2'),
    ('app.world_street_layout()', '83996d7f7a1ddf10d00025675173956a')
  ) as x(fn, expected) loop
    if md5(pg_get_functiondef(r.fn::regprocedure)) <> r.expected then
      raise exception '% is not the version this migration replaces (md5 %)', r.fn, md5(pg_get_functiondef(r.fn::regprocedure));
    end if;
  end loop;
end
$guard$;

-- ── The lots ─────────────────────────────────────────────────────────────────────────────────

create table app.world_lots (
  district       text not null check (district in ('popup', 'fnb')),
  lot            integer not null check (lot >= 1),
  tenant_id      text unique references public.tenants(id) on delete set null,
  reserved_email text check (reserved_email = lower(btrim(reserved_email)) and reserved_email <> ''),
  reserved_name  text check (btrim(reserved_name) <> ''),
  given_at       timestamptz,
  primary key (district, lot),
  check ((reserved_email is null) = (reserved_name is null))
);
comment on table app.world_lots is
  'Sellio World: which shop has which lot. tenant_id null: free, or waiting for its owner if reserved_email is set.';
alter table app.world_lots enable row level security;
revoke all on app.world_lots from public, anon, authenticated;

-- The shops that can be seen in a district now: the same tests the two shop lists always made.
create function app.world_live_shops(p_district text)
returns table (tenant_id text, created_date timestamptz, owner_email text)
language sql
stable
security definer
set search_path to ''
as $$
  select t.id, t.created_date, lower(btrim(t.owner_email))
    from public.tenants t
   where t.status = 'active'
     and case p_district
           when 'popup' then t.seller_type = 'individual'
                         and exists (select 1 from app.shop_selling s where s.tenant_id = t.id and s.settings_saved)
           when 'fnb' then t.seller_type = 'merchant' and app.world_is_fnb_industry(t.industry)
           else false
         end
     and app.can_sell(t.id)
     and exists (select 1 from public.products p where p.tenant_id = t.id and p.is_active)
$$;

-- Gives every shop in p_live (the district's shops that can be seen now) a lot, if any has none.
create function app.world_give_lots(p_district text, p_live text[])
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  r record;
  v_shop text;
  v_lot integer;
begin
  if not exists (select 1 from unnest(p_live) as s(id)
                  where not exists (select 1 from app.world_lots l where l.tenant_id = s.id and l.district = p_district))
     and not exists (select 1 from app.world_lots l
                       join public.tenants t on t.id = any(p_live) and lower(btrim(t.owner_email)) = l.reserved_email
                      where l.district = p_district and (l.tenant_id is null or l.tenant_id <> all(p_live))) then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('app.world_lots:' || p_district, 0));

  -- A shop that has moved to this district (a home seller who became a business) leaves its old lot.
  update app.world_lots l set tenant_id = null, given_at = null
   where l.district <> p_district and l.tenant_id = any(p_live);

  -- Reserved lots first: to the oldest shop of the owner each one is kept for.
  for r in
    select l.lot, l.reserved_email from app.world_lots l
     where l.district = p_district and l.reserved_email is not null
       and (l.tenant_id is null or l.tenant_id <> all(p_live))
     order by l.lot
  loop
    select t.id into v_shop
      from public.tenants t
     where t.id = any(p_live) and lower(btrim(t.owner_email)) = r.reserved_email
       and not exists (select 1 from app.world_lots l where l.tenant_id = t.id and l.reserved_email is not null)
     order by t.created_date, t.id
     limit 1;
    if v_shop is not null then
      update app.world_lots l set tenant_id = null, given_at = null where l.tenant_id = v_shop;
      update app.world_lots l set tenant_id = v_shop, given_at = now() where l.district = p_district and l.lot = r.lot;
    end if;
  end loop;

  -- Everyone else, in the order they signed up: the lowest lot that is free.
  for r in
    select t.id from public.tenants t
     where t.id = any(p_live) and not exists (select 1 from app.world_lots l where l.tenant_id = t.id)
     order by t.created_date, t.id
  loop
    select min(n.lot) into v_lot
      from generate_series(1, (select count(*)::integer + 1 from app.world_lots l where l.district = p_district)) as n(lot)
     where not exists (select 1 from app.world_lots l
                        where l.district = p_district and l.lot = n.lot
                          and (l.tenant_id is not null or l.reserved_email is not null));
    insert into app.world_lots (district, lot, tenant_id, given_at) values (p_district, v_lot, r.id, now())
    on conflict (district, lot) do update set tenant_id = excluded.tenant_id, given_at = excluded.given_at;
  end loop;
end
$$;

-- The lots nobody else can have although no shop is on them now: reserved ones by name, and those
-- of shops that are closed for the moment (no name: a closed shop isn't shown anywhere else either).
create function app.world_kept_lots(p_district text, p_live text[])
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('lot', l.lot, 'name', l.reserved_name) order by l.lot), '[]'::jsonb)
    from app.world_lots l
   where l.district = p_district
     and (l.tenant_id is not null or l.reserved_email is not null)
     and (l.tenant_id is null or l.tenant_id <> all(p_live))
$$;

revoke all on function app.world_live_shops(text) from public, anon, authenticated;
revoke all on function app.world_give_lots(text, text[]) from public, anon, authenticated;
revoke all on function app.world_kept_lots(text, text[]) from public, anon, authenticated;

-- ── The street's length: long enough for the last lot in use ─────────────────────────────────

create or replace function app.world_street_layout()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  l jsonb := coalesce(app.world_cfg('street_layout'), '{"x": 3.2, "zmax": 15, "first_row_z": 2, "row_gap": 7, "min_rows": 6, "end_margin": 8}'::jsonb);
  v_live integer; v_last integer; v_rows integer;
begin
  select count(*) into v_live from app.world_live_shops('popup');
  select max(w.lot) into v_last from app.world_lots w
   where w.district = 'popup' and (w.tenant_id is not null or w.reserved_email is not null);
  v_rows := greatest((l ->> 'min_rows')::integer,
                     ceil(least(greatest(v_live, coalesce(v_last, 0)), app.world_cfg_int('street_capacity', 48)) / 2.0)::integer);
  return l || jsonb_build_object(
    'rows', v_rows,
    'zmin', (l ->> 'first_row_z')::numeric - (v_rows - 1) * (l ->> 'row_gap')::numeric - (l ->> 'end_margin')::numeric,
    'live', v_live);
end $function$;

-- ── The two shop lists: by lot, the same for everyone ────────────────────────────────────────
-- (volatile now: the first look at a new shop gives it its lot)

create or replace function public.world_get_street(p_street text default 'popup'::text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_day date := app.shop_today();
  v_public boolean := coalesce((app.world_cfg('street_public'))::text = 'true', false);
  v_my_shop text := case when auth.uid() is not null then app.world_my_shop() end;
  v_live text[];
  v_shops jsonb;
begin
  if p_street is distinct from 'popup' then
    raise exception 'That street does not exist yet.' using errcode = '22023', hint = 'unknown_street';
  end if;

  v_live := array(select s.tenant_id from app.world_live_shops('popup') s);
  perform app.world_give_lots('popup', v_live);

  if not v_public and v_my_shop is null then
    return jsonb_build_object('open', false, 'preview', false, 'shops_live', cardinality(v_live),
                              'min_shops', app.world_cfg_int('street_min_shops', 30), 'shops', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(x.shop order by x.lot), '[]'::jsonb) into v_shops
    from (
      select w.lot,
             jsonb_build_object(
               'tenant_id', t.id,
               'lot', w.lot,
               'slug', t.slug,
               'name', t.name,
               'logo_url', t.logo_url,
               'kind', case when t.industry = 'f&b' then 'Home kitchen' else 'Home shop' end,
               'currency', t.currency,
               'tint', coalesce(tc.primary_color, '#e0449a'),
               'tagline', sc.banner_tagline,
               'area', s.collection_area,
               'collection', s.collection_enabled,
               'delivery', s.delivery_enabled,
               'mine', t.id = v_my_shop,
               'style', jsonb_build_object('awning', coalesce(st.awning, 'sunset'), 'sign', coalesce(st.sign, 'wood'),
                                           'lights', coalesce(st.lights, 'none'), 'decor', coalesce(st.decor, 'none')),
               'menu', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'price', p.price, 'image_url', p.image_url))
                                   from (select p.name, p.price, p.image_url from public.products p
                                          where p.tenant_id = t.id and p.is_active
                                          order by p.is_featured desc nulls last, p.created_date limit 3) p), '[]'::jsonb)
             ) as shop
        from app.world_lots w
        join public.tenants t on t.id = w.tenant_id
        join app.shop_selling s on s.tenant_id = t.id
        left join public.theme_configs tc on tc.tenant_id = t.id
        left join public.storefront_configs sc on sc.tenant_id = t.id
        left join app.world_stall_styles st on st.tenant_id = t.id
       where w.district = 'popup' and w.tenant_id = any(v_live)
       order by w.lot
       limit app.world_cfg_int('street_capacity', 48)
    ) x;

  return jsonb_build_object('open', v_public, 'preview', not v_public, 'shops_live', cardinality(v_live),
                            'min_shops', app.world_cfg_int('street_min_shops', 30), 'day', v_day,
                            'layout', app.world_street_layout(), 'shops', v_shops,
                            'reserved', app.world_kept_lots('popup', v_live));
end $function$;

create or replace function public.world_get_district(p_district text default 'fnb'::text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_live text[];
  v_shops jsonb;
begin
  if p_district is distinct from 'fnb' then
    raise exception 'That district is not open yet.' using errcode = '22023', hint = 'unknown_district';
  end if;

  v_live := array(select s.tenant_id from app.world_live_shops('fnb') s);
  perform app.world_give_lots('fnb', v_live);

  select coalesce(jsonb_agg(x.shop order by x.lot), '[]'::jsonb) into v_shops
    from (
      select w.lot,
             jsonb_build_object(
               'tenant_id', t.id,
               'lot', w.lot,
               'slug', t.slug,
               'name', btrim(t.name),
               'logo_url', coalesce(nullif(btrim(t.logo_url), ''), nullif(btrim(tc.logo_url), '')),
               'kind', 'Café & restaurant',
               'currency', t.currency,
               'tint', coalesce(nullif(btrim(tc.primary_color), ''), '#8b2fc9'),
               'accent', nullif(btrim(tc.accent_color), ''),
               'headline', nullif(btrim(sc.banner_headline), ''),
               'tagline', nullif(btrim(sc.banner_tagline), ''),
               'banner_url', nullif(btrim(sc.banner_bg_image_url), ''),
               'hours_today', case when h.tenant_id is null then null
                                   else jsonb_build_object('open', h.open_time, 'close', h.close_time, 'closed', coalesce(h.is_closed, false)) end,
               'open_now', case
                 when h.tenant_id is null then null
                 when coalesce(h.is_closed, false) then false
                 when app.world_hhmm(h.open_time) is null or app.world_hhmm(h.close_time) is null then null
                 when app.world_hhmm(h.close_time) > app.world_hhmm(h.open_time)
                   then l.local_time >= app.world_hhmm(h.open_time) and l.local_time < app.world_hhmm(h.close_time)
                 else l.local_time >= app.world_hhmm(h.open_time) or l.local_time < app.world_hhmm(h.close_time)
               end,
               'menu', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'price', p.price, 'image_url', p.image_url))
                                   from (select p.name, p.price, p.image_url from public.products p
                                          where p.tenant_id = t.id and p.is_active
                                          order by p.is_featured desc nulls last, (p.image_url is not null) desc, p.created_date
                                          limit 4) p), '[]'::jsonb)
             ) as shop
        from app.world_lots w
        join public.tenants t on t.id = w.tenant_id
        cross join lateral (
          select app.world_local_now(t.timezone) as local_ts
        ) z
        cross join lateral (select z.local_ts::time as local_time, lower(to_char(z.local_ts, 'FMday')) as dow) l
        left join public.theme_configs tc on tc.tenant_id = t.id
        left join public.storefront_configs sc on sc.tenant_id = t.id
        left join lateral (
          select b.tenant_id, b.open_time, b.close_time, b.is_closed from public.business_hours b
           where b.tenant_id = t.id and lower(btrim(b.day_of_week)) = l.dow
           order by b.updated_date desc nulls last limit 1
        ) h on true
       where w.district = 'fnb' and w.tenant_id = any(v_live)
       order by w.lot
       limit app.world_cfg_int('fnb_capacity', 24)
    ) x;

  return jsonb_build_object('district', 'fnb', 'day', app.shop_today(), 'shops', v_shops,
                            'reserved', app.world_kept_lots('fnb', v_live));
end $function$;

-- ── Who has which lot today ──────────────────────────────────────────────────────────────────

-- Lot 1 on Pop-up Street is Apptelier's and lot 1 in the F&B District is Kopi's Yard's, whoever
-- signs up in between. (By the email each shop's owner has now, so no address is written here.)
insert into app.world_lots (district, lot, reserved_email, reserved_name)
select v.district, 1, lower(btrim(t.owner_email)), btrim(t.name)
  from (values ('popup', 'apptelier'), ('fnb', 'kopi-s-yard')) as v(district, slug)
  join public.tenants t on t.slug = v.slug;

select app.world_give_lots('popup', array(select s.tenant_id from app.world_live_shops('popup') s));
select app.world_give_lots('fnb', array(select s.tenant_id from app.world_live_shops('fnb') s));

do $check$
begin
  if (select count(*) from app.world_lots l join public.tenants t on t.id = l.tenant_id
       where l.lot = 1 and l.reserved_email is not null and (l.district, t.slug) in (('popup', 'apptelier'), ('fnb', 'kopi-s-yard'))) <> 2 then
    raise exception 'Lot 1 is not with Apptelier and Kopi''s Yard.';
  end if;
end
$check$;

update app.world_config set note = 'Not used since 24 Dec 2026: every shop keeps its own lot (app.world_lots).' where key = 'stall_order';
