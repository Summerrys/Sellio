// Finishing a business shop that started as a free home shop (Alvin, 29 Nov 2026: "users who
// have already went through the free home seller and whatever config they have setup before,
// should show up on the merchants onboarding follow by what's not being set yet").
//
// A home shop whose owner pays for a business plan becomes a business shop in place
// (app.home_shop_to_business), but it never went through a business's onboarding: it has no
// business type (so no Kitchen Display, Tables & QR, Kitchen Staff or Food details), branch,
// opening hours or tables. pages/BusinessSetup.jsx is the onboarding's own steps, filled in from
// the shop: what it has shows, and the owner adds what it hasn't. Everything is saved as the
// owner, as Settings saves it (no new database rules); the shop's settings note when it's done.
import { getSupabase } from '@/lib/supabaseClient';
import { INDUSTRY_OPTIONS, isFnBIndustry, normalizeIndustry } from '@/lib/industry';
import { countryNamed, shopCountry } from '@/lib/countries';
import { COLOR_SETS } from '@/components/theme/themeUtils';
import { addressKey } from '@/lib/branchPlace';

// tenants.settings key: when the owner finished the setup (ISO time).
export const SETUP_DONE_KEY = 'business_setup_done_at';

// A business shop that came from a home shop and hasn't finished the setup.
export function needsBusinessSetup(tenant) {
  return !!tenant && tenant.seller_type === 'merchant' && !!tenant.upgraded_from_home_at
    && !tenant.settings?.[SETUP_DONE_KEY];
}

