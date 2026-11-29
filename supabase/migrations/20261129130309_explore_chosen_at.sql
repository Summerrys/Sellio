-- An account without a shop that picks "Explore and buy" on the account page: when it picked it
-- (Alvin, 29 Nov 2026). Kept on the account, so every phone and computer it signs in on goes
-- straight to Explore; it can still open a store later from "My account". Null: not picked, so
-- the account page's three choices are shown (src/lib/startChoice.js).
alter table public.app_users add column if not exists explore_chosen_at timestamptz;

comment on column public.app_users.explore_chosen_at is
  'When this account picked "Explore and buy" on the account page (null: not picked; the three choices are shown).';

-- The person sets it on their own row (own_row_update; the other columns they may change are
-- granted the same way).
grant update (explore_chosen_at) on table public.app_users to authenticated;
