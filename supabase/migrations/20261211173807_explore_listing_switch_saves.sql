-- Settings › Business › "Show my shop on Sellio Explore" (src/components/settings/ExploreListingSetting.jsx)
-- saves tenants.is_public. The column came after the column grants of 26 Sep 2026
-- (sellio_security_03_enable_rls), so the switch could never save (Alvin, 12 Dec 2026: fix it).
-- Who may change it is unchanged: the tenants update policy (settings.edit or payments.edit), the
-- same people who edit the shop's name and logo. A closed outlet's or a deleted account's
-- memberships are suspended, so nobody can list those again.
grant update (is_public) on public.tenants to authenticated;