// The setup opens by itself once on each phone or computer (from Explore or the Dashboard);
// after that the Dashboard's card leads back to it. True the first time only.
const openedKey = (tenantId) => `sellio_business_setup_opened_${tenantId}`;
export function claimBusinessSetupOpen(tenantId) {
  if (!tenantId) return false;
  try {
    if (localStorage.getItem(openedKey(tenantId))) return false;
    localStorage.setItem(openedKey(tenantId), '1');
    return true;
  } catch {
    return false;
  }
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const hhmm = (time, fallback) => (typeof time === 'string' && /^\d{2}:\d{2}/.test(time) ? time.slice(0, 5) : fallback);

// The shop's saved opening hours as the setup's Branch step keeps them.
export function hoursForm(rows) {
  const byDay = new Map((rows || []).map((row) => [String(row.day_of_week || '').toLowerCase(), row]));
  return Object.fromEntries(DAYS.map((day) => {
    const row = byDay.get(day.toLowerCase());
    return [day, row
      ? { start: hhmm(row.open_time, '09:00'), end: hhmm(row.close_time, '22:00'), enabled: !row.is_closed }
      : { start: '09:00', end: '22:00', enabled: false }];
  }));
}

// The shop's colours as the setup's first step shows them: one of the colour sets, the owner's
// own colours ("Custom"), or Sellio's default ('').
function themeForm(theme) {
  const palette = COLOR_SETS.find((p) => p.name === theme?.color_set_name);
  if (palette) return { theme: palette.name, customPrimary: palette.dark, customSecondary: palette.light };
  if (theme?.color_set_name === 'Custom' && theme.primary_color && theme.accent_color) {
    return { theme: 'Custom', customPrimary: theme.primary_color, customSecondary: theme.accent_color };
  }
  return { theme: '' };
}

// The shop's pin on Sellio's map as the Branch step keeps it (lib/branchPlace.js): where it is now;
// or nothing yet, when its address is looked up; or not asked at all, when it was taken off the map
// or isn't theirs to set. place: what my_shop_place answers, or null.
function placeForm(place, address, country) {
  if (!place || place.off) return { noPlace: true };
  return place.set ? { place: { at: [place.lng, place.lat], area: place.area, by: 'shop' }, placeFor: addressKey(address, country) } : {};
}

// The onboarding's form, filled in from the shop. existingItems / existingTables: how many it
// has (its menu step is done when it has items; its tables step when it has tables).
export function setupFormFrom({ tenant, theme = null, hours = [], existingItems = 0, existingTables = 0, place = null }) {
  const settings = tenant?.settings || {};
  const industry = normalizeIndustry(tenant?.industry);
  const colours = themeForm(theme);
  const country = countryNamed(tenant?.country)?.name || shopCountry(tenant).name;
  return {
    businessName: tenant?.name || '',
    businessType: INDUSTRY_OPTIONS.some((option) => option.value === industry) ? industry : '',
    country,
    logoUrl: tenant?.logo_url || '',
    ...colours,
    savedTheme: colours, // to tell whether the owner changed the colours
    currency: tenant?.currency || shopCountry(tenant).currency,
    taxRate: Number(settings.tax_rate) || 0,
    taxInclusive: !!settings.tax_inclusive,
    branchName: settings.branch_name || '',
    address: tenant?.address || '',
    ...placeForm(place, tenant?.address, country),
    ...(hours.length ? { operatingHours: hoursForm(hours) } : {}),
    tables: [],
    shopSlug: tenant?.slug || '',
    existingItems,
    existingTables,
  };
}

// What the setup reads before it opens: the shop's colours, opening hours, how many items and
// tables it has, and its place on Sellio's map (which it can do without).
export async function loadSetupForm(tenant) {
  const supabase = await getSupabase();
  const [theme, hours, items, tables, place] = await Promise.all([
    supabase.from('theme_configs').select('color_set_name, primary_color, accent_color').eq('tenant_id', tenant.id).maybeSingle(),
    supabase.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('tenant_id', tenant.id),
    supabase.from('products').select('id', { count: 'exact', head: true }).eq('tenant_id', tenant.id),
    supabase.from('tables').select('id', { count: 'exact', head: true }).eq('tenant_id', tenant.id),
    supabase.rpc('my_shop_place', { p_tenant_id: tenant.id }),
  ]);
  for (const result of [theme, hours, items, tables]) if (result.error) throw result.error;
  return setupFormFrom({
    tenant,
    theme: theme.data,
    hours: hours.data || [],
    existingItems: items.count || 0,
    existingTables: tables.count || 0,
    place: place.error ? null : place.data,
  });
}

// ── Staff roles ─────────────────────────────────────────────────────────────────────────
// A business on Growth or Pro starts with Kitchen Staff when it sells food and drinks, else
// Inventory Staff (complete-onboarding). A home shop that moved to a business plan was given
// Inventory Staff, as it had no business type then (app.home_shop_to_business).
export const KITCHEN_STAFF = {
  name: 'Kitchen Staff', slug: 'kitchen-staff', description: 'View and update order preparation status',
  permissions: ['products.view', 'orders.view', 'orders.edit', 'inventory.view', 'orders.print_chit'],
};
export const INVENTORY_STAFF = {
  name: 'Inventory Staff', slug: 'inventory-staff', description: 'Stock and inventory management',
  permissions: ['products.view', 'inventory.view', 'inventory.adjust', 'categories.view'],
};
const roleKey = (role) => String(role?.slug || role?.name || '').trim().toLowerCase().replace(/[\s_]+/g, '-');
const samePermissions = (a, b) => {
  const x = [...new Set(Array.isArray(a) ? a : [])].sort();
  const y = [...new Set(b)].sort();
  return x.length === y.length && x.every((p, i) => p === y[i]);
};

// The business type's role, as a new business gets it. The other type's role, when it was made
// by the plan's start and no one has it or changed it, becomes this one (so the shop has what a
// new business of its type has); otherwise this one is added when the plan has room.
// What happened: 'none' (Starter: no such roles), 'kept', 'switched', 'added' or 'full'.
export async function matchStaffRole(supabase, tenantId, { food, tier, maxRoles = null }) {
  if (!['growth', 'pro'].includes(String(tier || '').toLowerCase())) return 'none';
  const want = food ? KITCHEN_STAFF : INVENTORY_STAFF;
  const other = food ? INVENTORY_STAFF : KITCHEN_STAFF;
  const { data: roles, error } = await supabase.from('roles').select('id, name, slug, permissions').eq('tenant_id', tenantId);
  if (error) throw error;
  if ((roles || []).some((role) => roleKey(role) === want.slug)) return 'kept';

  const spare = (roles || []).find((role) => roleKey(role) === other.slug && samePermissions(role.permissions, other.permissions));
  if (spare) {
    const { count, error: countError } = await supabase.from('tenant_users')
      .select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('role_id', spare.id);
    if (countError) throw countError;
    if (!count) {
      const { error: updateError } = await supabase.from('roles')
        .update({ name: want.name, slug: want.slug, description: want.description, permissions: want.permissions })
        .eq('id', spare.id).eq('tenant_id', tenantId);
      if (updateError) throw updateError;
      return 'switched';
    }
  }

  if (maxRoles != null && (roles || []).length >= maxRoles) return 'full';
  const { error: insertError } = await supabase.from('roles').insert({ tenant_id: tenantId, is_system: false, ...want });
  if (insertError) throw insertError;
  return 'added';
}

// ── Saving ──────────────────────────────────────────────────────────────────────────────
const trimmed = (value) => String(value ?? '').trim();

// The colours to save, or null when the owner kept the shop's own.
function changedTheme(formData) {
  const saved = formData.savedTheme || { theme: '' };
  const chosen = formData.theme || '';
  const same = chosen === (saved.theme || '')
    && (chosen !== 'Custom' || (formData.customPrimary === saved.customPrimary && formData.customSecondary === saved.customSecondary));
  if (same) return null;
  return {
    color_set_name: chosen || 'Default',
    primary_color: formData.customPrimary || '#3b82f6',
    accent_color: formData.customSecondary || '#9333ea',
  };
}

// The setup's answers saved, in an order that can simply be run again if a step fails: the
// shop, its colours, opening hours, tables (each with its id, so none is added twice), the
// staff role, and last the note that the setup is done. Answers the shop's link (a new name
// gives it a new one) and what happened to the staff role.
export async function finishBusinessSetup({ tenant, formData, tier = null, maxRoles = null }) {
  const supabase = await getSupabase();
  const food = isFnBIndustry(formData.businessType);
  const settings = {
    ...(tenant.settings || {}),
    branch_name: trimmed(formData.branchName) || null,
    tax_rate: Number(formData.taxRate) || 0,
    tax_inclusive: !!formData.taxInclusive,
  };

  // 1. The shop (its country, currency and plan stay as they are).
  let { error } = await supabase.from('tenants').update({
    name: trimmed(formData.businessName),
    industry: formData.businessType,
    logo_url: formData.logoUrl || null,
    address: trimmed(formData.address) || null,
    settings,
  }).eq('id', tenant.id);
  if (error) throw error;

  // 2. Its colours, when the owner picked others.
  const theme = changedTheme(formData);
  if (theme) {
    ({ error } = await supabase.from('theme_configs').upsert({ tenant_id: tenant.id, ...theme }, { onConflict: 'tenant_id' }));
    if (error) throw error;
  }

  // 3. Opening hours, as Settings › Business Hours saves them.
  const hours = formData.operatingHours || hoursForm([]);
  const hourRows = DAYS.map((day) => {
    const entry = hours[day] || {};
    return {
      tenant_id: tenant.id,
      day_of_week: day.toLowerCase(),
      open_time: entry.enabled ? (entry.start || '09:00') : null,
      close_time: entry.enabled ? (entry.end || '22:00') : null,
      is_closed: !entry.enabled,
    };
  });
  ({ error } = await supabase.from('business_hours').delete().eq('tenant_id', tenant.id));
  if (error) throw error;
  ({ error } = await supabase.from('business_hours').insert(hourRows));
  if (error) throw error;

  // 4. Tables and their QR codes (a food and drinks shop): with the shop's link as it is now.
  const { data: fresh, error: slugError } = await supabase.from('tenants').select('slug').eq('id', tenant.id).maybeSingle();
  if (slugError) throw slugError;
  const slug = fresh?.slug || tenant.slug;
  if (food) {
    const tableRows = [];
    if (formData.tables?.length) {
      formData.tables.forEach((table, i) => {
        const id = table.id || crypto.randomUUID();
        tableRows.push({
          id, tenant_id: tenant.id, name: trimmed(table.name) || `Table ${i + 1}`,
          capacity: parseInt(table.capacity, 10) || 2, zone: table.zone || null,
          status: 'available', sort_order: i, qr_code_url: `https://sellio.sg/order/${slug}/${id}`,
        });
      });
    } else if (formData.singleQrLabel) {
      // Takeaway or counter only: one QR code, kept as a "table" so it can be printed again later.
      const id = formData.singleQrId || crypto.randomUUID();
      tableRows.push({
        id, tenant_id: tenant.id, name: trimmed(formData.singleQrLabel), capacity: 0, zone: null,
        status: 'available', sort_order: 0, qr_code_url: `https://sellio.sg/order/${slug}/${id}`,
      });
    }
    if (tableRows.length) {
      ({ error } = await supabase.from('tables').upsert(tableRows, { onConflict: 'id', ignoreDuplicates: true }));
      if (error) throw error;
    }
  }

  // 5. The staff role for its business type.
  const staffRole = await matchStaffRole(supabase, tenant.id, { food, tier, maxRoles });

  // 6. Done.
  ({ error } = await supabase.from('tenants').update({
    settings: { ...settings, [SETUP_DONE_KEY]: new Date().toISOString() },
  }).eq('id', tenant.id));
  if (error) throw error;

  return { slug, staffRole };
}
