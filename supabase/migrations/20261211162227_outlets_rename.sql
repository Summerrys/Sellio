-- Outlets: the owner (anyone allowed to edit settings: RLS settings_editors_update) can rename
-- an outlet. Which main an outlet belongs to, and whether it is closed, stay Sellio's to set
-- (no grant, and app.guard_outlet_link).
grant update (outlet_name) on public.tenants to authenticated;
