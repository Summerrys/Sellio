-- Each listing says how buyers get it (Alvin, 1 Jan 2027: a S$2,000 electric bike he sells from home
-- could only follow Settings > Selling, so it offered delivery, free from S$80; "Yes build it").
-- A home seller's Settings > Selling is where every listing starts; a listing can have its own:
--  - products.deal_methods: the ways this one is offered ('collection', 'delivery'); null, as the
--    shop. It only narrows what the shop offers: a way the shop has turned off is off for all.
--  - products.delivery_charge: this one's own delivery charge, for each one bought and never free;
--    null, the shop's usual charge.
-- What follows them: the item page (explore_item's 'selling'), search's Meet-up / Delivery filter
-- (explore_search) and a home seller's order (place_shop_order):
--  - one order goes one way: every item in it has to offer the way the buyer chose;
--  - the delivery charge is the shop's usual charge once for the items on it (free from the shop's
--    free-delivery amount, counting only those items), plus each other item's own, times how many.
-- Every listing starts as null, so nothing changes until its seller changes it. Businesses don't
-- deliver and never had these settings: theirs are ignored.

alter table public.products
  add column deal_methods text[]
    constraint products_deal_methods_check check (deal_methods is null
      or (cardinality(deal_methods) between 1 and 2 and deal_methods <@ array['collection', 'delivery']::text[])),
  add column delivery_charge numeric
    constraint products_delivery_charge_check check (delivery_charge is null
      or (delivery_charge > 0 and delivery_charge <= 5000000));

-- The store page reads them for its checkout, signed in or not.
grant select (deal_methods, delivery_charge) on public.products to anon;

