-- Fingerprint / Face ID sign-in on the live database (supabase/migrations/*_device_sign_in.sql): run
-- through execute_sql. It ends with an error on purpose, so everything rolls back.
do $check$
declare
  v_owner uuid; v_staff uuid; v_r jsonb; v_id uuid; v_id2 uuid; v_i int; v_done text[] := '{}';
  v_k1 text := encode(sha256('live-check-1'), 'hex'); v_k2 text := encode(sha256('live-check-2'), 'hex'); v_bad text := encode(sha256('wrong'), 'hex');
begin
  -- An owner's account and a staff login's, picked by role; nothing about them changes for good.
  select u.id into v_owner from auth.users u join public.app_users a on lower(a.email) = lower(u.email) where a.role = 'admin' and u.banned_until is null order by u.created_at limit 1;
  select u.id into v_staff from auth.users u join public.app_users a on lower(a.email) = lower(u.email) where a.role = 'staff' limit 1;
  set local role service_role;
  v_r := public.device_sign_in_add(v_owner, v_k1, 'android');
  if v_r->>'ok' <> 'true' then raise exception 'FAIL add %', v_r; end if;
  v_id := (v_r->>'id')::uuid; v_done := v_done || 'on'::text;
  v_r := public.device_sign_in_use(v_id, v_k1, '203.0.113.9');
  if v_r->>'ok' <> 'true' or (v_r->>'userId')::uuid <> v_owner or v_r->>'email' is null then raise exception 'FAIL use'; end if;
  v_done := v_done || 'signs in'::text;
  if public.device_sign_in_use(v_id, v_bad, '203.0.113.9')->>'code' <> 'gone' then raise exception 'FAIL wrong key'; end if;
  v_done := v_done || 'wrong key refused'::text;
  if v_staff is not null then
    if public.device_sign_in_add(v_staff, v_k2, 'ios')->>'code' <> 'staff' then raise exception 'FAIL staff'; end if;
    v_done := v_done || 'staff refused'::text;
  end if;
  v_r := public.device_sign_in_add(v_owner, v_k2, 'ios', v_id);
  v_id2 := (v_r->>'id')::uuid;
  if public.device_sign_in_use(v_id, v_k1, null)->>'code' <> 'gone' then raise exception 'FAIL replaced'; end if;
  v_done := v_done || 'replaced one ends'::text;
  perform public.device_sign_in_remove(v_id2, v_owner);
  if public.device_sign_in_use(v_id2, v_k2, null)->>'code' <> 'gone' then raise exception 'FAIL turned off'; end if;
  v_done := v_done || 'turned off ends'::text;
  for v_i in 1..19 loop perform public.device_sign_in_use(v_id, v_bad, '203.0.113.9'); end loop;
  v_r := public.device_sign_in_use(v_id, v_bad, '203.0.113.9');
  if v_r->>'code' <> 'too_many' then raise exception 'FAIL limit %', v_r; end if;
  v_done := v_done || '20 refusals then a wait'::text;
  reset role;
  raise exception 'ALL OK (rolled back): %', array_to_string(v_done, ', ');
end $check$;
