-- Unused pictures (supabase/migrations/*_unused_pictures.sql), run live and rolled back: it ends
-- with an exception, so nothing it makes stays. Pass: the error reads "UNUSED PICTURES TESTS
-- PASSED" with how many real pictures nothing uses. The pictures are stand-in rows in
-- storage.objects (no files); a notification holds the one link (encoded, like the app saves it).
-- No DELETE here (the connector would ask to confirm).
do $$
declare
  v_shop text := gen_random_uuid()::text;
  v_res jsonb;
  v_names text[];
  v_real integer;
begin
  insert into storage.objects (bucket_id, name, created_at) values
    ('product-images', v_shop || '/products/old-unused.jpg', now() - interval '3 days'),
    ('product-images', v_shop || '/products/old used.jpg', now() - interval '3 days'),
    ('product-images', v_shop || '/products/new-unused.jpg', now() - interval '1 hour'),
    ('product-images', v_shop || '/share/qr.png', now() - interval '3 days'),
    ('landing', v_shop || '/unused.zip', now() - interval '3 days');
  insert into public.notifications (user_email, type, title, message, data, priority)
  values ('unused-pictures-test@example.com', 'test', 'Test', 'Test',
          jsonb_build_object('image', app.product_photo_prefix() || v_shop || '/products/old%20used.jpg'), 'low');

  v_res := public.unused_pictures();
  select coalesce(array_agg(f ->> 'name' order by f ->> 'name'), '{}') into v_names
    from jsonb_array_elements(v_res -> 'files') f where f ->> 'name' like v_shop || '/%';
  assert v_names = array[v_shop || '/products/old-unused.jpg'],
    'only the old picture nothing shows (not the shown one, the new one, a share picture, another bucket): ' || v_names::text;
  assert v_res ->> 'minAge' = '24:00:00', 'a day by default';
  assert (public.unused_pictures(interval '0') ->> 'minAge') = '01:00:00', 'an hour at least';
  assert app.url_decode('1-WhatsApp%20Image%20caf%C3%A9.jpeg') = '1-WhatsApp Image café.jpeg', 'decoded';

  select count(*) into v_real from jsonb_array_elements(v_res -> 'files') f where f ->> 'name' not like v_shop || '/%';
  raise exception 'UNUSED PICTURES TESTS PASSED (% real pictures nothing uses, of %)', v_real, v_res ->> 'total';
end
$$;
