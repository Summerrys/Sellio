-- Checks for supabase/migrations/20261223175010_world_hero.sql, against the live database. Run it in one
-- transaction (begin; ...): it ends in an error on purpose, so nothing stays. Passed on 24 Dec 2026.
do $test$
declare
  a uuid; b uuid; r jsonb; before jsonb; after jsonb; n integer := 0; msg text; hnt text;
begin
  select u.id into a from auth.users u where lower(u.email) = 'leeyq.alvin@gmail.com';
  select u.id into b from auth.users u join app.world_wallets w on w.user_id = u.id where u.id <> a limit 1;
  if a is null or b is null then raise exception 'no test people'; end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated', 'email', 'leeyq.alvin@gmail.com')::text, true);
  before := public.world_session();
  if not (before ? 'hero') or before ->> 'hero' is not null then raise exception '1 hero should be there and empty: %', before ->> 'hero'; end if; n := n + 1;
  r := public.world_choose_hero('kai');  if r <> '{"ok": true, "hero": "kai"}' then raise exception '2 %', r; end if; n := n + 1;
  r := public.world_choose_hero('kai');  if r <> '{"ok": true, "hero": "kai"}' then raise exception '3 the same again %', r; end if; n := n + 1;
  r := public.world_choose_hero('leo');  if r <> '{"ok": false, "hero": "kai"}' then raise exception '4 the first choice must stay %', r; end if; n := n + 1;
  after := public.world_session();
  if after ->> 'hero' <> 'kai' then raise exception '5 %', after ->> 'hero'; end if; n := n + 1;
  if (before - 'hero' - 'server_time') <> (after - 'hero' - 'server_time') then raise exception '6 the rest of the player changed'; end if; n := n + 1;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', b, 'role', 'authenticated')::text, true);
  if public.world_session() ->> 'hero' is not null then raise exception '7 someone else has a hero'; end if; n := n + 1;
  r := public.world_choose_hero(' Suri '); if r ->> 'hero' <> 'suri' then raise exception '8 %', r; end if; n := n + 1;
  begin perform public.world_choose_hero('bob'); raise exception 'took an unknown hero'; exception when others then
    get stacked diagnostics msg = message_text, hnt = pg_exception_hint; if hnt is distinct from 'unknown_hero' then raise exception '9 % %', msg, hnt; end if; end; n := n + 1;
  begin perform public.world_choose_hero(null); raise exception 'took nothing'; exception when others then
    get stacked diagnostics hnt = pg_exception_hint; if hnt is distinct from 'unknown_hero' then raise exception '10 %', hnt; end if; end; n := n + 1;

  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  begin perform public.world_choose_hero('kai'); raise exception 'took a visitor'; exception when others then
    get stacked diagnostics hnt = pg_exception_hint; if hnt is distinct from 'not_signed_in' then raise exception '11 %', hnt; end if; end; n := n + 1;

  if has_function_privilege('anon', 'public.world_choose_hero(text)', 'execute') then raise exception '12 anon can call it'; end if; n := n + 1;
  if not has_function_privilege('authenticated', 'public.world_choose_hero(text)', 'execute') then raise exception '13 players cannot call it'; end if; n := n + 1;
  if has_table_privilege('authenticated', 'app.world_heroes', 'select,insert,update,delete') or has_table_privilege('anon', 'app.world_heroes', 'select,insert,update,delete')
     or has_table_privilege('service_role', 'app.world_heroes', 'select,insert,update,delete') then raise exception '14 the table is reachable'; end if; n := n + 1;
  if has_function_privilege('authenticated', 'app.world_profile(uuid,date,text)', 'execute') or has_function_privilege('anon', 'app.world_profile(uuid,date,text)', 'execute') then raise exception '15 world_profile opened up'; end if; n := n + 1;
  if (select count(*) from app.world_heroes) <> 2 then raise exception '16 %', (select count(*) from app.world_heroes); end if; n := n + 1;
  raise exception 'ALL % CHECKS PASSED, undone', n;
end
$test$;
