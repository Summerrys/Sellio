-- Checks for supabase/migrations/20261224035325_world_lots.sql, against the live database. Run it in one
-- transaction (begin; ...): it makes throwaway shops and ends in an error on purpose, so nothing stays.
-- Passed on 24 Dec 2026, before the migration was applied, with the migration in the same transaction.
do $test$
declare
  j jsonb; k jsonb; mili text; v text; passed int := 0; a text; e1 text; e2 text;
  t1 text; t2 text; t3 text; t4 text; t5 text; t6 text; t7 text; f1 text;
begin
  select id into mili from public.tenants where slug = 'milistudio';
  select lower(btrim(owner_email)) into e1 from public.tenants where slug = 'apptelier';
  select lower(btrim(owner_email)) into e2 from public.tenants where slug = 'kopi-s-yard';

  -- as an anonymous visitor
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  j := public.world_get_street(); k := public.world_get_district('fnb');
  if (select string_agg((x ->> 'lot') || ' ' || (x ->> 'slug'), ', ' order by o) from jsonb_array_elements(j -> 'shops') with ordinality as s(x, o)) <> '1 apptelier, 2 milistudio, 3 keeps, 4 xie-lao-ma, 5 atomy' then raise exception 'lots %', j -> 'shops'; end if; passed := passed + 1;
  if (select string_agg((x ->> 'lot') || ' ' || (x ->> 'slug'), ', ') from jsonb_array_elements(k -> 'shops') x) <> '1 kopi-s-yard' then raise exception 'fnb %', k -> 'shops'; end if; passed := passed + 1;
  if j -> 'reserved' <> '[]' or k -> 'reserved' <> '[]' then raise exception 'nothing is waiting now'; end if; passed := passed + 1;
  if (j -> 'layout' ->> 'rows') <> '6' or (j -> 'layout' ->> 'live') <> '5' or (j ->> 'shops_live') <> '5' or (j -> 'layout' ->> 'zmin')::numeric <> -41 then raise exception 'layout %', j -> 'layout'; end if; passed := passed + 1;
  if not (j -> 'shops' -> 0) ?& array['tenant_id','lot','slug','name','logo_url','kind','currency','tint','tagline','area','collection','delivery','mine','style','menu'] then raise exception 'fields'; end if;
  if not (k -> 'shops' -> 0) ?& array['tenant_id','lot','slug','name','logo_url','kind','currency','tint','accent','headline','tagline','banner_url','hours_today','open_now','menu'] then raise exception 'fnb fields'; end if; passed := passed + 1;

  -- the owner sees the same street, with theirs marked
  perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', (select u.id from auth.users u where lower(u.email) = e1), 'email', e1)::text, true);
  j := public.world_get_street();
  if (j -> 'shops' -> 0 ->> 'mine') <> 'true' or (j -> 'shops' -> 1 ->> 'mine') <> 'false' then raise exception 'mine'; end if; passed := passed + 1;

  -- new shops: the next free lots, older sign-ups first
  -- (main_tenant_id keeps the welcome email out of it; everything here is undone anyway)
  insert into public.tenants (name, slug, owner_email, seller_type, status, main_tenant_id, created_date) values
    ('Lot test 1', 'lot-test-1', 'lot1@example.com', 'individual', 'active', mili, now() + interval '2 seconds') returning id into t1;
  insert into public.tenants (name, slug, owner_email, seller_type, status, main_tenant_id, created_date) values
    ('Lot test 2', 'lot-test-2', 'lot2@example.com', 'individual', 'active', mili, now() + interval '1 second') returning id into t2;
  insert into app.shop_selling (tenant_id, settings_saved) values (t1, true), (t2, true);
  insert into public.products (tenant_id, name, price, is_active) values (t1, 'x', 1, true), (t2, 'x', 1, true);
  j := public.world_get_street();
  select string_agg((x ->> 'lot') || ' ' || (x ->> 'slug'), ', ') into a from jsonb_array_elements(j -> 'shops') x where x ->> 'slug' like 'lot-test%';
  if a <> '6 lot-test-2, 7 lot-test-1' then raise exception 'new %', a; end if; passed := passed + 1;
  if (j -> 'layout' ->> 'rows') <> '6' then raise exception 'rows'; end if;

  -- one closes for a while: its lot is kept (without its name) and nobody moves or takes it
  update public.tenants set status = 'suspended' where id = t2;
  insert into public.tenants (name, slug, owner_email, seller_type, status, main_tenant_id) values ('Lot test 3', 'lot-test-3', 'lot3@example.com', 'individual', 'active', mili) returning id into t3;
  insert into app.shop_selling (tenant_id, settings_saved) values (t3, true); insert into public.products (tenant_id, name, price, is_active) values (t3, 'x', 1, true);
  j := public.world_get_street();
  select string_agg((x ->> 'lot') || ' ' || (x ->> 'slug'), ', ') into a from jsonb_array_elements(j -> 'shops') x where x ->> 'slug' like 'lot-test%';
  if a <> '7 lot-test-1, 8 lot-test-3' or j -> 'reserved' <> '[{"lot":6,"name":null}]' then raise exception 'closed % %', a, j -> 'reserved'; end if; passed := passed + 1;

  -- deleted for good, the way Sellio deletes a shop: its lot is free for the next one
  perform public.shop_removal(t2, false);
  if exists (select 1 from public.tenants where id = t2) then raise exception 'not removed'; end if;
  insert into public.tenants (name, slug, owner_email, seller_type, status, main_tenant_id) values ('Lot test 4', 'lot-test-4', 'lot4@example.com', 'individual', 'active', mili) returning id into t4;
  insert into app.shop_selling (tenant_id, settings_saved) values (t4, true); insert into public.products (tenant_id, name, price, is_active) values (t4, 'x', 1, true);
  j := public.world_get_street();
  if (select x ->> 'lot' from jsonb_array_elements(j -> 'shops') x where x ->> 'slug' = 'lot-test-4') <> '6' or j -> 'reserved' <> '[]' then raise exception 'freed lot %', j -> 'shops'; end if; passed := passed + 1;

  -- Apptelier's account is closed: lot 1 waits for it by name, everyone else stays
  update public.tenants set status = 'suspended' where slug = 'apptelier';
  insert into public.tenants (name, slug, owner_email, seller_type, status, main_tenant_id) values ('Lot test 5', 'lot-test-5', 'lot5@example.com', 'individual', 'active', mili) returning id into t5;
  insert into app.shop_selling (tenant_id, settings_saved) values (t5, true); insert into public.products (tenant_id, name, price, is_active) values (t5, 'x', 1, true);
  j := public.world_get_street();
  select string_agg((x ->> 'lot') || ' ' || (x ->> 'slug'), ', ') into a from jsonb_array_elements(j -> 'shops') x;
  if a <> '2 milistudio, 3 keeps, 4 xie-lao-ma, 5 atomy, 6 lot-test-4, 7 lot-test-1, 8 lot-test-3, 9 lot-test-5' or j -> 'reserved' <> '[{"lot":1,"name":"Apptelier"}]' then raise exception 'reserved % %', a, j -> 'reserved'; end if; passed := passed + 1;

  -- the same owner signs up again (another shop, the same email): lot 1 is theirs again
  insert into public.tenants (name, slug, owner_email, seller_type, status, main_tenant_id) values ('Apptelier again', 'lot-test-6', upper(e1), 'individual', 'active', mili) returning id into t6;
  insert into app.shop_selling (tenant_id, settings_saved) values (t6, true); insert into public.products (tenant_id, name, price, is_active) values (t6, 'x', 1, true);
  j := public.world_get_street();
  if (j -> 'shops' -> 0 ->> 'slug') <> 'lot-test-6' or (j -> 'shops' -> 0 ->> 'lot') <> '1' or j -> 'reserved' <> '[]' then raise exception 'back %', j -> 'shops' -> 0; end if; passed := passed + 1;

  -- and deleted for good: the shop is gone, the reservation isn't, and it comes back once more
  perform public.shop_removal(t6, false);
  j := public.world_get_street();
  if j -> 'reserved' <> '[{"lot":1,"name":"Apptelier"}]' or (select count(*) from app.world_lots where district = 'popup' and lot = 1 and tenant_id is null and reserved_email = e1) <> 1 then raise exception 'reservation lost %', j -> 'reserved'; end if; passed := passed + 1;
  insert into public.tenants (name, slug, owner_email, seller_type, status, main_tenant_id) values ('Apptelier third', 'lot-test-7', e1, 'individual', 'active', mili) returning id into t7;
  insert into app.shop_selling (tenant_id, settings_saved) values (t7, true); insert into public.products (tenant_id, name, price, is_active) values (t7, 'x', 1, true);
  j := public.world_get_street();
  if (j -> 'shops' -> 0 ->> 'slug') <> 'lot-test-7' then raise exception 'third'; end if; passed := passed + 1;

  -- the F&B District: Kopi's Yard closed, a home seller who becomes a cafe moves in at lot 2
  update public.tenants set status = 'suspended' where slug = 'kopi-s-yard';
  update public.tenants set seller_type = 'merchant', industry = 'f&b' where id = t3;
  insert into public.tenant_entitlement_overrides (tenant_id, entitlement, value, created_by) values (t3, 'can_sell', 'true'::jsonb, 'lot-test');
  k := public.world_get_district('fnb'); j := public.world_get_street();
  if (select string_agg((x ->> 'lot') || ' ' || (x ->> 'slug'), ', ') from jsonb_array_elements(k -> 'shops') x) is distinct from '2 lot-test-3' or k -> 'reserved' <> '[{"lot":1,"name":"Kopi''s Yard"}]' then raise exception 'fnb move % %', k -> 'shops', k -> 'reserved'; end if;
  if exists (select 1 from jsonb_array_elements(j -> 'shops') x where x ->> 'slug' = 'lot-test-3') or exists (select 1 from jsonb_array_elements(j -> 'reserved') x where x ->> 'lot' = '8') then raise exception 'old lot not left'; end if; passed := passed + 1;

  -- a street with a high last lot is long enough for it
  update app.world_lots set lot = 15 where tenant_id = t1;
  if (public.world_get_street() -> 'layout' ->> 'rows') <> '8' then raise exception 'long street'; end if; passed := passed + 1;

  -- private: nobody but the database can read or call these
  if has_table_privilege('anon', 'app.world_lots', 'select') or has_table_privilege('authenticated', 'app.world_lots', 'select') or not (select relrowsecurity from pg_class where oid = 'app.world_lots'::regclass) then raise exception 'table open'; end if;
  if exists (select 1 from pg_proc p where p.oid in ('app.world_live_shops(text)'::regprocedure, 'app.world_give_lots(text,text[])'::regprocedure, 'app.world_kept_lots(text,text[])'::regprocedure) and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))) then raise exception 'function open'; end if;
  if not has_function_privilege('anon', 'public.world_get_street(text)', 'execute') or not has_function_privilege('authenticated', 'public.world_get_district(text)', 'execute') then raise exception 'lists closed'; end if; passed := passed + 1;

  -- the game's session still works for a player, with their coins on the street
  perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', (select u.id from auth.users u where lower(u.email) = e1), 'email', e1)::text, true);
  j := public.world_session();
  if not j ?& array['balance', 'drops', 'missions', 'streak', 'hero'] then raise exception 'session'; end if; passed := passed + 1;

  raise exception 'ALL % CHECKS PASSED, undone', passed;
end $test$;
