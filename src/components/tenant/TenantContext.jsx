import React, { createContext, useContext, useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getSupabase } from '@/lib/supabaseClient';
import { featureOn, planAllowsPermission } from '@/lib/planFeatures';
import { noteShop, N_ } from '@/lib/appText';
import { shopCountry } from '@/lib/countries';

const TenantContext = createContext(null);

export const ALL_PERMISSIONS = {
  // Dashboard — the Dashboard page itself is always visible to everyone; these
  // two just gate specific features on it (AI chat, storefront design/preview
  // access), not the page as a whole.
  'dashboard.ai_assistant': 'AI Assistant',
  'dashboard.design_store': 'Design Store',
  // Orders
  'orders.view': 'View orders',
  'orders.create': 'Create orders',
  'orders.edit': 'Edit orders',
  'orders.cancel': 'Cancel orders',
  'orders.print_chit': 'Print order chits',
  // Chats: reading and answering the shop's buyers. Its own switch since 23 Dec 2026 (Alvin: "a
  // setting for owners so that they can switch it on or off for staff"; it came with View orders
  // before), off until the owner switches it on for a role. The server checks it too
  // (app.chat_is_seller, app.chat_seller_tenants), and only those with it get chat alerts.
  'chats.view': 'Chat with buyers',
  // Products
  'products.view': 'View products',
  'products.create': 'Create products',
  'products.edit': 'Edit products',
  'products.delete': 'Delete products',
  // Categories
  'categories.view': 'View categories',
  'categories.create': 'Create categories',
  'categories.edit': 'Edit categories',
  'categories.delete': 'Delete categories',
  // Inventory
  'inventory.view': 'View inventory',
  'inventory.adjust': 'Adjust stock',
  // Tables
  'tables.view': 'View tables',
  'tables.create': 'Create tables',
  'tables.edit': 'Edit tables',
  'tables.delete': 'Delete tables',
  // Staff
  'staff.view': 'View staff',
  'staff.create': 'Create staff',
  'staff.edit': 'Edit staff',
  'staff.delete': 'Delete staff',
  // Roles
  'roles.view': 'View roles',
  'roles.create': 'Create roles',
  'roles.edit': 'Edit roles',
  'roles.delete': 'Delete roles',
  // Reports
  'reports.view': 'View reports',
  'reports.export': 'Export reports',
  // Settings
  'settings.view': 'View settings',
  'settings.edit': 'Edit settings',
  'theme.edit': 'Modify Theme',
  // Payments — view + edit only. Actual charge/refund handling lives on
  // Stripe's side, not in-app, so there's nothing here to "process" or "refund".
  'payments.view': 'View payments',
  'payments.edit': 'Modify payments',
};

const PERMISSIONS = ALL_PERMISSIONS;

// Permission groups for UI organization
export const PERMISSION_GROUPS = {
  dashboard: {
    label: 'Dashboard',
    permissions: ['dashboard.ai_assistant','dashboard.design_store'],
  },
  orders: {
    label: 'Orders',
    permissions: ['orders.view','orders.create','orders.edit','orders.cancel','orders.print_chit'],
  },
  chats: {
    label: 'Chats',
    permissions: ['chats.view'],
  },
  products: {
    label: 'Products',
    permissions: ['products.view','products.create','products.edit','products.delete'],
  },
  categories: {
    label: 'Categories',
    permissions: ['categories.view','categories.create','categories.edit','categories.delete'],
  },
  inventory: {
    label: 'Inventory',
    permissions: ['inventory.view','inventory.adjust'],
  },
  tables: {
    label: 'Tables & QR',
    permissions: ['tables.view','tables.create','tables.edit','tables.delete'],
  },
  staff: {
    label: 'Staff Management',
    permissions: ['staff.view','staff.create','staff.edit','staff.delete'],
  },
  roles: {
    label: 'Role Management',
    permissions: ['roles.view','roles.create','roles.edit','roles.delete'],
  },
  reports: {
    label: 'Reports & Analytics',
    permissions: ['reports.view','reports.export'],
  },
  settings: {
    label: 'Settings & Configuration',
    // Payments now lives here too — the Payment QR is configured from within
    // Settings, so it makes more sense as part of "can this person manage
    // Settings" rather than its own separate top-level permission group.
    permissions: ['settings.view','settings.edit','theme.edit','payments.view','payments.edit'],
  },
};

