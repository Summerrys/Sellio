-- Fingerprint / Face ID sign-in, kept on one phone (Alvin, 20 and 23 Dec 2026: "so sellers can
-- login easily"). Turning it on in Sellio's app gives that phone a sign-in of its own: an id and a
-- random key, which the phone keeps behind its own fingerprint or face check (Android's Keystore,
-- the iPhone's Keychain). This table has only the key's SHA-256, so nothing here signs anyone in.
-- supabase/functions/device-sign-in is the only caller. Adds only: no existing table or function
-- changes (refused tries are counted in app.phone_auth_attempts, under keys of their own).
--
-- A phone's sign-in ends when it's turned off, turned on again on the same phone, the account's
-- password changes (Sellio signs every device out then), or the account has more than 10 phones
-- (the ones unused the longest). A closed account's is refused while it is closed. Ended rows stay
-- (ended_at, ended_why); a deleted account's go with it.

create table app.device_sign_ins (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  key_hash      text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  password_mark text not null, -- SHA-256 of the account's password hash when it was turned on
  platform      text not null check (platform in ('android', 'ios')),
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  ended_at      timestamptz,
  ended_why     text check (ended_why in ('turned_off', 'replaced', 'password_changed', 'too_many_phones'))
);
create index device_sign_ins_user_idx on app.device_sign_ins (user_id);
-- No access for the app: row security with no policies, on purpose.
alter table app.device_sign_ins enable row level security;
revoke all on app.device_sign_ins from public, anon, authenticated;

-- Turning it on: a new sign-in for this phone. p_replaces: the one this phone had for the same
-- account. Staff logins are refused: they're used on shared shop phones and tablets, where anyone
-- whose fingerprint is on the phone could open them.
create function public.device_sign_in_add(p_user_id uuid, p_key_hash text, p_platform text, p_replaces uuid default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_email text;
  v_mark text;
  v_banned timestamptz;
  v_role text;
  v_id uuid;
begin
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' or p_platform is null or p_platform not in ('android', 'ios') then
    raise exception 'Bad request' using errcode = '22023';
  end if;
  select u.email, encode(sha256(convert_to(coalesce(u.encrypted_password, ''), 'UTF8')), 'hex'), u.banned_until
    into v_email, v_mark, v_banned
    from auth.users u
   where u.id = p_user_id and u.deleted_at is null;
  if v_mark is null then
    return jsonb_build_object('ok', false, 'code', 'signed_out');
  end if;
  if v_banned > now() then
    return jsonb_build_object('ok', false, 'code', 'closed');
  end if;
  -- The same test as isStaffAccount in src/lib/staffAccess.js.
  select lower(btrim(a.role)) into v_role
    from public.app_users a where lower(a.email) = lower(v_email) limit 1;
  if nullif(v_role, '') is not null and v_role not in ('admin', 'owner', 'user', 'buyer') then
    return jsonb_build_object('ok', false, 'code', 'staff');
  end if;

  update app.device_sign_ins set ended_at = now(), ended_why = 'replaced'
   where id = p_replaces and user_id = p_user_id and ended_at is null;
  insert into app.device_sign_ins (user_id, key_hash, password_mark, platform)
  values (p_user_id, p_key_hash, v_mark, p_platform)
  returning id into v_id;
  update app.device_sign_ins d set ended_at = now(), ended_why = 'too_many_phones'
   where d.id in (select x.id from app.device_sign_ins x
                   where x.user_id = p_user_id and x.ended_at is null and x.id <> v_id
                   order by coalesce(x.last_used_at, x.created_at) desc, x.id
                  offset 9);
  return jsonb_build_object('ok', true, 'id', v_id);
end
$function$;

-- Signing in with it: the account's email address for the server, or why not. 'gone': no such
-- sign-in, the wrong key, or it has ended (the phone then forgets it).
create function public.device_sign_in_use(p_id uuid, p_key_hash text, p_ip text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_ip text := nullif(btrim(coalesce(p_ip, '')), '');
  v_key text := 'device:ip:' || v_ip; -- null without an address
  v_tries app.phone_auth_attempts;
  v_row app.device_sign_ins;
  v_email text;
  v_mark text;
  v_banned timestamptz;
begin
  -- A network: at most 20 refused tries per 15 minutes.
  if v_key is not null then
    select * into v_tries from app.phone_auth_attempts a where a.key = v_key;
    if v_tries.hits >= 20 and v_tries.window_started_at > now() - interval '15 minutes' then
      return jsonb_build_object('ok', false, 'code', 'too_many',
        'retry_after', greatest(60, ceil(extract(epoch from (v_tries.window_started_at + interval '15 minutes' - now())))::int));
    end if;
  end if;

  select * into v_row from app.device_sign_ins d where d.id = p_id for update;
  if v_row.id is not null and v_row.ended_at is null and v_row.key_hash = p_key_hash then
    select u.email, encode(sha256(convert_to(coalesce(u.encrypted_password, ''), 'UTF8')), 'hex'), u.banned_until
      into v_email, v_mark, v_banned
      from auth.users u
     where u.id = v_row.user_id and u.deleted_at is null;
    if v_mark is distinct from v_row.password_mark then
      update app.device_sign_ins set ended_at = now(), ended_why = 'password_changed' where id = v_row.id;
      return jsonb_build_object('ok', false, 'code', 'gone');
    end if;
    if v_banned > now() then
      return jsonb_build_object('ok', false, 'code', 'closed');
    end if;
    update app.device_sign_ins set last_used_at = now() where id = v_row.id;
    return jsonb_build_object('ok', true, 'email', v_email, 'userId', v_row.user_id);
  end if;

  if v_key is not null then
    insert into app.phone_auth_attempts as a (key, hits) values (v_key, 1)
    on conflict (key) do update
      set hits = case when a.window_started_at < now() - interval '15 minutes' then 1 else a.hits + 1 end,
          window_started_at = case when a.window_started_at < now() - interval '15 minutes' then now() else a.window_started_at end,
          updated_at = now();
  end if;
  return jsonb_build_object('ok', false, 'code', 'gone');
end
$function$;

-- Turning it off, on the phone that has it (or when the phone couldn't keep the key).
create function public.device_sign_in_remove(p_id uuid, p_user_id uuid)
returns void
language sql
security definer
set search_path to ''
as $function$
  update app.device_sign_ins set ended_at = now(), ended_why = 'turned_off'
   where id = p_id and user_id = p_user_id and ended_at is null;
$function$;

-- Only Sellio's server (the device-sign-in function) may call them.
revoke all on function public.device_sign_in_add(uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function public.device_sign_in_use(uuid, text, text) from public, anon, authenticated;
revoke all on function public.device_sign_in_remove(uuid, uuid) from public, anon, authenticated;
grant execute on function public.device_sign_in_add(uuid, text, text, uuid) to service_role;
grant execute on function public.device_sign_in_use(uuid, text, text) to service_role;
grant execute on function public.device_sign_in_remove(uuid, uuid) to service_role;
