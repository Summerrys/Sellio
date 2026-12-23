-- Sellio World: a player's hero, chosen once.
--
-- Alvin, 23 Dec 2026: "the character once chosen should not be able to change unless later phase when
-- we implement a feature for users to purchase a ticket in order to change if needed."
--
-- The account keeps the first hero it is given, so it is the same on every phone and computer and
-- can't be swapped from one. Asking again answers with the first choice. Nothing here changes a hero:
-- the ticket will be its own function, later. The hero goes with the account when it is deleted.
--
-- app.world_profile (what public.world_session answers with) gets one more key, 'hero': the player's
-- hero, or null for someone who hasn't chosen. The game live today doesn't read it.

do $guard$
begin
  if md5(pg_get_functiondef('app.world_profile(uuid,date,text)'::regprocedure)) <> 'aa5a800a1e1221cc2e5b9f6c2ce93d9d' then
    raise exception 'app.world_profile is not the version this migration changes (md5 %)',
      md5(pg_get_functiondef('app.world_profile(uuid,date,text)'::regprocedure));
  end if;
end
$guard$;

create table app.world_heroes (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  hero      text not null,
  chosen_at timestamptz not null default now(),
  -- the seven in src/world/engine/characters.js
  constraint world_heroes_hero_check check (hero = any (array['mochi', 'kai', 'mei', 'arjun', 'nadia', 'leo', 'suri']))
);
comment on table app.world_heroes is 'Sellio World: the hero each player chose. One each, kept for good (Alvin, 23 Dec 2026).';
alter table app.world_heroes enable row level security; -- no policies: only the functions here read or write it
revoke all on table app.world_heroes from public, anon, authenticated, service_role;

create function public.world_choose_hero(p_hero text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid := app.world_require_user();
  v_hero text := lower(btrim(coalesce(p_hero, '')));
  v_kept text;
begin
  if v_hero <> all (array['mochi', 'kai', 'mei', 'arjun', 'nadia', 'leo', 'suri']) then
    raise exception 'Choose one of the heroes.' using errcode = '22023', hint = 'unknown_hero';
  end if;
  -- The first choice stays, also when two devices ask at the same moment.
  insert into app.world_heroes (user_id, hero) values (v_user, v_hero) on conflict (user_id) do nothing;
  select h.hero into v_kept from app.world_heroes h where h.user_id = v_user;
  return jsonb_build_object('ok', v_kept = v_hero, 'hero', v_kept);
end $function$;
revoke all on function public.world_choose_hero(text) from public, anon;
grant execute on function public.world_choose_hero(text) to authenticated, service_role;

do $edit$
declare
  v_old text := pg_get_functiondef('app.world_profile(uuid,date,text)'::regprocedure);
  v_new text := replace(v_old, E'    ''my_shop'', p_shop,\n',
    E'    ''my_shop'', p_shop,\n    ''hero'', (select h.hero from app.world_heroes h where h.user_id = p_user),\n');
begin
  if length(v_new) <= length(v_old) then raise exception 'app.world_profile: the line to follow was not found'; end if;
  execute v_new;
end
$edit$;