CREATE OR REPLACE FUNCTION public.explore_item(p_product_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_email text := app.jwt_email();
  r record;
  v_selling jsonb;
begin
  select p.id, btrim(p.name) as name, p.description, p.description_doc, p.food_info,
         p.price, p.compare_at_price, p.deal_methods, p.delivery_charge,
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

  -- How buyers get this item: as its shop, unless it has its own (products.deal_methods,
  -- products.delivery_charge). Null for a business.
  v_selling := public.get_shop_selling(r.shop_id);
  if v_selling is not null and r.deal_methods is not null then
    v_selling := jsonb_set(v_selling, '{collection,enabled}',
      to_jsonb((v_selling #>> '{collection,enabled}')::boolean and 'collection' = any (r.deal_methods)));
    v_selling := jsonb_set(v_selling, '{delivery,enabled}',
      to_jsonb((v_selling #>> '{delivery,enabled}')::boolean and 'delivery' = any (r.deal_methods)));
  end if;
  if v_selling is not null and r.delivery_charge is not null then
    v_selling := jsonb_set(v_selling, '{delivery}',
      (v_selling -> 'delivery') || jsonb_build_object('fee_mode', 'extra', 'fee', r.delivery_charge, 'free_above', null));
  end if;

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
    'selling', v_selling,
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
      'is_own', app.is_member(r.shop_id), 'blocked', r.shop_id = any ((select app.my_blocks())::text[]),
      'conversation_id', (select c.id from public.chat_conversations c
                           where c.product_id = r.id and c.buyer_email = v_email),
      'liked', exists (select 1 from public.listing_likes l
                        where l.product_id = r.id and l.user_id = auth.uid())) end);
end $function$;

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
       and app.can_sell(t.id) and t.id <> all ((select app.my_blocks())::text[])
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
                and (t.seller_type = 'merchant'
                     or (t.seller_type = 'individual' and coalesce(s.collection_enabled, true)
                         and (p.deal_methods is null or 'collection' = any (p.deal_methods)))))
            or ('delivery' = any(q.deal)
                and t.seller_type = 'individual' and coalesce(s.delivery_enabled, false)
                and (p.deal_methods is null or 'delivery' = any (p.deal_methods))))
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

CREATE OR REPLACE FUNCTION public.place_shop_order(p_tenant_id text, p_items jsonb, p_request_id uuid, p_method text, p_name text, p_phone text, p_address text DEFAULT NULL::text, p_date date DEFAULT NULL::date, p_notes text DEFAULT NULL::text, p_customer_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r        app.shop_selling;
  v_name   text := nullif(btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', ' ', 'g')), '');
  v_phone  text := regexp_replace(coalesce(p_phone, ''), '[\s()-]', '', 'g');
  v_addr   text := nullif(btrim(regexp_replace(coalesce(p_address, ''), '[[:cntrl:]]', ' ', 'g')), '');
  v_today  date := app.shop_today(p_tenant_id);
  v_order  jsonb;
  v_id     text;
  v_prev   jsonb;
  v_sub    numeric;
  v_fee    numeric := 0;
  v_date   date := null;
  v_detail jsonb;
  v_row    public.orders%rowtype;
  v_item   record;
  v_mode   text;
  v_usual  numeric := null;  -- what the items on the shop's usual charge come to (null: none are)
  v_own    numeric := 0;     -- the other items' own charges
begin
  if not exists (select 1 from public.tenants t where t.id = p_tenant_id and t.seller_type = 'individual') then
    raise exception 'This checkout is for free shops.' using errcode = '22023', hint = 'not_a_shop';
  end if;
  -- The shop's own owner and staff can't order from it (they can't rate it either):
  -- its page doesn't offer them Buy; this also stops a direct call.
  if app.is_member(p_tenant_id) then
    raise exception 'You can''t order from your own shop.' using errcode = '22023', hint = 'own_shop';
  end if;
  r := app.shop_selling_for(p_tenant_id);

  if p_method = 'collection' then
    if not r.collection_enabled then
      raise exception 'This shop doesn''t offer self-collection. Please choose delivery.' using errcode = '22023', hint = 'method_unavailable';
    end if;
  elsif p_method = 'delivery' then
    if not r.delivery_enabled then
      raise exception 'This shop doesn''t deliver. Please choose self-collection.' using errcode = '22023', hint = 'method_unavailable';
    end if;
    if v_addr is null or char_length(v_addr) < 5 then
      raise exception 'Please enter the delivery address.' using errcode = '22023', hint = 'address_required';
    end if;
    if char_length(v_addr) > 300 then
      raise exception 'The delivery address can be at most 300 characters.' using errcode = '22023', hint = 'address_required';
    end if;
  else
    raise exception 'Please choose self-collection or delivery.' using errcode = '22023', hint = 'method_required';
  end if;

  if v_name is null then
    raise exception 'Please enter your name.' using errcode = '22023', hint = 'name_required';
  end if;
  if char_length(v_name) > 60 then
    raise exception 'Your name can be at most 60 characters.' using errcode = '22023', hint = 'name_required';
  end if;
  if v_phone ~ '^[89][0-9]{7}$' then v_phone := '+65' || v_phone;
  elsif v_phone ~ '^65[89][0-9]{7}$' then v_phone := '+' || v_phone;
  elsif v_phone ~ '^01[0-9]{8,9}$' then v_phone := '+6' || v_phone;
  elsif v_phone ~ '^601[0-9]{8,9}$' then v_phone := '+' || v_phone;
  elsif v_phone ~ '^08[1-9][0-9]{7,10}$' then v_phone := '+62' || substr(v_phone, 2);
  elsif v_phone ~ '^628[1-9][0-9]{7,10}$' then v_phone := '+' || v_phone;
  end if;
  if v_phone !~ '^\+65[89][0-9]{7}$' and v_phone !~ '^\+601[0-9]{8,9}$' and v_phone !~ '^\+628[1-9][0-9]{7,10}$' then
    raise exception 'Please enter a valid mobile number.' using errcode = '22023', hint = 'phone_invalid';
  end if;

  if r.preorder_enabled then
    if p_date is null then
      raise exception 'Please choose a date.' using errcode = '22023', hint = 'date_required';
    end if;
    if p_date < v_today + r.preorder_min_days or p_date > v_today + 60 then
      raise exception 'Please choose a date from % to %.', to_char(v_today + r.preorder_min_days, 'FMDD Mon'), to_char(v_today + 60, 'FMDD Mon')
        using errcode = '22023', hint = 'date_invalid';
    end if;
    v_date := p_date;
  end if;

  v_order := public.place_order_once(p_tenant_id, p_items, p_request_id, 'takeaway', null, p_notes, p_customer_id);
  v_id := v_order ->> 'id';

  select o.fulfilment into v_prev from public.orders o where o.id = v_id and o.tenant_id = p_tenant_id;
  if v_prev is null then
    v_sub := coalesce((v_order ->> 'subtotal')::numeric, 0);
    -- Each listing can have its own ways and its own delivery charge (products.deal_methods,
    -- products.delivery_charge). One order goes one way, so every item in it has to offer the way
    -- the buyer chose. Refused here, the order just written goes too; sending the same order again
    -- (the same key) finds it and never comes here.
    for v_item in
      select p.id, btrim(p.name) as name, p.deal_methods, p.delivery_charge,
             sum((l.line ->> 'quantity')::integer) as quantity,
             sum(round((l.line ->> 'price')::numeric * (l.line ->> 'quantity')::integer, 2)) as amount
        from jsonb_array_elements(v_order -> 'items') as l(line)
        join public.products p on p.id = l.line ->> 'product_id' and p.tenant_id = p_tenant_id
       group by p.id, p.name, p.deal_methods, p.delivery_charge
       order by p.name, p.id
    loop
      if v_item.deal_methods is not null and not (p_method = any (v_item.deal_methods)) then
        if p_method = 'delivery' and r.collection_enabled then
          raise exception '"%" can only be collected. Choose self-collection, or order it separately.', left(v_item.name, 80)
            using errcode = '22023', hint = 'item_method_unavailable',
                  detail = jsonb_build_object('product_id', v_item.id, 'name', v_item.name, 'offers', 'collection')::text;
        elsif p_method = 'collection' and r.delivery_enabled then
          raise exception '"%" is delivery only. Choose delivery, or order it separately.', left(v_item.name, 80)
            using errcode = '22023', hint = 'item_method_unavailable',
                  detail = jsonb_build_object('product_id', v_item.id, 'name', v_item.name, 'offers', 'delivery')::text;
        else
          raise exception '"%" can''t be ordered right now. Chat with the seller.', left(v_item.name, 80)
            using errcode = '22023', hint = 'item_method_unavailable',
                  detail = jsonb_build_object('product_id', v_item.id, 'name', v_item.name, 'offers', null)::text;
        end if;
      end if;
      if v_item.delivery_charge is null then
        v_usual := coalesce(v_usual, 0) + v_item.amount;
      else
        v_own := v_own + v_item.delivery_charge * v_item.quantity;
      end if;
    end loop;
    v_mode := r.delivery_fee_mode;
    if p_method = 'delivery' then
      if r.delivery_fee_mode = 'extra' and v_usual is not null
         and (r.delivery_free_above is null or v_usual < r.delivery_free_above) then
        v_fee := r.delivery_fee;
      end if;
      if v_own > 0 then
        v_fee := v_fee + v_own;
        v_mode := 'extra';
      end if;
    end if;
    v_detail := jsonb_strip_nulls(jsonb_build_object(
      'method', p_method,
      'date', to_char(v_date, 'YYYY-MM-DD'),
      'address', case when p_method = 'delivery' then v_addr end,
      'fee', v_fee,
      'fee_mode', case when p_method = 'delivery' then v_mode end,
      'area', case when p_method = 'collection' then r.collection_area end,
      'collection_address', case when p_method = 'collection' then r.collection_address end,
      'seller_notes', case when p_method = 'collection' then r.collection_notes else r.delivery_notes end
    ));
    update public.orders o
       set type = case when p_method = 'delivery' then 'delivery' else 'takeaway' end,
           customer_name = v_name,
           customer_phone = v_phone,
           fulfilment = v_detail,
           total_amount = round(coalesce(o.subtotal, v_sub) + coalesce(o.tax_amount, 0) - coalesce(o.discount_amount, 0) + v_fee, 2),
           updated_date = now()
     where o.id = v_id and o.tenant_id = p_tenant_id;
    if p_customer_id is not null then
      -- This device's customer record gets the buyer's name, and their number unless another
      -- customer in this shop already has it (the same person on another phone or browser: a
      -- number belongs to one customer in a shop). Filling this in never stops the order.
      begin
        update public.customers c
           set name = coalesce(c.name, v_name),
               phone = case
                 when c.phone is null and not exists (
                   select 1 from public.customers o
                    where o.tenant_id = p_tenant_id and o.phone = v_phone and o.id <> c.id)
                 then v_phone
                 else c.phone
               end,
               updated_date = now()
         where c.id::text = p_customer_id and c.tenant_id = p_tenant_id;
      exception
        when unique_violation then
          -- Another order with this number got there at the same moment: keep the name only.
          update public.customers c
             set name = coalesce(c.name, v_name), updated_date = now()
           where c.id::text = p_customer_id and c.tenant_id = p_tenant_id;
        when others then
          raise warning 'place_shop_order: customer % not updated: % %', p_customer_id, sqlstate, sqlerrm;
      end;
    end if;
  end if;

  select * into v_row from public.orders o where o.id = v_id;
  v_order := to_jsonb(v_row);
  -- The buyer gets the exact collection address only once the seller has accepted
  -- (the same rule as get_shop_orders; this also covers a retry with the same key).
  if v_row.status not in ('confirmed', 'preparing', 'ready', 'served', 'completed')
     and jsonb_typeof(v_order -> 'fulfilment') = 'object' then
    v_order := jsonb_set(v_order, '{fulfilment}', (v_order -> 'fulfilment') - 'collection_address');
  end if;
  return v_order;
end $function$;
