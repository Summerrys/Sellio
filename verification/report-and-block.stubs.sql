-- What verification/report-and-block.test.mjs builds on: the chat, likes and presence tables (the columns that are used),
-- and the functions that show shops, items and chats, copied word for word from the live database on 30 Dec 2026.
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create schema storage; create table storage.objects (bucket_id text, name text);
create table public.categories (id text primary key, tenant_id text, name text);
alter table app.shop_selling add column if not exists collection_enabled boolean default true, add column if not exists collection_notes text, add column if not exists delivery_enabled boolean default false, add column if not exists delivery_fee_mode text default 'included',
  add column if not exists delivery_fee numeric default 0, add column if not exists delivery_free_above numeric, add column if not exists delivery_areas text, add column if not exists delivery_notes text, add column if not exists preorder_enabled boolean default false, add column if not exists preorder_min_days int default 1;
create function app.shop_today(p_timezone text default null) returns date language sql stable as $$ select current_date $$;
create function app.shop_selling_for(p_tenant_id text) returns app.shop_selling language sql stable as $$ select s from app.shop_selling s where s.tenant_id = p_tenant_id $$;
alter table public.products add column if not exists image_credits jsonb, add column if not exists track_inventory boolean default false;
create table public.listing_likes (product_id text not null references public.products (id) on delete cascade, user_id uuid not null references auth.users (id) on delete cascade, created_at timestamptz not null default now(), primary key (product_id, user_id));
create table public.chat_conversations (id text primary key default gen_random_uuid(), tenant_id text not null, product_id text, buyer_email text not null, buyer_name text, product_name text, product_image_url text, created_at timestamptz default now(),
  last_message_at timestamptz default now(), last_message_preview text, last_sender text, buyer_unread int not null default 0, seller_unread int not null default 0, buyer_read_at timestamptz, seller_read_at timestamptz);
create unique index chat_one_each on public.chat_conversations (product_id, buyer_email) where product_id is not null;
create table public.chat_messages (id bigserial primary key, conversation_id text not null, sender_role text not null, body text, image_path text, created_at timestamptz not null default now());
create table public.chat_member_state (conversation_id text, email text, archived_at timestamptz, cleared_at timestamptz, primary key (conversation_id, email));
create table public.user_presence (email text primary key, online boolean, last_seen_at timestamptz);

CREATE OR REPLACE FUNCTION app.chat_team_emails(p_tenant_id text)
 RETURNS SETOF text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select distinct lower(btrim(tu.user_email))
    from public.tenant_users tu
    left join public.roles r on r.id = tu.role_id and r.tenant_id = tu.tenant_id
   where tu.tenant_id = p_tenant_id
     and tu.status = 'active'
     and nullif(btrim(coalesce(tu.user_email, '')), '') is not null
     and (coalesce(tu.is_owner, false)
          or coalesce(r.permissions, '[]'::jsonb) ? 'chats.view'
          or coalesce(r.permissions, '[]'::jsonb) ? '*')
$function$;

