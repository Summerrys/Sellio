-- Unused pictures (Alvin, 12 Dec 2026: "Remove any unused or unsaved images"). A picture in
-- product-images is unused when nothing in the database shows it: no menu, logo, banner, payment
-- QR, table QR, past order, chat, setup draft or anything else in a public or app table mentions
-- its file. account-purge's remove_unused_pictures removes those through the Storage API (rows in
-- storage.objects can't be deleted with SQL), by hand or once a day (sellio-unused-pictures).
-- Never touched: pictures less than a day old (one being added right now isn't saved yet), the
-- share pictures (<shop>/share/: QR posters and invite cards whose links may already be out
-- there; they're made again on each share), files at the top of the bucket, and other buckets.

-- Percent-decoding (UTF-8), so a saved link ("WhatsApp%20Image…") matches its file's name.
-- Anything that isn't valid comes back as it was.
create or replace function app.url_decode(p text)
returns text
language plpgsql
immutable
strict
set search_path = ''
as $$
begin
  if position('%' in p) = 0 then
    return p;
  end if;
  return (
    select convert_from(string_agg(
             case when m.part[1] ~ '^%[0-9A-Fa-f]{2}$' then decode(substr(m.part[1], 2), 'hex')
                  else convert_to(m.part[1], 'UTF8') end,
             ''::bytea order by m.ord), 'UTF8')
      from regexp_matches(p, '%[0-9A-Fa-f]{2}|[^%]+|%', 'g') with ordinality as m(part, ord));
exception when others then
  return p;
end
$$;
revoke all on function app.url_decode(text) from public, anon, authenticated;

-- The pictures nothing uses, older than p_min_age (at least an hour; a day by default):
-- {"total": pictures in product-images, "minAge": …, "files": [{name, bytes, uploadedAt}]}.
-- Every text and JSON column of every public and app table is read (the values with a "/" in
-- them, decoded), so a new place that keeps a picture link is covered without a change here.
create or replace function public.unused_pictures(p_min_age interval default interval '24 hours')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_min interval := greatest(coalesce(p_min_age, interval '24 hours'), interval '1 hour');
  v_refs text;
  v_result jsonb;
begin
  select string_agg(format(
           'select app.url_decode(q.x) as val from (select %I::text as x from %I.%I) q where q.x like %L',
           c.column_name, c.table_schema, c.table_name, '%/%'), ' union all ')
    into v_refs
    from information_schema.columns c
    join information_schema.tables tb
      on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
   where c.table_schema in ('public', 'app')
     and c.data_type in ('text', 'character varying', 'jsonb', 'json', 'ARRAY');
  if v_refs is null then
    raise exception 'unused_pictures: no columns to read';
  end if;

  execute format($sql$
    with refs as materialized (%s),
    pictures as (
      select o.name, coalesce((o.metadata ->> 'size')::bigint, 0) as bytes, o.created_at
        from storage.objects o
       where o.bucket_id = 'product-images'
    )
    select jsonb_build_object(
      'total', (select count(*) from pictures),
      'minAge', $1::text,
      'files', coalesce((
        select jsonb_agg(jsonb_build_object('name', p.name, 'bytes', p.bytes, 'uploadedAt', p.created_at) order by p.name)
          from pictures p
         where position('/' in p.name) > 0
           and p.created_at < now() - $1
           and p.name !~ '^[^/]+/share/'
           and not exists (select 1 from refs r where position(p.name in r.val) > 0)), '[]'::jsonb))
  $sql$, v_refs)
  into v_result
  using v_min;
  return v_result;
end
$$;
revoke all on function public.unused_pictures(interval) from public, anon, authenticated;
grant execute on function public.unused_pictures(interval) to service_role;

-- Calls account-purge from SQL (by hand, and the daily clean-up) with its header secret from
-- Vault. Returns the pg_net request id; the answer comes back in net._http_response.
create or replace function app.purge_call(p_body jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
begin
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'sellio_purge_hook';
  if v_secret is null then
    raise exception 'The account-purge secret is missing from Vault.';
  end if;
  return net.http_post(
    url := 'https://gzktuteedbtnaxfdylyu.supabase.co/functions/v1/account-purge',
    body := coalesce(p_body, '{}'::jsonb),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sellio-purge', v_secret),
    timeout_milliseconds := 120000);
end
$$;
revoke all on function app.purge_call(jsonb) from public, anon, authenticated, service_role;
