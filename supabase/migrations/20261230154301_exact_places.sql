-- A home seller's pin on Sellio's map is the exact spot they choose, as a shop's door is (Alvin, 30 Dec 2026: asked how a
-- home seller should show on the map to shoppers, he chose "Their exact spot", knowing that anyone can then see which
-- block or house they live in). Nobody is on the map until they put themselves there, the page tells them that everyone
-- sees the spot and that the pin may stand nearby instead (src/home/PlacePicker.jsx), and it can be taken off at once.
--
-- What was saved before today stays an area: it had been rounded to a square of about 550 m, by the phone and here, so there is
-- nothing exact to show until the seller sets it again. An app that hasn't been updated yet still sends the middle of such
-- a square; that is kept as an area too (exact = false).
--
-- Four functions change, each only where it says so below; anything not as expected stops it all.
do $change$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('public.my_shop_place',   $a$case when v_type = 'merchant' then r.lat else app.place_square(r.lat) end$a$, 'r.lat'),
      ('public.my_shop_place',   $a$case when v_type = 'merchant' then r.lng else app.place_square(r.lng) end$a$, 'r.lng'),
      ('public.my_shop_place',   $a$coalesce(r.exact, false) and v_type = 'merchant'$a$, 'coalesce(r.exact, false)'),
      ('public.save_shop_place', $a$v_door boolean := v_type = 'merchant';$a$,
         $a$v_door boolean := v_type = 'merchant' or p_lat is distinct from app.place_square(p_lat) or p_lng is distinct from app.place_square(p_lng); -- (false: an area, from an app that hasn't been updated)$a$),
      ('public.explore_places',  $a$case when s.type = 'merchant' then s.lat else app.place_square(s.lat) end$a$, 's.lat'),
      ('public.explore_places',  $a$case when s.type = 'merchant' then s.lng else app.place_square(s.lng) end$a$, 's.lng'),
      ('public.explore_places',  $a$s.exact and s.type = 'merchant'$a$, 's.exact'),
      ('public.explore_near',    $a$case when t.seller_type = 'individual' then app.metres_between(p_lat, p_lng, app.place_square(s.lat), app.place_square(s.lng))
                else app.metres_between(p_lat, p_lng, s.lat, s.lng) end$a$, 'app.metres_between(p_lat, p_lng, s.lat, s.lng)')
    ) as x(f, was, becomes)
  loop
    v_def := pg_catalog.pg_get_functiondef(r.f::regproc);
    if (length(v_def) - length(replace(v_def, r.was, ''))) / length(r.was) <> 1 then
      raise exception 'Not as expected, so nothing was changed: %', r.f;
    end if;
    execute replace(v_def, r.was, r.becomes);
  end loop;
end $change$;

comment on table app.shop_places is 'Where each shop is on the map of Sellio''s Home, as its own people put it: a shop''s door, or the spot a home seller chose. exact = false: an area only (a home seller''s from before 31 December 2026). Read and written through functions alone.';