// Toggle-based permission editor metadata. Each group has a single "master"
// toggle (masterLabel) that implicitly grants its viewKeys — there's no separate
// "View X" checkbox to configure, since every sub-permission already requires
// being able to see the thing before creating/editing/deleting it. Sub-toggles
// only make sense (and only render, in the editor UI) once the master is on.
// This is purely a presentation-layer addition — it still reads/writes the same
// flat permission-key strings as PERMISSION_GROUPS above, so nothing about how
// hasPermission() checks permissions changes. The Roles editor shows masterLabel, note and the
// sub-permissions' labels (and the Dashboard's label) through its t.
export const PERMISSION_GROUP_META = {
  // No master toggle here — the Dashboard page itself is always visible to
  // everyone, so there's nothing for a master switch to represent. These two
  // are independent, always-shown toggles (empty viewKeys/subPermissions is how
  // the Roles editor UI knows to render this group without a Switch header).
  dashboard: {
    label: N_('Dashboard'),
    masterLabel: null,
    viewKeys: [],
    subPermissions: [
      { key: 'dashboard.ai_assistant', label: N_('AI Assistant') },
      { key: 'dashboard.design_store', label: N_('Design Store') },
    ],
  },
  orders: {
    label: 'Orders',
    masterLabel: N_('Manage Orders'),
    viewKeys: ['orders.view'],
    subPermissions: [
      { key: 'orders.create', label: N_('Create Orders') },
      { key: 'orders.edit', label: N_('Update Orders') },
      { key: 'orders.cancel', label: N_('Cancel Orders') },
      { key: 'orders.print_chit', label: N_('Print Order Chits') },
    ],
  },
  chats: {
    label: 'Chats',
    masterLabel: N_('Chat with Buyers'),
    // One switch: reading and replying go together (note: shown where the others say "View only").
    note: N_('Read and reply to buyers'),
    viewKeys: ['chats.view'],
    subPermissions: [],
  },
  products: {
    label: 'Products',
    masterLabel: N_('Manage Products'),
    viewKeys: ['products.view'],
    subPermissions: [
      { key: 'products.create', label: N_('Add Products') },
      { key: 'products.edit', label: N_('Update Products') },
      { key: 'products.delete', label: N_('Remove Products') },
    ],
  },
  categories: {
    label: 'Categories',
    masterLabel: N_('Manage Categories'),
    viewKeys: ['categories.view'],
    subPermissions: [
      { key: 'categories.create', label: N_('Add Categories') },
      { key: 'categories.edit', label: N_('Update Categories') },
      { key: 'categories.delete', label: N_('Remove Categories') },
    ],
  },
  inventory: {
    label: 'Inventory',
    masterLabel: N_('Manage Inventory'),
    viewKeys: ['inventory.view'],
    subPermissions: [
      { key: 'inventory.adjust', label: N_('Adjust Stock') },
    ],
  },
  tables: {
    label: 'Tables & QR',
    masterLabel: N_('Manage Tables & QR'),
    viewKeys: ['tables.view'],
    subPermissions: [
      { key: 'tables.create', label: N_('Add Tables') },
      { key: 'tables.edit', label: N_('Update Tables') },
      { key: 'tables.delete', label: N_('Remove Tables') },
    ],
  },
  staff: {
    label: 'Staff Management',
    masterLabel: N_('Manage Staff'),
    viewKeys: ['staff.view'],
    subPermissions: [
      { key: 'staff.create', label: N_('Add Staff') },
      { key: 'staff.edit', label: N_('Update Staff') },
      { key: 'staff.delete', label: N_('Remove Staff') },
    ],
  },
  roles: {
    label: 'Role Management',
    masterLabel: N_('Manage Roles'),
    viewKeys: ['roles.view'],
    subPermissions: [
      { key: 'roles.create', label: N_('Add Roles') },
      { key: 'roles.edit', label: N_('Update Roles') },
      { key: 'roles.delete', label: N_('Remove Roles') },
    ],
  },
  reports: {
    label: 'Reports & Analytics',
    masterLabel: N_('Access Reports'),
    viewKeys: ['reports.view'],
    subPermissions: [
      { key: 'reports.export', label: N_('Export Reports') },
    ],
  },
  settings: {
    label: 'Settings & Configuration',
    masterLabel: N_('Manage Settings'),
    // Payments view is bundled in here too — the Payment QR lives inside the
    // Settings page itself, so "can see Settings" naturally includes "can see
    // the payment QR that's configured there". Modify Payments is still its
    // own separate sub-toggle, same as Edit Business Settings and Modify Theme.
    viewKeys: ['settings.view', 'payments.view'],
    subPermissions: [
      { key: 'settings.edit', label: N_('Edit Business Settings') },
      { key: 'payments.edit', label: N_('Modify Payments') },
      { key: 'theme.edit', label: N_('Modify Theme') },
    ],
  },
};

