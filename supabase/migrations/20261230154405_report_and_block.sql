-- Reporting an item, and blocking a seller (Alvin, 30 Dec 2026: "Implement a way to report an item or block the seller so
-- that particular user won't see that seller only. Other users if they did not block the seller it should still appear to
-- them"). Both need an account.
--
-- 1. Blocking. A person who blocks a seller no longer sees that seller's shop and items: Explore, its search, suggestions
--    and similar items, the map, their likes and their chats. Nobody else is affected, the seller isn't told, and the person
--    can undo it. What they bought stays in My purchases. The functions that list shops and items ask app.my_blocks().
-- 2. Reporting. A report goes into the admins' list, Shops to check, beside what the AI flags: app.item_flags keeps the item
--    as it was, app.item_reports who said what about it. An admin says it's fine, takes the item off sale or pauses the shop.

-- ── 1. Blocking ─────────────────────────────────────────────────────────────────────────────────────────────────────

create table app.seller_blocks (
  user_id      uuid not null references auth.users (id) on delete cascade,
  tenant_id    text not null references public.tenants (id) on delete cascade,
  blocked_at   timestamptz not null default now(),
  unblocked_at timestamptz, -- null: blocked now
  primary key (user_id, tenant_id)
);
comment on table app.seller_blocks is 'Sellers a person doesn''t want to see. Read and written through functions alone.';
create index seller_blocks_of on app.seller_blocks (tenant_id) where unblocked_at is null;
alter table app.seller_blocks enable row level security;
revoke all on table app.seller_blocks from public, anon, authenticated, service_role;

-- The sellers whoever is asking has blocked. Written in queries as (select app.my_blocks())::text[], it is asked once a query.
create function app.my_blocks()
 returns text[]
 language sql
 stable security definer
 set search_path to ''
as $function$
  select coalesce(array_agg(b.tenant_id), '{}'::text[]) from app.seller_blocks b where b.user_id = auth.uid() and b.unblocked_at is null
$function$;
revoke all on function app.my_blocks() from public;

-- Whether a buyer (chats know them by email) has blocked a shop.
create function app.buyer_blocks(p_buyer_email text, p_tenant_id text)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select exists (select 1 from app.seller_blocks b join auth.users u on u.id = b.user_id
                  where b.tenant_id = p_tenant_id and b.unblocked_at is null and lower(u.email) = lower(p_buyer_email))
$function$;
revoke all on function app.buyer_blocks(text, text) from public;

create function public.block_seller(p_tenant_id text)
 returns boolean
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Sign in to block a seller.' using errcode = '42501', hint = 'sign_in'; end if;
  if not exists (select 1 from public.tenants t where t.id = p_tenant_id) then
    raise exception 'This shop isn''t on Sellio any more.' using errcode = 'P0002', hint = 'not_found';
  end if;
  if app.is_member(p_tenant_id) then raise exception 'This is your own shop.' using errcode = '22023', hint = 'own_shop'; end if;
  if (select count(*) from app.seller_blocks b where b.user_id = v_user) >= 1000 then
    raise exception 'You''ve blocked a lot of sellers. Unblock some first.' using errcode = '54000', hint = 'rate_limited';
  end if;
  insert into app.seller_blocks as b (user_id, tenant_id) values (v_user, p_tenant_id)
  on conflict (user_id, tenant_id) do update set unblocked_at = null, blocked_at = now() where b.unblocked_at is not null;
  return true;
end $function$;
revoke all on function public.block_seller(text) from public, anon;
grant execute on function public.block_seller(text) to authenticated;

create function public.unblock_seller(p_tenant_id text)
 returns boolean
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if auth.uid() is null then raise exception 'Sign in to block a seller.' using errcode = '42501', hint = 'sign_in'; end if;
  update app.seller_blocks b set unblocked_at = now() where b.user_id = auth.uid() and b.tenant_id = p_tenant_id and b.unblocked_at is null;
  return true;
end $function$;
revoke all on function public.unblock_seller(text) from public, anon;
grant execute on function public.unblock_seller(text) to authenticated;

create function public.my_blocked_sellers()
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('tenant_id', t.id, 'name', btrim(t.name), 'slug', t.slug, 'logo_url', t.logo_url,
                                               'type', coalesce(t.seller_type, 'merchant'), 'blocked_at', b.blocked_at) order by b.blocked_at desc), '[]'::jsonb)
    from app.seller_blocks b join public.tenants t on t.id = b.tenant_id where b.user_id = auth.uid() and b.unblocked_at is null