CREATE OR REPLACE FUNCTION app.chat_seller_tenants()
 RETURNS TABLE(tenant_id text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select distinct tu.tenant_id
    from public.tenant_users tu
    left join public.roles r on r.id = tu.role_id and r.tenant_id = tu.tenant_id
   where lower(tu.user_email) = app.jwt_email()
     and tu.status = 'active'
     and (coalesce(tu.is_owner, false)
          or coalesce(r.permissions, '[]'::jsonb) ? 'chats.view'
          or coalesce(r.permissions, '[]'::jsonb) ? '*')
$function$;

CREATE OR REPLACE FUNCTION app.chat_is_seller(p_tenant_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select app.has_permission(p_tenant_id, 'chats.view')
$function$;

CREATE OR REPLACE FUNCTION app.chat_presence(p_tenant_id text, p_buyer_email text, p_viewer_role text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'online', coalesce(bool_or(up.online and up.last_seen_at > now() - interval '2 minutes'), false),
    'last_seen_at', max(up.last_seen_at))
    from (
      select e.email from app.chat_team_emails(p_tenant_id) as e(email) where p_viewer_role = 'buyer'
      union
      select p_buyer_email where p_viewer_role <> 'buyer'
    ) who
    join public.user_presence up on up.email = who.email
$function$;

CREATE OR REPLACE FUNCTION app.explore_listed(p_kind text)
 RETURNS TABLE(id text, tenant_id text, name text, shop_name text, created_date timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.id, t.id, btrim(p.name), btrim(t.name), p.created_date
    from public.products p
    join public.tenants t on t.id = p.tenant_id
   where t.is_public
     and t.slug is not null
     and app.can_sell(t.id)
     and coalesce(p.is_active, true)
     and nullif(btrim(coalesce(p.image_url, '')), '') is not null
     and (case coalesce(p_kind, 'all')
            when 'food'      then app.listing_kind(p.explore_kind, t.industry) = 'food'
            when 'goods'     then app.listing_kind(p.explore_kind, t.industry) = 'goods'
            when 'home'      then t.seller_type = 'individual'
            when 'shops'     then t.seller_type = 'merchant'
            when 'merchants' then t.seller_type = 'merchant'
            else true
          end)
$function$;

CREATE OR REPLACE FUNCTION public.explore_feed(p_search text DEFAULT NULL::text, p_kind text DEFAULT NULL::text, p_limit integer DEFAULT 24, p_offset integer DEFAULT 0)
 RETURNS TABLE(product_id text, product_name text, price numeric, compare_at_price numeric, image_url text, listed_at timestamp with time zone, shop_id text, shop_name text, shop_slug text, shop_logo_url text, shop_type text, currency text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with q as (select nullif(lower(btrim(coalesce(p_search, ''))), '') as term),
  items as (
    select p.id, btrim(p.name) as name, p.price, p.compare_at_price,
           btrim(p.image_url) as image_url, p.created_date,
           t.id as shop_id, btrim(t.name) as shop_name, t.slug, t.logo_url,
           t.seller_type, coalesce(t.currency, 'SGD') as currency,
           row_number() over (partition by t.id order by p.created_date desc nulls last, p.id) as shop_rank
      from public.products p
      join public.tenants t on t.id = p.tenant_id
     cross join q
     where t.is_public
       and t.slug is not null
       and app.can_sell(t.id)
       and coalesce(p.is_active, true)
       and nullif(btrim(coalesce(p.image_url, '')), '') is not null
       and (q.term is null
            or strpos(lower(coalesce(p.name, '')), q.term) > 0
            or strpos(lower(coalesce(t.name, '')), q.term) > 0)
       and (case coalesce(p_kind, 'all')
              when 'food'      then app.listing_kind(p.explore_kind, t.industry) = 'food'
              when 'goods'     then app.listing_kind(p.explore_kind, t.industry) = 'goods'
              when 'home'      then t.seller_type = 'individual'
              when 'shops'     then t.seller_type = 'merchant'
              when 'merchants' then t.seller_type = 'merchant'
              else true
            end)
  )
  select id, name, price, compare_at_price, image_url, created_date,
         shop_id, shop_name, slug, logo_url, seller_type, currency
    from items
   order by shop_rank, created_date desc nulls last, id
   limit least(greatest(coalesce(p_limit, 24), 1), 60)
  offset greatest(coalesce(p_offset, 0), 0)
$function$;

CREATE OR REPLACE FUNCTION public.explore_merchants(p_search text DEFAULT NULL::text, p_limit integer DEFAULT 24, p_offset integer DEFAULT 0, p_country text DEFAULT NULL::text)
 RETURNS TABLE(shop_id text, shop_name text, shop_slug text, shop_logo_url text, industry text, item_count bigint, preview_images text[], last_listed_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with q as (select nullif(lower(btrim(coalesce(p_search, ''))), '') as term)
  select t.id,
         btrim(t.name),
         t.slug,
         t.logo_url,
         t.industry,
         count(p.id),
         (array_agg(btrim(p.image_url) order by p.created_date desc nulls last, p.id)
            filter (where nullif(btrim(coalesce(p.image_url, '')), '') is not null))[1:4],
         max(p.created_date)
    from public.tenants t
    join public.products p on p.tenant_id = t.id and coalesce(p.is_active, true)
   cross join q
   where t.is_public
     and t.slug is not null
     and t.seller_type = 'merchant'
     and app.can_sell(t.id)
     and (q.term is null or strpos(lower(coalesce(t.name, '')), q.term) > 0)
     and (p_country is null or t.country = p_country)
   group by t.id, t.name, t.slug, t.logo_url, t.industry
   order by max(p.created_date) desc nulls last, t.id
   limit least(greatest(coalesce(p_limit, 24), 1), 60)
  offset greatest(coalesce(p_offset, 0), 0)
$function$;

CREATE OR REPLACE FUNCTION public.explore_kinds(p_country text DEFAULT NULL::text)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select array_remove(array[
    case when exists (select 1 from app.explore_listed('food') l join public.tenants t on t.id = l.tenant_id
                       where p_country is null or t.country = p_country) then 'food' end,
    case when exists (select 1 from app.explore_listed('goods') l join public.tenants t on t.id = l.tenant_id
                       where p_country is null or t.country = p_country) then 'goods' end,
    case when exists (select 1 from app.explore_listed('home') l join public.tenants t on t.id = l.tenant_id
                       where p_country is null or t.country = p_country) then 'home' end,
    case when exists (select 1 from public.explore_merchants(null, 1, 0, p_country)) then 'merchants' end
  ], null)
$function$;

CREATE OR REPLACE FUNCTION public.explore_near(p_lat double precision, p_lng double precision, p_kind text DEFAULT NULL::text, p_country text DEFAULT NULL::text, p_limit integer DEFAULT 14)
 RETURNS TABLE(product_id text, product_name text, price numeric, compare_at_price numeric, image_url text, listed_at timestamp with time zone, shop_id text, shop_name text, shop_slug text, shop_logo_url text, shop_type text, currency text, total_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

CREATE OR REPLACE FUNCTION public.explore_places()
 RETURNS TABLE(id text, slug text, name text, logo_url text, type text, industry text, country text, currency text, lat double precision, lng double precision, exact boolean, area text, kinds text[], open_now boolean, opens text, closes text, in_world boolean, picks jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

CREATE OR REPLACE FUNCTION public.explore_search(p_search text DEFAULT NULL::text, p_kind text DEFAULT NULL::text, p_sort text DEFAULT 'best'::text, p_deal text[] DEFAULT NULL::text[], p_country text DEFAULT NULL::text, p_currency text DEFAULT 'SGD'::text, p_min numeric DEFAULT NULL::numeric, p_max numeric DEFAULT NULL::numeric, p_limit integer DEFAULT 24, p_offset integer DEFAULT 0)
 RETURNS TABLE(product_id text, product_name text, price numeric, compare_at_price numeric, image_url text, listed_at timestamp with time zone, shop_id text, shop_name text, shop_slug text, shop_logo_url text, shop_type text, currency text, total_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with q as (
    select nullif(lower(btrim(coalesce(p_search, ''))), '') as term,
           nullif(btrim(regexp_replace(lower(coalesce(p_search, '')), '[^[:alnum:]]+', ' ', 'g')), '') as words,
           upper(coalesce(nullif(btrim(p_currency), ''), 'SGD')) as cur,
           coalesce(p_deal, '{}'::text[]) as deal,
           case when p_sort in ('recent', 'price_asc', 'price_desc') then p_sort else 'best' end as sort
  ),
  items as (
    select p.id,
           btrim(p.name) as name,
           p.price,
           p.compare_at_price,
           btrim(p.image_url) as image_url,
           p.created_date,
           t.id as shop_id,
           btrim(t.name) as shop_name,
           t.slug,
           t.logo_url,
           t.seller_type,
           coalesce(t.currency, 'SGD') as currency,
           row_number() over (partition by t.id order by p.created_date desc nulls last, p.id) as shop_rank,
           ' ' || btrim(regexp_replace(lower(coalesce(p.name, '')), '[^[:alnum:]]+', ' ', 'g')) || ' ' as name_words
      from public.products p
      join public.tenants t on t.id = p.tenant_id
      left join app.shop_selling s on s.tenant_id = t.id and s.settings_saved
     cross join q
     where t.is_public
       and t.slug is not null
       and app.can_sell(t.id)
       and coalesce(p.is_active, true)
       and nullif(btrim(coalesce(p.image_url, '')), '') is not null
       and (q.term is null
            or strpos(lower(coalesce(p.name, '')), q.term) > 0
            or strpos(lower(coalesce(t.name, '')), q.term) > 0)
       and (case coalesce(p_kind, 'all')
              when 'food'      then app.listing_kind(p.explore_kind, t.industry) = 'food'
              when 'goods'     then app.listing_kind(p.explore_kind, t.industry) = 'goods'
              when 'home'      then t.seller_type = 'individual'
              when 'shops'     then t.seller_type = 'merchant'
              when 'merchants' then t.seller_type = 'merchant'
              else true
            end)
       and (p_country is null or t.country = p_country)
       and (cardinality(q.deal) = 0
            or ('meetup' = any(q.deal)
                and (t.seller_type = 'merchant' or (t.seller_type = 'individual' and coalesce(s.collection_enabled, true))))
            or ('delivery' = any(q.deal)
                and t.seller_type = 'individual' and coalesce(s.delivery_enabled, false)))
       and ((p_min is null and p_max is null)
            or (coalesce(t.currency, 'SGD') = q.cur
                and (p_min is null or p.price >= p_min)
                and (p_max is null or p.price <= p_max)))
  ),
  ranked as (
    select i.*,
           case when q.term is null then 0
                when lower(i.name) = q.term then 5
                when q.words is not null and strpos(i.name_words, ' ' || q.words || ' ') > 0 then 4
                when q.words is not null and strpos(i.name_words, ' ' || q.words) > 0 then 3
                when strpos(lower(i.name), q.term) > 0 then 2
                else 1
           end as match_rank,
           (select count(*) from public.listing_likes ll where ll.product_id = i.id) as likes
      from items i
     cross join q
  )
  select r.id, r.name, r.price, r.compare_at_price, r.image_url, r.created_date,
         r.shop_id, r.shop_name, r.slug, r.logo_url, r.seller_type, r.currency,
         count(*) over () as total_count
    from ranked r
   cross join q
   order by
     case when q.sort in ('price_asc', 'price_desc') then r.currency = q.cur end desc nulls last,
     case when q.sort = 'price_asc' then r.price end asc nulls last,
     case when q.sort = 'price_desc' then r.price end desc nulls last,
     case when q.sort = 'best' and q.term is not null then r.match_rank end desc nulls last,
     case when q.sort = 'best' and q.term is not null then r.likes end desc nulls last,
     case when q.sort = 'best' and q.term is null then r.shop_rank end asc nulls last,
     r.created_date desc nulls last,
     r.id
   limit least(greatest(coalesce(p_limit, 24), 1), 60)
  offset greatest(coalesce(p_offset, 0), 0)
$function$;

CREATE OR REPLACE FUNCTION public.explore_shops(p_limit integer DEFAULT 20, p_country text DEFAULT NULL::text)
 RETURNS TABLE(shop_id text, shop_name text, shop_slug text, shop_logo_url text, shop_type text, item_count bigint, currency text, picks jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with shops as (
    select t.id, btrim(t.name) as name, t.slug, t.logo_url, t.seller_type,
           count(p.id) as item_count,
           coalesce(t.currency, 'SGD') as currency,
           max(p.created_date) as last_listed
      from public.tenants t
      join public.products p on p.tenant_id = t.id and coalesce(p.is_active, true)
     where t.is_public
       and t.slug is not null
       and app.can_sell(t.id)
       and (p_country is null or t.country = p_country)
     group by t.id, t.name, t.slug, t.logo_url, t.seller_type, t.currency
     order by max(p.created_date) desc nulls last, t.id
     limit least(greatest(coalesce(p_limit, 20), 1), 50)
  )
  select s.id, s.name, s.slug, s.logo_url, s.seller_type, s.item_count, s.currency,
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
   order by s.last_listed desc nulls last, s.id
$function$;

CREATE OR REPLACE FUNCTION public.explore_similar(p_product_id text, p_limit integer DEFAULT 8, p_offset integer DEFAULT 0)
 RETURNS TABLE(product_id text, product_name text, price numeric, compare_at_price numeric, image_url text, listed_at timestamp with time zone, shop_id text, shop_name text, shop_slug text, shop_logo_url text, shop_type text, currency text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with src as (
    select p.id, p.tenant_id, p.price, coalesce(t.currency, 'SGD') as currency, t.country,
           coalesce(t.industry, '') = 'f&b' as food, t.seller_type,
           lower(btrim(coalesce(c.name, ''))) as category,
           array(select distinct w.word
                   from regexp_split_to_table(lower(coalesce(p.name, '')), '[^[:alnum:]]+') as w(word)
                  where length(w.word) >= 2) as words
      from public.products p
      join public.tenants t on t.id = p.tenant_id
      left join public.categories c on c.id = p.category_id
     where p.id = p_product_id
       and ((coalesce(t.is_public, false) and app.can_sell(t.id) and coalesce(p.is_active, true))
            or (app.jwt_email() is not null and app.is_member(t.id)))
  ),
  pool as (
    select p.id, btrim(p.name) as name, p.price, p.compare_at_price, btrim(p.image_url) as image_url,
           p.created_date, t.id as shop_id, btrim(t.name) as shop_name, t.slug, t.logo_url,
           t.seller_type, coalesce(t.currency, 'SGD') as currency, t.country,
           coalesce(t.industry, '') = 'f&b' as food,
           lower(btrim(coalesce(c.name, ''))) as category,
           ' ' || btrim(regexp_replace(lower(coalesce(p.name, '')), '[^[:alnum:]]+', ' ', 'g')) || ' ' as name_words
      from public.products p
      join public.tenants t on t.id = p.tenant_id
      left join public.categories c on c.id = p.category_id
     where t.is_public
       and t.slug is not null
       and app.can_sell(t.id)
       and coalesce(p.is_active, true)
       and nullif(btrim(coalesce(p.image_url, '')), '') is not null
       and p.id is distinct from p_product_id
  ),
  scored as (
    select pl.*,
           (select count(*) from unnest(s.words) as w(word) where strpos(pl.name_words, ' ' || w.word || ' ') > 0) * 4
           + case when s.category <> '' and pl.category = s.category then 3 else 0 end
           + case when pl.food = s.food then 2 else 0 end
           + case when pl.seller_type = s.seller_type then 1 else 0 end
           + case when pl.currency = s.currency and s.price > 0
                       and pl.price between s.price * 0.5 and s.price * 2 then 1 else 0 end
           + case when s.country is not null and pl.country = s.country then 1 else 0 end
           - case when pl.shop_id = s.tenant_id then 1 else 0 end as score
      from pool pl
     cross join src s
  ),
  ranked as (
    select sc.*,
           row_number() over (partition by sc.shop_id order by sc.score desc, sc.created_date desc nulls last, sc.id) as shop_rank
      from scored sc
  )
  select r.id, r.name, r.price, r.compare_at_price, r.image_url, r.created_date,
         r.shop_id, r.shop_name, r.slug, r.logo_url, r.seller_type, r.currency
    from ranked r
   order by (r.shop_rank > 2), r.score desc, r.shop_rank, r.created_date desc nulls last, r.id
   limit least(greatest(coalesce(p_limit, 8), 1), 30)
  offset greatest(coalesce(p_offset, 0), 0)
$function$;

CREATE OR REPLACE FUNCTION public.my_liked_listings(p_limit integer DEFAULT 40, p_offset integer DEFAULT 0)
 RETURNS TABLE(product_id text, product_name text, price numeric, compare_at_price numeric, image_url text, liked_at timestamp with time zone, shop_name text, shop_slug text, currency text, available boolean, sold_out boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.id, btrim(p.name), p.price, p.compare_at_price, nullif(btrim(coalesce(p.image_url, '')), ''),
         l.created_at, btrim(t.name), t.slug, coalesce(t.currency, 'SGD'),
         coalesce(t.is_public, false) and t.slug is not null and app.can_sell(t.id) and coalesce(p.is_active, true),
         coalesce(p.track_inventory, false) and coalesce(p.stock_quantity = 0, false)
    from public.listing_likes l
    join public.products p on p.id = l.product_id
    join public.tenants t on t.id = p.tenant_id
   where l.user_id = auth.uid()
   order by l.created_at desc, p.id
   limit least(greatest(coalesce(p_limit, 40), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0)
$function$;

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

CREATE OR REPLACE FUNCTION public.explore_item(p_product_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_email text := app.jwt_email();
  r record;
begin
  select p.id, btrim(p.name) as name, p.description, p.description_doc, p.food_info,
         p.price, p.compare_at_price,
         p.image_url, p.images, p.image_credits, p.created_date, p.variants,
         coalesce(p.track_inventory, false) and coalesce(p.stock_quantity = 0, false) as sold_out,
         t.id as shop_id, btrim(t.name) as shop_name, t.slug, t.logo_url, t.seller_type,
         t.industry, coalesce(t.currency, 'SGD') as currency, t.created_date as shop_since,
         coalesce(t.is_public, false) and app.can_sell(t.id) and coalesce(p.is_active, true) as visible
    into r
    from public.products p
    join public.tenants t on t.id = p.tenant_id
   where p.id = p_product_id
     and t.slug is not null
     and ((coalesce(t.is_public, false) and app.can_sell(t.id) and coalesce(p.is_active, true))
          or (v_email is not null and app.is_member(t.id)));
  if not found then return null; end if;

  return jsonb_build_object(
    'visible', r.visible,
    'product', jsonb_build_object(
      'id', r.id,
      'name', r.name,
      'description', r.description,
      'description_doc', r.description_doc,
      'food_info', r.food_info,
      'price', r.price,
      'compare_at_price', r.compare_at_price,
      'images', (
        select coalesce(jsonb_agg(u.url order by u.first_at), '[]'::jsonb)
          from (
            select x.url, min(x.ord) as first_at
              from (
                select nullif(btrim(coalesce(r.image_url, '')), '') as url, 0::bigint as ord
                union all
                select nullif(btrim(case jsonb_typeof(e.value)
                                      when 'string' then e.value #>> '{}'
                                      when 'object' then e.value ->> 'url'
                                    end), ''), e.ord
                  from jsonb_array_elements(case when jsonb_typeof(r.images) = 'array' then r.images else '[]'::jsonb end)
                       with ordinality as e(value, ord)
              ) x
             where x.url is not null
             group by x.url
          ) u),
      'image_credits', coalesce(r.image_credits, '{}'::jsonb), 'sold_out', r.sold_out,
      'variants', case when jsonb_typeof(r.variants) = 'array' then r.variants else '[]'::jsonb end,
      'likes', (select count(*) from public.listing_likes l where l.product_id = r.id),
      'listed_at', r.created_date),
    'shop', jsonb_build_object(
      'id', r.shop_id,
      'name', r.shop_name,
      'slug', r.slug,
      'logo_url', r.logo_url,
      'type', r.seller_type,
      'industry', r.industry,
      'currency', r.currency,
      'since', r.shop_since,
      'item_count', (select count(*) from public.products p2
                      where p2.tenant_id = r.shop_id and coalesce(p2.is_active, true))),
    'selling', public.get_shop_selling(r.shop_id),
    'more', (
      select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'price', m.price,
                                                   'compare_at_price', m.compare_at_price, 'image_url', m.image_url)
                                order by m.created_date desc nulls last, m.id), '[]'::jsonb)
        from (
          select p3.id, btrim(p3.name) as name, p3.price, p3.compare_at_price,
                 btrim(p3.image_url) as image_url, p3.created_date
            from public.products p3
           where p3.tenant_id = r.shop_id
             and p3.id <> r.id
             and coalesce(p3.is_active, true)
             and nullif(btrim(coalesce(p3.image_url, '')), '') is not null
           order by p3.created_date desc nulls last, p3.id
           limit 6
        ) m),
    'viewer', case when v_email is null then null else jsonb_build_object(
      'is_own', app.is_member(r.shop_id),
      'conversation_id', (select c.id from public.chat_conversations c
                           where c.product_id = r.id and c.buyer_email = v_email),
      'liked', exists (select 1 from public.listing_likes l
                        where l.product_id = r.id and l.user_id = auth.uid())) end);
end $function$;

CREATE OR REPLACE FUNCTION public.chat_list(p_box text DEFAULT 'buying'::text, p_tenant_id text DEFAULT NULL::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_archived boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_email text := app.jwt_email();
  v_role text := case p_box when 'buying' then 'buyer' else 'seller' end;
  v jsonb;
begin
  if v_email is null then
    raise exception 'Sign in to see your chats.' using errcode = '42501', hint = 'sign_in';
  end if;
  if p_box is null or p_box not in ('buying', 'selling') then
    raise exception 'Unknown chat list.' using errcode = '22023', hint = 'bad_box';
  end if;
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'id', x.id,
             'box', p_box,
             'tenant_id', x.tenant_id,
             'shop_name', btrim(t.name),
             'shop_slug', t.slug,
             'shop_logo_url', t.logo_url,
             'buyer_name', coalesce(x.buyer_name, 'Buyer'),
             'product_id', x.product_id,
             'product_name', coalesce(btrim(p.name), x.product_name),
             'product_image_url', coalesce(nullif(btrim(coalesce(p.image_url, '')), ''), x.product_image_url),
             'price', p.price,
             'currency', coalesce(t.currency, 'SGD'),
             'last_message_at', x.last_message_at,
             'last_message_preview', x.last_message_preview,
             'from_me', x.last_sender = v_role,
             'unread', case when x.cleared_at is null then x.unread
                            else least(x.unread, (select count(*) from public.chat_messages m
                                                   where m.conversation_id = x.id and m.created_at > x.cleared_at
                                                     and m.sender_role <> v_role)) end,
             'archived', x.archived_at is not null,
             'online', (pr.p ->> 'online')::boolean,
             'last_seen_at', pr.p -> 'last_seen_at')
           order by x.last_message_at desc, x.id), '[]'::jsonb)
    into v
    from (
      select c.id, c.tenant_id, c.buyer_email, c.buyer_name, c.product_id, c.product_name, c.product_image_url,
             c.last_message_at, c.last_message_preview, c.last_sender,
             case p_box when 'buying' then c.buyer_unread else c.seller_unread end as unread,
             s.archived_at, s.cleared_at
        from public.chat_conversations c
        left join public.chat_member_state s on s.conversation_id = c.id and s.email = v_email
       where case p_box
               when 'buying' then c.buyer_email = v_email
               else c.tenant_id in (select st.tenant_id from app.chat_seller_tenants() st)
                    and (p_tenant_id is null or c.tenant_id = p_tenant_id)
             end
         and (s.cleared_at is null or c.last_message_at > s.cleared_at)
         and case when coalesce(p_archived, false) then s.archived_at is not null else s.archived_at is null end
       order by c.last_message_at desc, c.id
       limit least(greatest(coalesce(p_limit, 50), 1), 100)
      offset greatest(coalesce(p_offset, 0), 0)
    ) x
    join public.tenants t on t.id = x.tenant_id
    left join public.products p on p.id = x.product_id
    cross join lateral (select app.chat_presence(x.tenant_id, x.buyer_email, v_role) as p) pr;
  return v;
end $function$;

CREATE OR REPLACE FUNCTION public.chat_unread()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with me as (select app.jwt_email() as email),
  mine as (
    select 'buying' as box, 'buyer' as role, c.id, c.tenant_id, c.buyer_unread as unread,
           c.last_message_at, s.archived_at, s.cleared_at
      from public.chat_conversations c
      cross join me
      left join public.chat_member_state s on s.conversation_id = c.id and s.email = me.email
     where me.email is not null and c.buyer_email = me.email
    union all
    select 'selling', 'seller', c.id, c.tenant_id, c.seller_unread,
           c.last_message_at, s.archived_at, s.cleared_at
      from public.chat_conversations c
      cross join me
      left join public.chat_member_state s on s.conversation_id = c.id and s.email = me.email
     where c.tenant_id in (select st.tenant_id from app.chat_seller_tenants() st)
  ),
  shown as (
    select m.box, m.tenant_id, m.archived_at is not null as archived,
           case when m.cleared_at is null then m.unread
                else least(m.unread, (select count(*) from public.chat_messages cm
                                       where cm.conversation_id = m.id and cm.created_at > m.cleared_at
                                         and cm.sender_role <> m.role)) end as unread
      from mine m
     where m.cleared_at is null or m.last_message_at > m.cleared_at
  )
  select jsonb_build_object(
    'buying', (select count(*) from shown where box = 'buying' and not archived and unread > 0),
    'selling', (select count(*) from shown where box = 'selling' and not archived and unread > 0),
    'by_tenant', coalesce((select jsonb_object_agg(tenant_id, n) from (
                   select tenant_id, count(*) as n from shown
                    where box = 'selling' and not archived and unread > 0 group by tenant_id) t), '{}'::jsonb),
    'archived', jsonb_build_object(
      'buying', (select jsonb_build_object('chats', count(*), 'unread', count(*) filter (where unread > 0))
                   from shown where box = 'buying' and archived),
      'selling', (select jsonb_build_object('chats', count(*), 'unread', count(*) filter (where unread > 0))
                    from shown where box = 'selling' and archived),
      'by_tenant', coalesce((select jsonb_object_agg(tenant_id, jsonb_build_object('chats', n, 'unread', u)) from (
                     select tenant_id, count(*) as n, count(*) filter (where unread > 0) as u from shown
                      where box = 'selling' and archived group by tenant_id) t), '{}'::jsonb)))
$function$;

CREATE OR REPLACE FUNCTION public.chat_thread(p_conversation_id text, p_after_id bigint DEFAULT NULL::bigint, p_before_id bigint DEFAULT NULL::bigint, p_limit integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_email text := app.jwt_email();
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  c public.chat_conversations%rowtype;
  v_role text;
  v_archived boolean := false;
  v_cleared timestamptz;
  v_presence jsonb;
  v_head jsonb;
  v_messages jsonb;
  v_more boolean;
begin
  if v_email is null then
    raise exception 'Sign in to see your chats.' using errcode = '42501', hint = 'sign_in';
  end if;
  select * into c from public.chat_conversations where id = p_conversation_id;
  if found and c.buyer_email = v_email then
    v_role := 'buyer';
  elsif found and app.chat_is_seller(c.tenant_id) then
    v_role := 'seller';
  else
    raise exception 'This chat isn''t available.' using errcode = 'P0002', hint = 'not_found';
  end if;
  select s.archived_at is not null, s.cleared_at into v_archived, v_cleared
    from public.chat_member_state s where s.conversation_id = c.id and s.email = v_email;
  v_archived := coalesce(v_archived, false);
  v_presence := app.chat_presence(c.tenant_id, c.buyer_email, v_role);

  select jsonb_build_object(
           'id', c.id,
           'my_role', v_role,
           'tenant_id', c.tenant_id,
           'shop_name', btrim(t.name),
           'shop_slug', t.slug,
           'shop_logo_url', t.logo_url,
           'buyer_name', coalesce(c.buyer_name, 'Buyer'),
           'product_id', c.product_id,
           'product_name', coalesce(btrim(p.name), c.product_name),
           'product_image_url', coalesce(nullif(btrim(coalesce(p.image_url, '')), ''), c.product_image_url),
           'price', p.price,
           'compare_at_price', p.compare_at_price,
           'currency', coalesce(t.currency, 'SGD'),
           'listing_available', p.id is not null and coalesce(p.is_active, true)
                                and coalesce(t.is_public, false) and t.slug is not null and app.can_sell(t.id),
           'sold_out', coalesce(p.track_inventory, false) and coalesce(p.stock_quantity = 0, false),
           'other_read_at', case v_role when 'buyer' then c.seller_read_at else c.buyer_read_at end,
           'unread', case v_role when 'buyer' then c.buyer_unread else c.seller_unread end,
           'archived', v_archived,
           'online', (v_presence ->> 'online')::boolean,
           'last_seen_at', v_presence -> 'last_seen_at')
    into v_head
    from public.tenants t
    left join public.products p on p.id = c.product_id
   where t.id = c.tenant_id;

  if p_after_id is not null then
    with page as (
      select cm.id, cm.sender_role, cm.body, cm.image_path, cm.created_at,
             row_number() over (order by cm.id) as rn
        from public.chat_messages cm
       where cm.conversation_id = c.id and cm.id > p_after_id
         and (v_cleared is null or cm.created_at > v_cleared)
       order by cm.id
       limit v_limit + 1)
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'sender_role', sender_role, 'from_me', sender_role = v_role,
                                                 'body', body, 'image_path', image_path, 'created_at', created_at)
                              order by id) filter (where rn <= v_limit), '[]'::jsonb),
           count(*) > v_limit
      into v_messages, v_more
      from page;
  else
    with page as (
      select cm.id, cm.sender_role, cm.body, cm.image_path, cm.created_at,
             row_number() over (order by cm.id desc) as rn
        from public.chat_messages cm
       where cm.conversation_id = c.id and (p_before_id is null or cm.id < p_before_id)
         and (v_cleared is null or cm.created_at > v_cleared)
       order by cm.id desc
       limit v_limit + 1)
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'sender_role', sender_role, 'from_me', sender_role = v_role,
                                                 'body', body, 'image_path', image_path, 'created_at', created_at)
                              order by id) filter (where rn <= v_limit), '[]'::jsonb),
           count(*) > v_limit
      into v_messages, v_more
      from page;
  end if;

  return jsonb_build_object('conversation', v_head, 'messages', v_messages, 'has_more', v_more);
end $function$;

CREATE OR REPLACE FUNCTION public.chat_send(p_conversation_id text DEFAULT NULL::text, p_product_id text DEFAULT NULL::text, p_body text DEFAULT NULL::text, p_image_path text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_email text := app.jwt_email();
  v_uid text := auth.uid()::text;
  v_body text := nullif(btrim(coalesce(p_body, '')), '');
  v_path text := nullif(btrim(coalesce(p_image_path, '')), '');
  v_listing record;
  v_name text;
  c public.chat_conversations%rowtype;
  v_role text;
  m public.chat_messages%rowtype;
  v_preview text;
begin
  if v_email is null or v_uid is null then
    raise exception 'Sign in to send messages.' using errcode = '42501', hint = 'sign_in';
  end if;
  if v_body is null and v_path is null then
    raise exception 'Type a message or add a photo.' using errcode = '22023', hint = 'empty';
  end if;
  if char_length(v_body) > 2000 then
    raise exception 'Messages can be up to 2,000 characters.' using errcode = '22023', hint = 'too_long';
  end if;
  if v_path is not null and (
       v_path !~ ('^' || v_uid || '/[A-Za-z0-9_-]{8,64}\.(jpg|jpeg|png|webp)$')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'chat-images' and o.name = v_path)) then
    raise exception 'That photo couldn''t be sent. Try adding it again.' using errcode = '22023', hint = 'bad_image';
  end if;

  if p_conversation_id is not null then
    select * into c from public.chat_conversations where id = p_conversation_id for update;
    if found and c.buyer_email = v_email then
      v_role := 'buyer';
    elsif found and app.chat_is_seller(c.tenant_id) then
      v_role := 'seller';
    else
      raise exception 'This chat isn''t available.' using errcode = 'P0002', hint = 'not_found';
    end if;
  elsif p_product_id is not null then
    select p.id, p.tenant_id, btrim(p.name) as name, nullif(btrim(coalesce(p.image_url, '')), '') as image_url
      into v_listing
      from public.products p
      join public.tenants t on t.id = p.tenant_id
     where p.id = p_product_id
       and t.is_public
       and t.slug is not null
       and app.can_sell(t.id)
       and coalesce(p.is_active, true);
    if not found then
      raise exception 'This listing isn''t available any more.' using errcode = 'P0002', hint = 'listing_unavailable';
    end if;
    if app.is_member(v_listing.tenant_id) then
      raise exception 'This is your own listing.' using errcode = '22023', hint = 'own_listing';
    end if;
    select * into c from public.chat_conversations
     where product_id = v_listing.id and buyer_email = v_email for update;
    if not found then
      if (select count(*) from public.chat_conversations
           where buyer_email = v_email and created_at > now() - interval '1 hour') >= 30 then
        raise exception 'You''ve started a lot of chats. Try again a little later.' using errcode = 'P0001', hint = 'rate_limited';
      end if;
      v_name := coalesce(
        (select nullif(btrim(u.full_name), '') from public.app_users u
          where lower(u.email) = v_email order by u.created_date limit 1),
        nullif(btrim(coalesce(auth.jwt() -> 'user_metadata' ->> 'full_name',
                              auth.jwt() -> 'user_metadata' ->> 'name', '')), ''));
      insert into public.chat_conversations (tenant_id, product_id, buyer_email, buyer_name, product_name, product_image_url)
      values (v_listing.tenant_id, v_listing.id, v_email, v_name, coalesce(v_listing.name, 'Listing'), v_listing.image_url)
      on conflict (product_id, buyer_email) where product_id is not null do nothing;
      select * into c from public.chat_conversations
       where product_id = v_listing.id and buyer_email = v_email for update;
    end if;
    v_role := 'buyer';
  else
    raise exception 'Choose a chat first.' using errcode = '22023', hint = 'no_chat';
  end if;

  -- Rate limits: a buyer's messages across their chats, and a shop's replies.
  if v_role = 'buyer' and (
       select count(*) from public.chat_messages cm
         join public.chat_conversations cc on cc.id = cm.conversation_id
        where cc.buyer_email = v_email
          and cc.last_message_at > now() - interval '1 minute'
          and cm.sender_role = 'buyer'
          and cm.created_at > now() - interval '1 minute') >= 20 then
    raise exception 'You''re sending messages very quickly. Wait a moment and try again.' using errcode = 'P0001', hint = 'rate_limited';
  end if;
  if v_role = 'seller' and (
       select count(*) from public.chat_messages cm
         join public.chat_conversations cc on cc.id = cm.conversation_id
        where cc.tenant_id = c.tenant_id
          and cc.last_message_at > now() - interval '1 minute'
          and cm.sender_role = 'seller'
          and cm.created_at > now() - interval '1 minute') >= 60 then
    raise exception 'You''re sending messages very quickly. Wait a moment and try again.' using errcode = 'P0001', hint = 'rate_limited';
  end if;

  insert into public.chat_messages (conversation_id, sender_role, body, image_path)
  values (c.id, v_role, v_body, v_path)
  returning * into m;

  v_preview := coalesce(left(regexp_replace(v_body, '\s+', ' ', 'g'), 140), 'Photo');
  update public.chat_conversations set
    last_message_at = m.created_at,
    last_message_preview = v_preview,
    last_sender = v_role,
    buyer_unread = case when v_role = 'seller' then buyer_unread + 1 else 0 end,
    seller_unread = case when v_role = 'buyer' then seller_unread + 1 else 0 end,
    buyer_read_at = case when v_role = 'buyer' then m.created_at else buyer_read_at end,
    seller_read_at = case when v_role = 'seller' then m.created_at else seller_read_at end
  where id = c.id;

  -- Tell the shop when a buyer writes and nothing was waiting yet (one alert per
  -- unread stretch, not one per message).
  if v_role = 'buyer' and c.seller_unread = 0 then
    insert into public.notifications (tenant_id, user_email, type, title, message, link, data, priority)
    select c.tenant_id, e, 'chat_message',
           'New message about ' || left(c.product_name, 60),
           coalesce(c.buyer_name, 'A buyer') || ': ' || v_preview,
           '/Chats?c=' || c.id,
           jsonb_build_object('conversation_id', c.id),
           'normal'
      from app.chat_team_emails(c.tenant_id) as e;
  end if;

  -- Tell the buyer when the shop replies and nothing was waiting yet (one alert per
  -- unread stretch, as for the shop). No shop on it (tenant_id null): only the buyer
  -- reads it, and the phone alert goes to the buyer's devices.
  if v_role = 'seller' and c.buyer_unread = 0 then
    insert into public.notifications (tenant_id, user_email, type, title, message, link, data, priority)
    values (null, c.buyer_email, 'chat_message',
            'New message about ' || left(c.product_name, 60),
            coalesce((select nullif(btrim(t.name), '') from public.tenants t where t.id = c.tenant_id), 'The seller')
              || ': ' || v_preview,
            '/explore/chats/' || c.id,
            jsonb_build_object('conversation_id', c.id),
            'normal');
  end if;

  return jsonb_build_object(
    'conversation_id', c.id,
    'message', jsonb_build_object('id', m.id, 'sender_role', m.sender_role, 'from_me', true,
                                  'body', m.body, 'image_path', m.image_path, 'created_at', m.created_at));
end $function$;