// Predefined role templates
export const ROLE_TEMPLATES = {
  superadmin: {
    name: 'SuperAdmin',
    description: 'Apptelier admin with god view',
    permissions: Object.keys(PERMISSIONS),
  },
  owner: {
    name: 'Owner',
    description: 'Tenant owner with full control',
    permissions: Object.keys(PERMISSIONS),
  },
  admin: {
    name: 'Admin',
    description: 'Full control within the tenant',
    permissions: Object.keys(PERMISSIONS),
  },
  manager: {
    name: 'Manager',
    description: 'Manage products, inventory, and staff',
    permissions: [
      'staff.view', 'staff.edit',
      'products.view', 'products.create', 'products.edit',
      'categories.view', 'categories.create', 'categories.edit',
      'inventory.view', 'inventory.adjust',
      'orders.view', 'orders.create', 'orders.edit', 'orders.print_chit',
      'tables.view', 'tables.edit',
      'payments.view',
      'reports.view',
    ],
  },
  cashier: {
    name: 'Cashier',
    description: 'Process orders and payments',
    permissions: [
      'products.view',
      'categories.view',
      'orders.view', 'orders.create', 'orders.edit', 'orders.print_chit',
      'tables.view',
      'payments.view',
    ],
  },
  waiter: {
    name: 'Waiter',
    description: 'Take orders and manage tables',
    permissions: [
      'products.view',
      'categories.view',
      'orders.view', 'orders.create', 'orders.edit', 'orders.print_chit',
      'tables.view', 'tables.edit',
    ],
  },
  chef: {
    name: 'Chef',
    description: 'View and update order preparation status',
    permissions: [
      'products.view',
      'orders.view', 'orders.edit', 'orders.print_chit',
      'inventory.view',
    ],
  },
  staff: {
    name: 'Staff',
    description: 'Basic staff access',
    permissions: [
      'products.view',
      'orders.view', 'orders.create',
      'tables.view',
    ],
  },
};

// Industry-specific role visibility
// FIX: previously keyed by 'restaurant'/'cafe'/'bar'/'salon'/'other' — none of
// which ever matched tenant.industry (which is 'f&b' | 'retail' | 'service'), so
// this always silently fell back to the generic list below, even for F&B tenants
// who should see Cashier/Waiter/Chef template options too. Now keyed by the same
// canonical values as src/lib/industry.js's normalizeIndustry().
export const INDUSTRY_ROLES = {
  'f&b': ['owner', 'admin', 'manager', 'cashier', 'waiter', 'chef', 'staff'],
  retail: ['owner', 'admin', 'manager', 'cashier', 'staff'],
  service: ['owner', 'admin', 'manager', 'staff'],
};

// The database client for the signed-in person's own records (memberships, shop, role). It
// first renews an expired sign-in; when that fails just then (no connection yet, e.g. just back
// from the background), a read would go out as nobody and find nothing, so it throws instead.
async function signedInClient() {
  const supabase = await getSupabase();
  const { error } = await supabase.auth.getSession();
  if (error) throw error;
  return supabase;
}

