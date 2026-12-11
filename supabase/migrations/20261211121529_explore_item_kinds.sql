-- Explore's Food & drinks and Goods by what each item is (Alvin, 11 Dec 2026, "option 1").
-- Until now both went by the shop's industry, which home sellers are never asked ("a home seller
-- can sell anything"), so both showed nothing while 12 of the 16 items on Explore were food.
--  - products.explore_kind: 'food' or 'goods', picked by a home seller for each item;
--  - an item's kind (app.listing_kind): its own, else its shop's industry, as before
--    (a business: f&b → food, any other industry → goods);
--  - explore_feed, explore_search and app.explore_listed (suggestions, completions) filter by it;
--  - public.explore_kinds(p_country): which of Explore's categories have anything listed, so the
--    app hides the ones that would show nothing.
-- Nothing else changes: the same items are listed, in the same order, for every other category.

alter table public.products add column if not exists explore_kind text;
alter table public.products drop constraint if exists products_explore_kind_check;
alter table public.products add constraint products_explore_kind_check
  check (explore_kind is null or explore_kind in ('food', 'goods'));

create or replace function app.listing_kind(p_item_kind text, p_industry text)
returns text
language sql
immutable
set search_path to ''
as $$
  select coalesce(p_item_kind,
    case when coalesce(p_industry, '') = 'f&b' then 'food'
         when nullif(btrim(coalesce(p_industry, '')), '') is not null then 'goods'
    end)
$$;

create or replace function public.explore_feed(p_search text default null::text, p_kind text default null::text, p_limit integer default 24, p_offset integer default 0)
 returns table(product_id text, product_name text, price numeric, compare_at_price numeric, image_url text, listed_at timestamp with time zone, shop_id text, shop_name text, shop_slug text, shop_logo_url text, shop_type text, currency text)
 language sql
 stable security definer
 set search_path to ''
as $function$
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

create or replace function public.explore_search(p_search text default null::text, p_kind text default null::text, p_sort text default 'best'::text, p_deal text[] default null::text[], p_country text default null::text, p_currency text default 'SGD'::text, p_min numeric default null::numeric, p_max numeric default null::numeric, p_limit integer default 24, p_offset integer default 0)
 returns table(product_id text, product_name text, price numeric, compare_at_price numeric, image_url text, listed_at timestamp with time zone, shop_id text, shop_name text, shop_slug text, shop_logo_url text, shop_type text, currency text, total_count bigint)
 language sql
 stable security definer
 set search_path to ''
as $function$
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

create or replace function app.explore_listed(p_kind text)
 returns table(id text, tenant_id text, name text, shop_name text, created_date timestamp with time zone)
 language sql
 stable security definer
 set search_path to ''
as $function$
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

-- Which of Explore's categories have anything to show (in a country, when one is picked).
create or replace function public.explore_kinds(p_country text default null::text)
 returns text[]
 language sql
 stable security definer
 set search_path to ''
as $function$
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

revoke all on function public.explore_kinds(text) from public;
grant execute on function public.explore_kinds(text) to anon, authenticated;
