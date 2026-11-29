-- Rich item descriptions (Alvin, 29 Nov 2026): words and photos, as Taobao and Shopee do, for
-- every item (home sellers' listings and businesses' products, café and restaurant menus too).
--
--   products.description_doc  the description with its formatting and photos (version 1):
--     { "version": 1, "blocks": [
--         { "type": "heading" | "paragraph", "align"?: "left" | "center",
--           "text": [ { "text": "…", "bold"?: true, "italic"?: true, "underline"?: true } ] },
--         { "type": "bullets" | "numbers", "items": [ [runs], … ] },
--         { "type": "photo", "url": "<this shop's product-images folder>/…",
--           "width": 20–100 (% of the description's width), "ratio": width / height,
--           "labels"?: [ { "x": 0–100, "y": 0–100 (% across and down), "text": "…" } ] } ] }
--     At most 10 photos, 6 labels a photo. src/lib/richDescription.js writes and reads it.
--   products.description      stays the plain words (no photos): search, the menu cards, the
--     counter and older app versions use it. Saving a description_doc writes it here; an edit
--     to the plain words alone (an older app, an import) replaces the rich description.
--   products.food_info        food details for F&B items, shown to buyers as a panel:
--     { "allergens"?: [egg, milk, peanuts, tree_nuts, gluten, shellfish, fish, soy, sesame],
--       "spice"?: 0–3, "suits"?: [halal_certified, no_pork_no_lard, vegetarian, vegan],
--       "portion"?: "…", "keeps"?: "…", "ingredients"?: "…" }
--
-- Also: explore_item gives both to the listing page, and explore_similar lists the items like
-- one (the next items under it, swiping up).

alter table public.products
  add column if not exists description_doc jsonb,
  add column if not exists food_info jsonb;

comment on column public.products.description_doc is
  'Rich description: formatted words and up to 10 photos with labels (version 1, see migration 20261129100000). products.description keeps its plain words.';
comment on column public.products.food_info is
  'Food details for buyers: allergens, spice 0-3, suits (halal_certified, no_pork_no_lard, vegetarian, vegan), portion, keeps, ingredients.';

-- Store pages read products as anon, column by column.
grant select (description_doc, food_info) on public.products to anon;

-- Where a description's photos live: the shop's own folder in product-images.
create or replace function app.product_photo_prefix()
returns text
language sql
immutable
set search_path to ''
as $$
  select 'https://gzktuteedbtnaxfdylyu.supabase.co/storage/v1/object/public/product-images/'::text
$$;

-- The words of one piece of text (its runs, joined).
create or replace function app.description_runs_text(p_runs jsonb)
returns text
language sql
immutable
set search_path to ''
as $$
  select coalesce(string_agg(r.value ->> 'text', '' order by r.ord), '')
    from jsonb_array_elements(case when jsonb_typeof(p_runs) = 'array' then p_runs else '[]'::jsonb end)
         with ordinality as r(value, ord)
$$;

-- A rich description as plain words: a line a heading or paragraph, "• " or "1. " before a
-- list's items, photos left out; null when there are no words.
create or replace function app.description_doc_text(p_doc jsonb)
returns text
language sql
immutable
set search_path to ''
as $$
  select nullif(btrim(string_agg(l.line, E'\n' order by b.ord, l.line_ord), E' \n\t\r'), '')
    from jsonb_array_elements(case when jsonb_typeof(p_doc -> 'blocks') = 'array' then p_doc -> 'blocks' else '[]'::jsonb end)
         with ordinality as b(block, ord)
   cross join lateral (
     select app.description_runs_text(b.block -> 'text') as line, 0::bigint as line_ord
      where b.block ->> 'type' in ('heading', 'paragraph')
     union all
     select case when b.block ->> 'type' = 'bullets' then '• ' else i.ord::text || '. ' end
            || app.description_runs_text(i.item), i.ord
       from jsonb_array_elements(case when b.block ->> 'type' in ('bullets', 'numbers')
                                       and jsonb_typeof(b.block -> 'items') = 'array'
                                      then b.block -> 'items' else '[]'::jsonb end)
            with ordinality as i(item, ord)
   ) l
$$;

-- The pieces a buyer's language switch translates: each heading, paragraph and list item, and
-- each photo label, without the spaces and line breaks at their ends.
create or replace function app.description_doc_texts(p_doc jsonb)
returns setof text
language sql
immutable
set search_path to ''
as $$
  select x.txt
    from jsonb_array_elements(case when jsonb_typeof(p_doc -> 'blocks') = 'array' then p_doc -> 'blocks' else '[]'::jsonb end) as b(block)
   cross join lateral (
     select btrim(app.description_runs_text(b.block -> 'text'), E' \n\t\r') as txt
      where b.block ->> 'type' in ('heading', 'paragraph')
     union all
     select btrim(app.description_runs_text(i.item), E' \n\t\r')
       from jsonb_array_elements(case when b.block ->> 'type' in ('bullets', 'numbers')
                                       and jsonb_typeof(b.block -> 'items') = 'array'
                                      then b.block -> 'items' else '[]'::jsonb end) as i(item)
     union all
     select btrim(lb.value ->> 'text', E' \n\t\r')
       from jsonb_array_elements(case when b.block ->> 'type' = 'photo'
                                       and jsonb_typeof(b.block -> 'labels') = 'array'
                                      then b.block -> 'labels' else '[]'::jsonb end) as lb(value)
   ) x
   where x.txt <> ''
$$;

-- What's wrong with a piece of text's runs (null: nothing).
create or replace function app.description_runs_problem(p_runs jsonb)
returns text
language plpgsql
immutable
set search_path to ''
as $$
declare
  v_run jsonb;
  v_key text;
begin
  if jsonb_typeof(p_runs) is distinct from 'array' then return 'text'; end if;
  if jsonb_array_length(p_runs) > 500 then return 'too_many_runs'; end if;
  for v_run in select value from jsonb_array_elements(p_runs) loop
    if jsonb_typeof(v_run) <> 'object' or jsonb_typeof(v_run -> 'text') is distinct from 'string' then
      return 'run';
    end if;
    for v_key in select jsonb_object_keys(v_run) loop
      if v_key not in ('text', 'bold', 'italic', 'underline') then return 'unknown_key:' || v_key; end if;
      if v_key <> 'text' and jsonb_typeof(v_run -> v_key) <> 'boolean' then return 'mark'; end if;
    end loop;
  end loop;
  return null;
end
$$;

-- What's wrong with a rich description for this shop (null: nothing).
create or replace function app.description_doc_problem(p_doc jsonb, p_tenant_id text)
returns text
language plpgsql
immutable
set search_path to ''
as $$
declare
  v_block jsonb;
  v_item jsonb;
  v_label jsonb;
  v_key text;
  v_type text;
  v_problem text;
  v_url text;
  v_photos integer := 0;
  v_chars integer := 0;
begin
  if jsonb_typeof(p_doc) is distinct from 'object' then return 'not_an_object'; end if;
  for v_key in select jsonb_object_keys(p_doc) loop
    if v_key not in ('version', 'blocks') then return 'unknown_key:' || v_key; end if;
  end loop;
  if p_doc -> 'version' is distinct from '1'::jsonb then return 'version'; end if;
  if jsonb_typeof(p_doc -> 'blocks') is distinct from 'array' then return 'blocks'; end if;
  if jsonb_array_length(p_doc -> 'blocks') > 300 then return 'too_many_blocks'; end if;
  if length(p_doc::text) > 100000 then return 'too_big'; end if;

  for v_block in select value from jsonb_array_elements(p_doc -> 'blocks') loop
    if jsonb_typeof(v_block) <> 'object' then return 'block'; end if;
    v_type := v_block ->> 'type';

    if v_type in ('heading', 'paragraph') then
      for v_key in select jsonb_object_keys(v_block) loop
        if v_key not in ('type', 'align', 'text') then return 'unknown_key:' || v_key; end if;
      end loop;
      if v_block ? 'align' and (jsonb_typeof(v_block -> 'align') <> 'string'
                                or v_block ->> 'align' not in ('left', 'center')) then
        return 'align';
      end if;
      v_problem := app.description_runs_problem(v_block -> 'text');
      if v_problem is not null then return v_problem; end if;
      v_chars := v_chars + length(app.description_runs_text(v_block -> 'text'));

    elsif v_type in ('bullets', 'numbers') then
      for v_key in select jsonb_object_keys(v_block) loop
        if v_key not in ('type', 'items') then return 'unknown_key:' || v_key; end if;
      end loop;
      if jsonb_typeof(v_block -> 'items') is distinct from 'array'
         or jsonb_array_length(v_block -> 'items') not between 1 and 100 then
        return 'items';
      end if;
      for v_item in select value from jsonb_array_elements(v_block -> 'items') loop
        v_problem := app.description_runs_problem(v_item);
        if v_problem is not null then return v_problem; end if;
        v_chars := v_chars + length(app.description_runs_text(v_item));
      end loop;

    elsif v_type = 'photo' then
      for v_key in select jsonb_object_keys(v_block) loop
        if v_key not in ('type', 'url', 'width', 'ratio', 'labels') then return 'unknown_key:' || v_key; end if;
      end loop;
      v_photos := v_photos + 1;
      if v_photos > 10 then return 'too_many_photos'; end if;
      if jsonb_typeof(v_block -> 'url') is distinct from 'string' then return 'photo_url'; end if;
      v_url := v_block ->> 'url';
      -- A photo the shop uploaded: its own folder, a plain file name, nothing else.
      if p_tenant_id is null
         or length(v_url) > 600
         or left(v_url, length(app.product_photo_prefix() || p_tenant_id || '/'))
            <> app.product_photo_prefix() || p_tenant_id || '/'
         or substr(v_url, length(app.product_photo_prefix() || p_tenant_id || '/') + 1) !~ '^[A-Za-z0-9._~%/-]+$'
         or strpos(v_url, '..') > 0 then
        return 'photo_url';
      end if;
      if jsonb_typeof(v_block -> 'width') is distinct from 'number'
         or (v_block ->> 'width')::numeric not between 20 and 100 then
        return 'photo_width';
      end if;
      if jsonb_typeof(v_block -> 'ratio') is distinct from 'number'
         or (v_block ->> 'ratio')::numeric <= 0.05 or (v_block ->> 'ratio')::numeric >= 20 then
        return 'photo_ratio';
      end if;
      if v_block ? 'labels' then
        if jsonb_typeof(v_block -> 'labels') <> 'array' or jsonb_array_length(v_block -> 'labels') > 6 then
          return 'labels';
        end if;
        for v_label in select value from jsonb_array_elements(v_block -> 'labels') loop
          if jsonb_typeof(v_label) <> 'object' then return 'label'; end if;
          for v_key in select jsonb_object_keys(v_label) loop
            if v_key not in ('x', 'y', 'text') then return 'unknown_key:' || v_key; end if;
          end loop;
          if jsonb_typeof(v_label -> 'x') is distinct from 'number'
             or jsonb_typeof(v_label -> 'y') is distinct from 'number'
             or (v_label ->> 'x')::numeric not between 0 and 100
             or (v_label ->> 'y')::numeric not between 0 and 100 then
            return 'label_place';
          end if;
          if jsonb_typeof(v_label -> 'text') is distinct from 'string'
             or btrim(v_label ->> 'text') = '' or length(v_label ->> 'text') > 80 then
            return 'label_text';
          end if;
          v_chars := v_chars + length(v_label ->> 'text');
        end loop;
      end if;

    else
      return 'block_type';
    end if;
  end loop;

  if v_chars > 20000 then return 'too_long'; end if;
  return null;
end
$$;

-- What's wrong with food details (null: nothing).
create or replace function app.food_info_problem(p_info jsonb)
returns text
language plpgsql
immutable
set search_path to ''
as $$
declare
  v_key text;
  v_value jsonb;
begin
  if jsonb_typeof(p_info) is distinct from 'object' then return 'not_an_object'; end if;
  for v_key in select jsonb_object_keys(p_info) loop
    if v_key not in ('allergens', 'spice', 'suits', 'portion', 'keeps', 'ingredients') then
      return 'unknown_key:' || v_key;
    end if;
  end loop;
  if p_info ? 'allergens' then
    if jsonb_typeof(p_info -> 'allergens') <> 'array' then return 'allergens'; end if;
    for v_value in select value from jsonb_array_elements(p_info -> 'allergens') loop
      if jsonb_typeof(v_value) <> 'string'
         or v_value #>> '{}' not in ('egg', 'milk', 'peanuts', 'tree_nuts', 'gluten', 'shellfish', 'fish', 'soy', 'sesame') then
        return 'allergens';
      end if;
    end loop;
  end if;
  if p_info ? 'spice' and (jsonb_typeof(p_info -> 'spice') <> 'number' or (p_info ->> 'spice') not in ('0', '1', '2', '3')) then
    return 'spice';
  end if;
  if p_info ? 'suits' then
    if jsonb_typeof(p_info -> 'suits') <> 'array' then return 'suits'; end if;
    for v_value in select value from jsonb_array_elements(p_info -> 'suits') loop
      if jsonb_typeof(v_value) <> 'string'
         or v_value #>> '{}' not in ('halal_certified', 'no_pork_no_lard', 'vegetarian', 'vegan') then
        return 'suits';
      end if;
    end loop;
  end if;
  if p_info ? 'portion' and (jsonb_typeof(p_info -> 'portion') <> 'string' or length(p_info ->> 'portion') > 80) then
    return 'portion';
  end if;
  if p_info ? 'keeps' and (jsonb_typeof(p_info -> 'keeps') <> 'string' or length(p_info ->> 'keeps') > 80) then
    return 'keeps';
  end if;
  if p_info ? 'ingredients' and (jsonb_typeof(p_info -> 'ingredients') <> 'string' or length(p_info ->> 'ingredients') > 1000) then
    return 'ingredients';
  end if;
  return null;
end
$$;

-- Food details with nothing in them.
create or replace function app.food_info_is_empty(p_info jsonb)
returns boolean
language sql
immutable
set search_path to ''
as $$
  select coalesce(jsonb_array_length(case when jsonb_typeof(p_info -> 'allergens') = 'array' then p_info -> 'allergens' end), 0) = 0
     and coalesce(jsonb_array_length(case when jsonb_typeof(p_info -> 'suits') = 'array' then p_info -> 'suits' end), 0) = 0
     and not (p_info ? 'spice')
     and coalesce(btrim(p_info ->> 'portion'), '') = ''
     and coalesce(btrim(p_info ->> 'keeps'), '') = ''
     and coalesce(btrim(p_info ->> 'ingredients'), '') = ''
$$;

-- Checks both on save and keeps products.description in step with description_doc. A definer
-- function: the helpers above aren't for the app to call.
create or replace function app.products_rich_text()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_problem text;
  v_text text;
begin
  if new.food_info is not null and (tg_op = 'INSERT' or new.food_info is distinct from old.food_info) then
    v_problem := app.food_info_problem(new.food_info);
    if v_problem is not null then
      raise exception 'Food details: %', v_problem using errcode = '22023', hint = 'invalid_food_info';
    end if;
    if app.food_info_is_empty(new.food_info) then new.food_info := null; end if;
  end if;

  if tg_op = 'INSERT' or new.description_doc is distinct from old.description_doc then
    if new.description_doc is not null then
      v_problem := app.description_doc_problem(new.description_doc, new.tenant_id);
      if v_problem is not null then
        raise exception 'Description: %', v_problem using errcode = '22023', hint = 'invalid_description';
      end if;
      v_text := app.description_doc_text(new.description_doc);
      if v_text is null and not exists (
        select 1 from jsonb_array_elements(new.description_doc -> 'blocks') b where b.value ->> 'type' = 'photo'
      ) then
        new.description_doc := null; -- nothing in it
      end if;
      new.description := v_text;
    end if;
  elsif new.description_doc is not null
        and new.description is distinct from old.description
        and new.description is distinct from app.description_doc_text(new.description_doc) then
    -- New words without the rich description (an older app, an import): they replace it.
    new.description_doc := null;
  end if;
  return new;
end
$$;

drop trigger if exists products_rich_text on public.products;
create trigger products_rich_text
  before insert or update of description, description_doc, food_info on public.products
  for each row execute function app.products_rich_text();

revoke all on function app.product_photo_prefix() from public;
revoke all on function app.description_runs_text(jsonb) from public;
revoke all on function app.description_doc_text(jsonb) from public;
revoke all on function app.description_doc_texts(jsonb) from public;
revoke all on function app.description_runs_problem(jsonb) from public;
revoke all on function app.description_doc_problem(jsonb, text) from public;
revoke all on function app.food_info_problem(jsonb) from public;
revoke all on function app.food_info_is_empty(jsonb) from public;
revoke all on function app.products_rich_text() from public;

-- The listing page: as before, plus the rich description and food details.
create or replace function public.explore_item(p_product_id text)
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $function$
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

-- The items like one, for the listing page's next items (swipe up): Explore's items (an open,
-- listed shop's active items with a photo), most alike first: words their names share, the
-- same category name, food or not, the same kind of seller, a price within half to double,
-- the same country; another shop's item before the same shop's; at most two from a shop before
-- the rest. Then everything else, newest first, so the swiping doesn't stop early.
create or replace function public.explore_similar(p_product_id text, p_limit integer default 8, p_offset integer default 0)
returns table(product_id text, product_name text, price numeric, compare_at_price numeric, image_url text,
              listed_at timestamp with time zone, shop_id text, shop_name text, shop_slug text,
              shop_logo_url text, shop_type text, currency text)
language sql
stable security definer
set search_path to ''
as $function$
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

revoke all on function public.explore_similar(text, integer, integer) from public;
grant execute on function public.explore_similar(text, integer, integer) to anon, authenticated;