export function TenantProvider({ children }) {
  const [currentTenantId, setCurrentTenantId] = useState(null);
  const [devRoleOverride, setDevRoleOverride] = useState(null);
  const [userPermissions, setUserPermissions] = useState([]);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);

  // Get user from Supabase auth session, then look up app_users by email
  const { data: user } = useQuery({
    queryKey: ['currentUser'],
    queryFn: async () => {
      const supabase = await getSupabase();
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (!authUser?.email) return null;
      const { data: appUsers } = await supabase
        .from('app_users')
        .select('*')
        .eq('email', authUser.email)
        .limit(1);
      return appUsers?.[0] || { email: authUser.email };
    },
  });

  // Set currentTenantId immediately from app_users row for a fast initial render —
  // don't wait for tenant_users.
  useEffect(() => {
    if (user?.tenant_id) {
      setCurrentTenantId(user.tenant_id);
    }
  }, [user?.tenant_id]);

  // Check for simulate_role — only apply for superadmin users
  useEffect(() => {
    if (!user?.email) return;
    if (user?.role !== 'admin') {
      localStorage.removeItem('simulate_role');
      setDevRoleOverride(null);
      return;
    }
    const override = localStorage.getItem('simulate_role');
    setDevRoleOverride(override || null);
  }, [user?.email, user?.role]);

  // These reads throw when they fail (no connection for a moment, e.g. just back from the
  // background) rather than answering "none": a failed read keeps what was last loaded.
  // An empty membership list means "no store" and sends the person to Account (Layout), so
  // it must only ever come from a read that worked, as the signed-in person.
  const { data: tenantUser, isLoading: tenantUserLoading } = useQuery({
    queryKey: ['tenantUser', user?.email],
    queryFn: async () => {
      const supabase = await signedInClient();
      const { data, error } = await supabase
        .from('tenant_users')
        .select('*')
        .eq('user_email', user.email)
        .eq('status', 'active')
        // Every shop they work in: an owner is in each of their outlets (10 on Professional, more
        // by arrangement), and a shop missing here would read as "not theirs" (see below).
        .limit(500);
      if (error) throw error;
      return data || [];
    },
    enabled: !!user?.email,
  });

  const { data: tenant, isLoading: tenantLoading } = useQuery({
    queryKey: ['currentTenant', currentTenantId],
    queryFn: async () => {
      const supabase = await signedInClient();
      const { data, error } = await supabase
        .from('tenants')
        .select('*')
        .eq('id', currentTenantId)
        .limit(1);
      if (error) throw error;
      return data || [];
    },
    enabled: !!currentTenantId,
  });

  // The person's membership of the shop on screen. Someone can work in several shops (a
  // business's outlets: their owner is in each), so it's that shop's row, not the first one.
  const membership = Array.isArray(tenantUser)
    ? tenantUser.find((tu) => tu.tenant_id === currentTenantId) || null
    : null;

  const { data: role } = useQuery({
    queryKey: ['userRole', membership?.role_id],
    queryFn: async () => {
      const supabase = await signedInClient();
      const { data, error } = await supabase
        .from('roles')
        .select('*')
        .eq('id', membership.role_id)
        .limit(1);
      if (error) throw error;
      return data || [];
    },
    enabled: !!membership?.role_id,
  });

  const { data: subscriptionData } = useQuery({
    queryKey: ['tenantSubscription', currentTenantId],
    queryFn: async () => {
      const supabase = await getSupabase();
      const { data } = await supabase
        .from('subscriptions')
        .select('*')
        .eq('tenant_id', currentTenantId)
        .order('created_date', { ascending: false })
        .limit(1);
      return data;
    },
    enabled: !!currentTenantId,
    refetchInterval: 60 * 1000,
  });

  const { data: tenantDirectData } = useQuery({
    queryKey: ['tenantDirect', currentTenantId],
    queryFn: async () => {
      const supabase = await getSupabase();
      const { data } = await supabase
        .from('tenants')
        .select('has_used_trial')
        .eq('id', currentTenantId)
        .maybeSingle();
      return data;
    },
    enabled: !!currentTenantId,
  });

  // The store's plan features (same query and cache as hooks/useEntitlements).
  // Until they load, a personal shop's extra features stay off and a business
  // store's stay on, as before (lib/planFeatures.js).
  const { data: entitlementsData } = useQuery({
    queryKey: ['entitlements', currentTenantId],
    queryFn: async () => {
      const supabase = await getSupabase();
      const { data, error } = await supabase.rpc('get_tenant_entitlements', { p_tenant_id: currentTenantId });
      if (error) {
        console.warn('Entitlements unavailable, using the subscription instead:', error.message);
        return null;
      }
      return data && typeof data === 'object' && data.entitlements ? data : null;
    },
    enabled: !!currentTenantId,
    refetchInterval: 60 * 1000,
    retry: false,
  });
  const sellerType = tenant?.[0]?.seller_type;
  const planAllows = (permission) => planAllowsPermission(permission, entitlementsData, sellerType);
  const canUseFeature = (key) => featureOn(key, entitlementsData, sellerType);

  useEffect(() => {
    // When simulating a role, never treat the user as superadmin
    if (devRoleOverride) {
      setIsSuperAdmin(false);
    } else if (user?.role === 'admin') {
      setIsSuperAdmin(true);
    } else {
      setIsSuperAdmin(false);
    }
  }, [user, devRoleOverride]);

  // Secondary: tenant_users is the actual source of truth for "which tenant(s)
  // can this person access" (it's what createStaffUser and onboarding write when
  // granting access) — app_users.tenant_id is just a denormalized convenience
  // field and can go stale (e.g. still pointing at a tenant that was later
  // deleted, or never synced after an invite). If the resolved tenantId isn't
  // among this person's active memberships, switch to their real one. This is
  // what caused newly-created Manager/Staff logins (or any account whose
  // app_users.tenant_id had drifted) to land on a blank, unlinked workspace
  // instead of the tenant they were actually invited to.
  useEffect(() => {
    if (!tenantUser || tenantUser.length === 0) return;
    const alreadyMatches = tenantUser.some(tu => tu.tenant_id === currentTenantId);
    if (alreadyMatches) return;
    const correctTenantId = tenantUser[0].tenant_id;
    console.warn('app_users.tenant_id was stale/mismatched for', user?.email, '— correcting to', correctTenantId);
    setCurrentTenantId(correctTenantId);
    // Best-effort self-heal so future logins don't hit the same stale-pointer issue.
    if (user?.email) {
      getSupabase().then(supabase =>
        supabase.from('app_users').update({ tenant_id: correctTenantId }).eq('email', user.email)
      );
    }
  }, [tenantUser, currentTenantId, user?.email]);

  useEffect(() => {
    // Dev simulate_role override
    if (devRoleOverride) {
      // Try ROLE_TEMPLATES first (exact key match)
      const template = ROLE_TEMPLATES[devRoleOverride];
      if (template) {
        setUserPermissions(template.permissions);
        return;
      }
      // Try case-insensitive template match (e.g. "kitchen staff")
      const templateKey = Object.keys(ROLE_TEMPLATES).find(
        k => k.toLowerCase() === devRoleOverride.toLowerCase()
      );
      if (templateKey) {
        setUserPermissions(ROLE_TEMPLATES[templateKey].permissions);
        return;
      }
      // Fall back to fetching from tenant's custom roles by name
      if (currentTenantId) {
        getSupabase().then(supabase => supabase.from('roles').select('*').eq('tenant_id', currentTenantId)).then(({ data: roles }) => {
          const matched = roles?.find(r => r.name?.toLowerCase() === devRoleOverride.toLowerCase());
          if (matched?.permissions) setUserPermissions(matched.permissions);
          else setUserPermissions([]);
        });
        return;
      }
      setUserPermissions([]);
      return;
    }

    if (membership?.is_owner) {
      setUserPermissions(Object.keys(PERMISSIONS));
    } else if (role?.[0]?.permissions) {
      setUserPermissions(role[0].permissions);
    } else {
      // Membership without an assigned role must never imply full access.
      // Owners already receive the explicit is_owner override above.
      setUserPermissions([]);
    }
  }, [role, membership, devRoleOverride, user, currentTenantId]);

  // No aliases needed anymore — 'inventory.edit' (the only other permission that
  // used to alias with 'inventory.adjust') was removed as a dead permission with
  // no code ever checking it separately. Kept as an empty object rather than
  // deleting hasPermission's reference to it, in case a genuine alias need comes
  // up again later.
  const PERMISSION_ALIASES = {};

  const hasPermission = (permission) => {
    // The store's plan comes first: a feature the plan doesn't include is off for
    // everyone, owners included (a free personal shop has no counter, staff, …).
    if (!planAllows(permission)) return false;
    const checkInList = (perms) => {
      if (!perms) return false;
      if (perms.includes('*')) return true;
      if (perms.includes(permission)) return true;
      const alias = PERMISSION_ALIASES[permission];
      if (alias && perms.includes(alias)) return true;
      return false;
    };

    // When simulating a role, ONLY check the simulated permissions — no owner/superadmin bypass
    if (devRoleOverride) {
      return checkInList(userPermissions);
    }
    if (isSuperAdmin) return true;
    if (membership?.is_owner) return true;
    return checkInList(userPermissions);
  };

  const hasAnyPermission = (permissions) => permissions.some(p => hasPermission(p));

  const switchTenant = (tenantId) => setCurrentTenantId(tenantId);

  // The owner app's language follows the shop's country unless the person picked one
  // (lib/appText.js): an Indonesian shop's team gets Bahasa Indonesia.
  const activeShop = tenant?.[0] || null;
  const activeShopCountry = activeShop ? shopCountry(activeShop).name : null;
  const activeShopId = activeShop?.id || null;
  useEffect(() => { noteShop({ id: activeShopId, country: activeShopCountry }); }, [activeShopId, activeShopCountry]);

  const value = {
    user,
    tenant: tenant?.[0] ? { ...tenant[0], has_used_trial: tenantDirectData?.has_used_trial ?? false } : null,
    tenantId: currentTenantId,
    tenantUser: membership,
    isSuperAdmin,
    // FIX: previously fell back to `!!user?.tenant_id` when tenantUser hadn't loaded
    // is_owner yet. That fallback was too broad — app_users.tenant_id is set for EVERY
    // staff member (owner, Manager, Cashier, all of them), not just the actual owner.
    // That made isOwner silently evaluate to true for any logged-in staff account,
    // which meant RequirePermission's "owners bypass all permission checks" branch fired
    // for non-owners too — e.g. a Manager with products.create/edit/delete explicitly
    // removed could still see and use the Download/Upload/Scan/Add buttons, since
    // RequirePermission short-circuited on isOwner before ever checking the actual
    // permission. hasPermission() itself never had this bug (it reads tenantUser's real
    // is_owner flag directly), which is why permission checks done inline in click
    // handlers worked correctly while RequirePermission-wrapped buttons didn't — now
    // both use the same, correct source of truth.
    isOwner: devRoleOverride
      ? devRoleOverride === 'owner'
      : (membership?.is_owner || false),
    permissions: userPermissions,
    hasPermission,
    hasAnyPermission,
    planAllows,
    canUseFeature,
    // Signed in, but no active store membership (known once memberships load).
    noStore: !!user?.email && Array.isArray(tenantUser) && tenantUser.length === 0,
    switchTenant,
    isLoading: tenantUserLoading || tenantLoading,
    subscription: subscriptionData?.[0] || null,
  };

  return (
    <TenantContext.Provider value={value}>
      {typeof children === 'function' ? children(value) : children}
    </TenantContext.Provider>
  );
}

export function useTenant() {
  const context = useContext(TenantContext);
  if (!context) {
    throw new Error('useTenant must be used within a TenantProvider');
  }
  return context;
}

export default TenantContext;