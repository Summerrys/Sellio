-- Buyers switching language see rich descriptions and food details translated too (Alvin, 29 Nov
-- 2026): their pieces count as menu text for translateContent, like an open store's product
-- names and descriptions: each heading, paragraph, list item and photo label of a description
-- (app.description_doc_texts, as src/lib/richDescription.js descriptionTexts asks for them), and
-- a food item's portion, how long it keeps and its ingredients (foodTexts).
create or replace function public.storefront_texts_allowed(p_texts text[])
returns text[]
language sql
stable security definer
set search_path to ''
as $function$
  with wanted as (
    select distinct t as txt from unnest(p_texts) as t where t is not null and t <> ''
  ), content as (
    select p.name as txt, p.tenant_id from public.products p
     where coalesce(p.is_active, true) and p.name is not null
    union all
    select p.description, p.tenant_id from public.products p
     where coalesce(p.is_active, true) and p.description is not null
    union all
    select c.name, c.tenant_id from public.categories c
     where coalesce(c.is_active, true) and c.name is not null
    union all
    select s.featured_section_title, s.tenant_id from public.storefront_configs s
     where s.featured_section_title is not null
    union all
    select x.txt, p.tenant_id from public.products p
     cross join lateral app.description_doc_texts(p.description_doc) as x(txt)
     where coalesce(p.is_active, true) and p.description_doc is not null
    union all
    select btrim(f.txt, E' \n\t\r'), p.tenant_id from public.products p
     cross join lateral (values (p.food_info ->> 'portion'), (p.food_info ->> 'keeps'), (p.food_info ->> 'ingredients')) as f(txt)
     where coalesce(p.is_active, true) and p.food_info is not null and nullif(btrim(f.txt, E' \n\t\r'), '') is not null
  )
  select coalesce(array_agg(distinct w.txt), '{}'::text[])
  from wanted w
  where exists (select 1 from content c where c.txt = w.txt and app.can_sell(c.tenant_id))
$function$;