$function$;
revoke all on function public.my_blocked_sellers() from public, anon;
grant execute on function public.my_blocked_sellers() to authenticated;

-- One condition more in each function that shows a person shops, items or chats. Each is changed as it is today, in the one
-- place named here; a function that no longer has that place stops the whole change.
do $change$
declare
  r record;
  v_def text;
  v_hidden constant text := '<> all ((select app.my_blocks())::text[])';
begin
  for r in
    select * from (values
      ('app.explore_listed',        E'\n     and app.can_sell(t.id)\n',   E'\n     and app.can_sell(t.id) and t.id ' || v_hidden || E'\n'),
      ('public.explore_feed',       E'\n       and app.can_sell(t.id)\n', E'\n       and app.can_sell(t.id) and t.id ' || v_hidden || E'\n'),
      ('public.explore_merchants',  E'\n     and app.can_sell(t.id)\n',   E'\n     and app.can_sell(t.id) and t.id ' || v_hidden || E'\n'),
      ('public.explore_near',       E'\n       and app.can_sell(t.id)\n', E'\n       and app.can_sell(t.id) and t.id ' || v_hidden || E'\n'),
      ('public.explore_places',     E'\n       and app.can_sell(t.id)\n', E'\n       and app.can_sell(t.id) and t.id ' || v_hidden || E'\n'),
      ('public.explore_search',     E'\n       and app.can_sell(t.id)\n', E'\n       and app.can_sell(t.id) and t.id ' || v_hidden || E'\n'),
      ('public.explore_shops',      E'\n       and app.can_sell(t.id)\n', E'\n       and app.can_sell(t.id) and t.id ' || v_hidden || E'\n'),
      ('public.explore_similar',    E'\n       and app.can_sell(t.id)\n', E'\n       and app.can_sell(t.id) and t.id ' || v_hidden || E'\n'),
      ('public.my_liked_listings',  E'\n   where l.user_id = auth.uid()\n', E'\n   where l.user_id = auth.uid() and t.id ' || v_hidden || E'\n'),
      ('public.explore_item',       '''is_own'', app.is_member(r.shop_id),', '''is_own'', app.is_member(r.shop_id), ''blocked'', r.shop_id = any ((select app.my_blocks())::text[]),'),
      ('public.chat_list',          'when ''buying'' then c.buyer_email = v_email', 'when ''buying'' then c.buyer_email = v_email and c.tenant_id ' || v_hidden),
      ('public.chat_unread',        'where me.email is not null and c.buyer_email = me.email', 'where me.email is not null and c.buyer_email = me.email and c.tenant_id ' || v_hidden),
      ('public.chat_thread',        '''archived'', v_archived,', '''archived'', v_archived, ''blocked'', v_role = ''buyer'' and c.tenant_id = any ((select app.my_blocks())::text[]),'),
      -- (a blocked seller doesn't see when the person is online)
      ('app.chat_presence',         'select p_buyer_email where p_viewer_role <> ''buyer''', 'select p_buyer_email where p_viewer_role <> ''buyer'' and not app.buyer_blocks(p_buyer_email, p_tenant_id)'),
      -- (what they write waits, unannounced, in case they are unblocked)
      ('public.chat_send',          'if v_role = ''seller'' and c.buyer_unread = 0 then', 'if v_role = ''seller'' and c.buyer_unread = 0 and not app.buyer_blocks(c.buyer_email, c.tenant_id) then'),
      ('public.chat_send',          '  -- Rate limits: a buyer''s messages across their chats, and a shop''s replies.',
         E'  if v_role = ''buyer'' and c.tenant_id = any ((select app.my_blocks())::text[]) then\n    raise exception ''You''''ve blocked this seller. Unblock them to send a message.'' using errcode = ''42501'', hint = ''blocked_seller'';\n  end if;\n\n  -- Rate limits: a buyer''s messages across their chats, and a shop''s replies.')
    ) as x(f, was, becomes)
  loop
    v_def := pg_catalog.pg_get_functiondef(r.f::regproc);
    if (length(v_def) - length(replace(v_def, r.was, ''))) / length(r.was) <> 1 then
      raise exception 'Not as expected, so nothing was changed: %', r.f;
    end if;
    execute replace(v_def, r.was, r.becomes);
  end loop;
end $change$;

-- ── 2. Reporting ────────────────────────────────────────────────────────────────────────────────────────────────────

alter table app.item_flags drop constraint item_flags_level_check;
alter table app.item_flags add constraint item_flags_level_check check (level in ('banned', 'licence', 'reported')); -- (reported: by a shopper, not by the AI)

create table app.item_reports (
  id          uuid primary key default gen_random_uuid(),
  flag_id     uuid not null references app.item_flags (id) on delete cascade,
  user_id     uuid references auth.users (id) on delete set null,
  reason      text not null check (reason in ('banned', 'fake', 'scam', 'misleading', 'offensive', 'other')),
  details     text check (char_length(details) between 1 and 500),
  reported_at timestamptz not null default now(),
  unique (flag_id, user_id)
);
comment on table app.item_reports is 'What shoppers reported about an item (app.item_flags has the item as it was). Read and written through functions alone.';
create index item_reports_by on app.item_reports (user_id, reported_at desc);
alter table app.item_reports enable row level security;
revoke all on table app.item_reports from public, anon, authenticated, service_role;

-- What was wrong with it, in an alert.
create function app.item_report_words(p_reason text)
 returns text
 language sql
 immutable
 set search_path to ''
as $function$
  select case p_reason when 'banned' then 'it can''t be sold' when 'fake' then 'it''s a fake' when 'scam' then 'it''s a scam' when 'misleading' then 'it''s misleading'
                       when 'offensive' then 'it''s offensive' else 'something is wrong with it' end
$function$;
revoke all on function app.item_report_words(text) from public;

create function public.report_item(p_product_id text, p_reason text, p_details text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_user uuid := auth.uid();
  v_details text := nullif(btrim(left(regexp_replace(coalesce(p_details, ''), '[[:space:][:cntrl:]]+', ' ', 'g'), 500)), '');
  p public.products%rowtype;
  f app.item_flags%rowtype;
  v_shop text;
  v_before integer;
begin
  if v_user is null then raise exception 'Sign in to report an item.' using errcode = '42501', hint = 'sign_in'; end if;
  if p_reason is null or p_reason not in ('banned', 'fake', 'scam', 'misleading', 'offensive', 'other') then
    raise exception 'Choose what''s wrong with it.' using errcode = '22023', hint = 'no_reason';
  end if;
  if p_reason = 'other' and v_details is null then raise exception 'Tell us what''s wrong with it.' using errcode = '22023', hint = 'no_details'; end if;
  select * into p from public.products x where x.id = p_product_id and coalesce(x.is_active, true);
  if not found then raise exception 'This listing isn''t available any more.' using errcode = 'P0002', hint = 'not_found'; end if;
  if app.is_member(p.tenant_id) then raise exception 'This is your own listing.' using errcode = '22023', hint = 'own_listing'; end if;
  if (select count(*) from app.item_reports r where r.user_id = v_user and r.reported_at > now() - interval '24 hours') >= 20 then
    raise exception 'You''ve sent a lot of reports today. Try again tomorrow.' using errcode = '54000', hint = 'rate_limited';
  end if;
  -- An admin has looked at this item, as it is now, after this same person reported it: it isn't put on the list again.
  if exists (select 1 from app.item_reports r join app.item_flags g on g.id = r.flag_id
              where r.user_id = v_user and g.product_id = p.id and g.decided = 'fine' and g.seen = app.item_seen(p)) then
    return jsonb_build_object('ok', true);
  end if;

  insert into app.item_flags (tenant_id, product_id, level, kind, reason, seen, item)
  values (p.tenant_id, p.id, 'reported', 'other', 'Reported by a shopper.', app.item_seen(p), jsonb_build_object(
            'name', btrim(p.name), 'description', left(p.description, 4000), 'price', p.price, 'listed_at', p.created_date,
            'photos', (select coalesce(jsonb_agg(u.url order by u.first_at), '[]'::jsonb) from (
                         select x.url, min(x.ord) as first_at from (
                           select nullif(btrim(coalesce(p.image_url, '')), '') as url, 0::bigint as ord
                           union all
                           select nullif(btrim(case jsonb_typeof(e.value) when 'string' then e.value #>> '{}' when 'object' then e.value ->> 'url' end), ''), e.ord
                             from jsonb_array_elements(case when jsonb_typeof(p.images) = 'array' then p.images else '[]'::jsonb end) with ordinality as e(value, ord)
                         ) x where x.url is not null group by x.url order by 2 limit 12) u)))
  on conflict (product_id) where decided is null do nothing;
  select * into f from app.item_flags g where g.product_id = p.id and g.decided is null for update;
  select count(*) into v_before from app.item_reports r where r.flag_id = f.id;
  insert into app.item_reports as r (flag_id, user_id, reason, details) values (f.id, v_user, p_reason, v_details)
  on conflict (flag_id, user_id) do update set reason = excluded.reason, details = coalesce(excluded.details, r.details), reported_at = now();

  -- Sellio's admins hear of the first person's report, then the third's and the tenth's.
  if (select count(*) from app.item_reports r where r.flag_id = f.id) > v_before and v_before + 1 in (1, 3, 10) then
    begin
      select btrim(t.name) into v_shop from public.tenants t where t.id = p.tenant_id;
      insert into public.notifications (user_email, type, title, message, data, link, priority)
      select a.email, 'item_reported', case when v_before = 0 then 'An item was reported: ' || app.item_report_words(p_reason) else (v_before + 1) || ' people reported this item' end,
             left('“' || btrim(p.name) || '” at ' || v_shop || '. Still on sale.', 2000), jsonb_build_object('shop_id', p.tenant_id), '/admin/shops', 'high'
        from app.sellio_admin_emails() a(email);
    exception when others then raise warning 'The admins were not told of a report: %', sqlerrm;
    end;
  end if;
  return jsonb_build_object('ok', true);
end $function$;
revoke all on function public.report_item(text, text, text) from public, anon;
grant execute on function public.report_item(text, text, text) to authenticated;

-- Taken off sale by an admin: it isn't to go back on as it is.
create or replace function app.item_held()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_decided text;
begin
  if coalesce(new.is_active, true) and not coalesce(old.is_active, true) then
    select coalesce(f.decided, 'waiting') into v_decided from app.item_flags f
     where f.product_id = new.id and f.seen = app.item_seen(new) and ((f.decided is null and f.hid) or f.decided = 'kept_off')
     order by f.decided is null desc, f.flagged_at desc limit 1;
    if v_decided = 'waiting' then
      raise exception 'Sellio is checking this item, so it can''t go on sale yet.' using errcode = '42501', hint = 'item_held';
    elsif v_decided = 'kept_off' then
      raise exception 'Sellio took this item off sale. Write to hello@sellio.sg if that''s a mistake.' using errcode = '42501', hint = 'item_held';
    end if;
  end if;
  return new;
end $function$;

-- One item off sale, whatever its shop does otherwise.
create function public.admin_hide_items(p_flag_ids uuid[])
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_admin text := app.need_sellio_admin();
  v_off jsonb;
  v_n integer;
begin
  -- (as it is now, in case the seller has changed it since)
  update app.item_flags f set seen = app.item_seen(p) from public.products p where f.id = any(p_flag_ids) and f.decided is null and p.id = f.product_id and f.seen <> app.item_seen(p);
  select jsonb_object_agg(x.tenant_id, x.names) into v_off
    from (select f.tenant_id, string_agg(coalesce(f.item ->> 'name', 'An item'), ', ' order by f.flagged_at) as names
            from app.item_flags f where f.id = any(p_flag_ids) and f.decided is null and exists (select 1 from public.products p where p.id = f.product_id) group by f.tenant_id) x;
  v_n := app.item_flags_decide(p_flag_ids, 'kept_off', v_admin);
  begin
    insert into public.notifications (user_email, type, title, message, data, link, priority)
    select o.e, 'item_off', 'Sellio took an item off sale', left('“' || b.names || '” can''t be sold on Sellio as it''s listed now. The rest of your shop is open. Questions? hello@sellio.sg', 2000),
           jsonb_build_object('shop_id', b.tenant_id), '/explore/listings', 'normal'
      from jsonb_each_text(coalesce(v_off, '{}'::jsonb)) b(tenant_id, names) cross join lateral app.referral_owner_emails(b.tenant_id) o(e);
  exception when others then raise warning 'The shop was not told that its item is off sale: %', sqlerrm;
  end;
  return v_n;
end $function$;
revoke all on function public.admin_hide_items(uuid[]) from public, anon;
grant execute on function public.admin_hide_items(uuid[]) to authenticated;

-- What Sellio's admins have taken off sale and is still off, as they left it; and back on sale, when it was a mistake.
create function app.admin_off_rows()
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select coalesce(jsonb_agg(x.r order by x.decided_at desc), '[]'::jsonb)
    from (select f.decided_at, jsonb_build_object('id', f.id, 'tenant_id', f.tenant_id, 'shop', btrim(t.name), 'currency', coalesce(t.currency, 'SGD'), 'off_at', f.decided_at,
                   'name', coalesce(f.item ->> 'name', 'An item'), 'price', f.item -> 'price',
                   'photo', case when f.photo is not null then 'data:' || f.photo_type || ';base64,' || replace(encode(f.photo, 'base64'), E'\n', '') else f.item -> 'photos' ->> 0 end) as r
            from app.item_flags f join public.products p on p.id = f.product_id join public.tenants t on t.id = f.tenant_id
           where f.decided = 'kept_off' and f.seen = app.item_seen(p) and not coalesce(p.is_active, true)
             and not exists (select 1 from app.item_flags g where g.product_id = f.product_id and g.id <> f.id and (g.decided is null or g.decided_at > f.decided_at))
           order by f.decided_at desc limit 30) x
$function$;
revoke all on function app.admin_off_rows() from public;

create function public.admin_item_back(p_flag_id uuid)
 returns boolean
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_admin text := app.need_sellio_admin();
  f app.item_flags%rowtype;
begin
  select * into f from app.item_flags x where x.id = p_flag_id and x.decided = 'kept_off' for update;
  if not found then return false; end if;
  -- (every time it was kept off as it is now, or it would be held again; and the AI doesn't stop at it again)
  update app.item_flags x set decided = 'fine', decided_at = now(), decided_by = v_admin, photo = null, photo_type = null, item = x.item - 'photos'
   where x.product_id = f.product_id and x.seen = f.seen and x.decided = 'kept_off';
  update app.item_checks c set state = 'clear', checked_at = now() where c.product_id = f.product_id and c.seen = f.seen and c.state = 'flagged';
  update public.products p set is_active = true where p.id = f.product_id and not coalesce(p.is_active, true);
  if not found then return false; end if;
  begin
    insert into public.notifications (user_email, type, title, message, data, link, priority)
    select o.e, 'item_back', 'Your item is back on sale', left('We''ve looked at “' || coalesce(f.item ->> 'name', 'your item') || '” again, and it''s fine.', 2000), jsonb_build_object('shop_id', f.tenant_id), '/explore/listings', 'normal'
      from app.referral_owner_emails(f.tenant_id) o(e);
  exception when others then raise warning 'The shop was not told that its item is back: %', sqlerrm;
  end;
  return true;
end $function$;
revoke all on function public.admin_item_back(uuid) from public, anon;
grant execute on function public.admin_item_back(uuid) to authenticated;

-- The admins' list: with what shoppers said, and what can't be sold first, then what was reported, then licences.
create function app.item_flag_rank(p_level text)
 returns integer
 language sql
 immutable
 set search_path to ''
as $function$ select case p_level when 'banned' then 1 when 'reported' then 2 else 3 end $function$;
revoke all on function app.item_flag_rank(text) from public;

do $change$
declare v_def text; v_was text; v_becomes text; r record;
begin
  for r in
    select * from (values
      ('app.admin_flag_rows', 'order by f.level, f.flagged_at desc)', 'order by app.item_flag_rank(f.level), f.flagged_at desc)'),
      ('app.admin_flag_rows', '''hidden'', not exists', '''reports'', (select coalesce(jsonb_agg(jsonb_build_object(''reason'', r.reason, ''details'', r.details, ''at'', r.reported_at, ''by'', coalesce(nullif(btrim(a.full_name), ''''), u.email), ''email'', u.email) order by r.reported_at desc), ''[]''::jsonb)
                         from (select * from app.item_reports x where x.flag_id = f.id order by x.reported_at desc limit 20) r left join auth.users u on u.id = r.user_id left join public.app_users a on lower(a.email) = lower(u.email)),
           ''hidden'', not exists'),
      ('public.admin_shops_to_check', 'min(f.level) as worst', 'min(app.item_flag_rank(f.level)) as worst'),
      ('public.admin_shops_to_check', '''unchecked'', (select count(*)', '''off_sale'', app.admin_off_rows(), ''unchecked'', (select count(*)')
    ) as x(f, was, becomes)
  loop
    v_def := pg_catalog.pg_get_functiondef(r.f::regproc);
    if (length(v_def) - length(replace(v_def, r.was, ''))) / length(r.was) <> 1 then raise exception 'Not as expected, so nothing was changed: %', r.f; end if;
    execute replace(v_def, r.was, r.becomes);
  end loop;
end $change$;
