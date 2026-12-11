// Outlets: one business, several shops on one plan and one bill (Alvin, 11 Dec 2026). The main
// outlet holds the plan; each extra outlet is a shop of its own with the same owner (its own menu,
// stock, tables, staff and orders). The database: public.my_outlets; billing and making or closing
// an outlet: supabase/functions/add-outlet and remove-outlet.
import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getSupabase } from '@/lib/supabaseClient';
import { useAppUser } from '@/lib/AppUserContext';
import { appT, N_ } from '@/lib/appText';

export const OUTLETS_KEY = 'outlets';

// The outlets of the business tenantId belongs to that the signed-in person works in (main
// first), the plan's limit and whether they may add one: see public.my_outlets.
export async function loadOutlets(tenantId) {
  const supabase = await getSupabase();
  const { data, error } = await supabase.rpc('my_outlets', { p_tenant_id: tenantId });
  if (error) throw error;
  return data;
}

// The same, for a screen (cached a minute; a failed read shows no outlet controls).
export function useOutlets(tenantId, enabled = true) {
  return useQuery({
    queryKey: [OUTLETS_KEY, tenantId],
    queryFn: () => loadOutlets(tenantId),
    enabled: !!tenantId && enabled,
    staleTime: 60 * 1000,
    retry: false,
  });
}

// Plan prices are in Singapore dollars (Indonesia's too): S$89, S$59.33.
export function sgd(amount) {
  const value = Math.round((Number(amount) || 0) * 100) / 100;
  return `S$${Number.isInteger(value) ? value : value.toFixed(2)}`;
}

// What an outlet is called in the list: its outlet name; the main without one is "Main outlet".
export function outletLabel(outlet, t = appT) {
  if (outlet?.outletName) return outlet.outletName;
  return outlet?.main ? t('Main outlet') : (outlet?.name || '');
}

// Whether the shop card shows the outlet switch: a business with outlets, or one that may add one.
export function showsOutlets(info) {
  return !!info && ((Number(info.count) || 0) > 1 || !!info.gate);
}

const REASONS = {
  not_available: N_('Adding outlets isn’t open for your shop yet. Talk to us on WhatsApp.'),
  plan: N_('Outlets come with Growth and Professional.'),
  outlet_limit: N_('Your plan’s outlets are all in use.'),
  no_subscription: N_('Your plan isn’t ready for outlets yet. Talk to us on WhatsApp.'),
  plan_not_running: N_('Your plan needs to be paid up before you add an outlet.'),
  plan_ending: N_('Your plan is set to end, so outlets can’t be added.'),
  billing_mismatch: N_('Your bill needs a quick fix from us first. Talk to us on WhatsApp.'),
  outlet_name: N_('Give the outlet a name.'),
  outlet_name_taken: N_('Another outlet already has this name.'),
  outlet_address: N_('The address is too long.'),
  payment_failed: N_('The card on your plan was declined. Nothing was charged and no outlet was added.'),
  billing_failed: N_('We couldn’t reach the payment service. Nothing was charged. Please try again.'),
  not_created: N_('The outlet couldn’t be added. Any charge was refunded.'),
  main_outlet: N_('The main outlet can’t be removed.'),
  outlet_not_found: N_('That outlet wasn’t found.'),
  offline: N_('You’re offline. Connect and try again.'),
};

export function outletError(error, t = appT) {
  const code = typeof error === 'string' ? error : error?.code;
  return t(REASONS[code] || N_('Something went wrong. Please try again.'));
}

async function call(name, body) {
  const supabase = await getSupabase();
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let details = null;
    try { details = await error.context?.json(); } catch { /* no answer (offline) */ }
    const failure = new Error(details?.error || error.message || 'failed');
    failure.code = details?.error || (error.context ? 'failed' : 'offline');
    failure.details = details;
    throw failure;
  }
  return data;
}

// What adding one costs: today, and the bill from the next renewal (from Stripe).
export const previewOutlet = (tenantId) => call('add-outlet', { tenantId, preview: true });

export const addOutlet = ({ tenantId, name, address, copyMenuFrom, requestId }) =>
  call('add-outlet', { tenantId, name, address, copyMenuFrom, requestId });

export const removeOutlet = (outletId) => call('remove-outlet', { outletId });

// One per press of "Add": a retry of the same press never adds (or charges) twice.
export function newRequestId() {
  const random = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `outlet-${random}`;
}

// Opens another outlet. The app starts there from now on (app_users.tenant_id), and reloads, so
// every screen, live feed and saved choice is that outlet's.
export function useSwitchOutlet() {
  const queryClient = useQueryClient();
  const { appUser, updateAppUser } = useAppUser() || {};
  return useCallback(async (tenantId, email) => {
    const who = email || appUser?.email;
    const supabase = await getSupabase();
    const { error } = await supabase.from('app_users').update({ tenant_id: tenantId }).eq('email', who);
    if (error) throw error;
    updateAppUser?.({ tenant_id: tenantId });
    // The copy kept for opening offline is refreshed too, so the app doesn't open on the old one.
    await queryClient.refetchQueries({ queryKey: ['currentUser'] }).catch(() => {});
    window.location.reload();
  }, [queryClient, appUser?.email, updateAppUser]);
}
