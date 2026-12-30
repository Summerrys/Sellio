import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, ClipboardList, RefreshCw, Tag } from 'lucide-react';
import { getSupabase } from '@/lib/supabaseClient';
import { useAppUser } from '@/lib/AppUserContext';
import { rememberReturnPath } from '@/lib/authNavigation';
import { useTenant } from '@/components/tenant/TenantContext';
import Products from '@/pages/Products';
import ExploreTabBar, { TAB_BAR_SPACE } from './ExploreTabBar';
import ShopBell from './ShopBell';
import { BRAND_GRADIENT, ExploreTabHeader, ItemImage, formatPrice, listingUrl, timeAgo } from './shared';
import ShopNotice from '@/components/shop/ShopNotice';
import LoadingShapes from '@/components/ui-custom/LoadingShapes';
import { useAppText } from '@/lib/appText';

// A seller's own items: Explore → Listings, and the Listings tab of a free shop. The
// seller manages them here (the Manage listings tools); someone without access to the
// shop's listings (or still signing in) sees the plain list below.

function Prompt({ title, text, children }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-100 p-6 text-center">
      <span className="mx-auto w-12 h-12 rounded-full flex items-center justify-center text-white" style={{ background: BRAND_GRADIENT }}>
        <Tag className="w-6 h-6" />
      </span>
      <p className="mt-3 text-base font-bold text-slate-900">{title}</p>
      <p className="mt-1 text-sm text-slate-500">{text}</p>
      <div className="mt-4 flex justify-center gap-2">{children}</div>
    </div>
  );
}

// Orders sit at the top of Listings (they used to have their own tab).
export function OrdersButton() {
  const { t } = useAppText('explore');
  return (
    <Link to="/Orders" className="h-9 px-3 rounded-full border border-slate-200 bg-white text-sm font-semibold text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50">
      <ClipboardList className="w-4 h-4" />{' '}{t('Orders')}
    </Link>
  );
}

function ListingsSkeleton() {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3" aria-hidden="true">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="bg-white rounded-2xl border border-slate-100 overflow-hidden animate-pulse">
          <div className="aspect-square bg-slate-200" />
          <div className="p-2.5 space-y-2"><div className="h-3 rounded bg-slate-200" /><div className="h-3 w-12 rounded bg-slate-200" /></div>
        </div>
      ))}
    </div>
  );
}

export function MyListingsContent({ tenantId, signedIn, returnPath }) {
  const { t } = useAppText('explore');
  const [state, setState] = useState({ status: 'loading', rows: [], currency: 'SGD' });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!tenantId) return undefined;
    let cancelled = false;
    setState((s) => ({ ...s, status: 'loading' }));
    (async () => {
      const supabase = await getSupabase();
      const [products, tenant] = await Promise.all([
        supabase
          .from('products')
          .select('id, name, price, compare_at_price, image_url, is_active, track_inventory, stock_quantity, created_date')
          .eq('tenant_id', tenantId)
          .order('created_date', { ascending: false })
          .order('id', { ascending: true })
          .limit(100),
        supabase.from('tenants').select('currency').eq('id', tenantId).maybeSingle(),
      ]);
      if (products.error) throw products.error;
      if (!cancelled) setState({ status: 'ready', rows: products.data || [], currency: tenant.data?.currency || 'SGD' });
    })().catch((err) => {
      console.warn('My listings failed:', err);
      if (!cancelled) setState((s) => ({ ...s, status: 'error' }));
    });
    return () => { cancelled = true; };
  }, [tenantId, reloadKey]);

  if (!signedIn) {
    return (
      <Prompt title={t('Sell on Sellio')} text={t('Log in to see your listings, or open a free shop in a minute.')}>
        <Link to="/Auth" onClick={() => rememberReturnPath(returnPath)} className="h-10 px-4 rounded-full border border-slate-200 text-sm font-semibold text-slate-700 inline-flex items-center">{t('Log in')}</Link>
        <Link to="/join" className="h-10 px-4 rounded-full text-sm font-semibold text-white inline-flex items-center" style={{ background: BRAND_GRADIENT }}>{t('Start selling')}</Link>
      </Prompt>
    );
  }
  if (!tenantId) {
    return (
      <Prompt title={t('No shop yet')} text={t('Open a free shop to list your first item.')}>
        <Link to="/join" className="h-10 px-4 rounded-full text-sm font-semibold text-white inline-flex items-center" style={{ background: BRAND_GRADIENT }}>{t('Start selling')}</Link>
      </Prompt>
    );
  }
  if (state.status === 'loading') return <LoadingShapes label={t('Loading your listings')} t={t}><ListingsSkeleton /></LoadingShapes>;
  if (state.status === 'error') {
    return (
      <div className="bg-white rounded-2xl border border-slate-100 p-8 text-center">
        <p className="text-sm text-slate-600">{t('We couldn\'t load your listings just now.')}</p>
        <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="mt-3 h-9 px-4 rounded-full border border-slate-200 text-sm font-semibold text-slate-700 inline-flex items-center gap-1.5">
          <RefreshCw className="w-4 h-4" />{' '}{t('Try again')}
        </button>
      </div>
    );
  }
  if (!state.rows.length) {
    return (
      <Prompt title={t('Nothing listed yet')} text={t('Add a photo, a name and a price. It shows on Explore straight away.')}>
        <Link to="/Products?new=1" className="h-10 px-4 rounded-full text-sm font-semibold text-white inline-flex items-center gap-1.5" style={{ background: BRAND_GRADIENT }}>
          <Plus className="w-4 h-4" />{' '}{t('Add a listing')}
        </Link>
      </Prompt>
    );
  }
  return (
    <>
      <p className="text-sm text-slate-500 mb-3">{state.rows.length === 1 ? t('1 listing') : t('{count} listings', { count: state.rows.length })}</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {state.rows.map((p) => {
          const hidden = p.is_active === false;
          const soldOut = p.track_inventory && p.stock_quantity === 0;
          return (
            <Link key={p.id} to={listingUrl(p.id)} className="block bg-white rounded-2xl overflow-hidden border border-slate-100 hover:shadow-md transition-shadow">
              <div className="relative aspect-square">
                <ItemImage src={p.image_url} name={p.name} className={`w-full h-full text-4xl ${hidden ? 'opacity-50' : ''}`} />
                {(hidden || soldOut) && (
                  <span className="absolute top-2 left-2 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/95 text-slate-700 shadow-sm">
                    {hidden ? t('Hidden') : t('Sold out')}
                  </span>
                )}
              </div>
              <div className="px-2.5 pt-2 pb-3">
                <p className="text-sm text-slate-800 leading-snug line-clamp-2 min-h-[2.5rem]">{p.name}</p>
                <p className="mt-1 text-sm font-bold text-slate-900">{formatPrice(p.price, state.currency)}</p>
                <p className="text-[11px] text-slate-400">{timeAgo(p.created_date, t)}</p>
              </div>
            </Link>
          );
        })}
      </div>
    </>
  );
}

export default function ExploreListings() {
  const { t, textKey } = useAppText('explore');
  const { appUser } = useAppUser() || {};
  const tenantId = appUser?.tenant_id || null;
  const { user, tenantUser, tenantId: shopId, noStore, isOwner, hasPermission } = useTenant();
  // The shop's workspace details (who you are there, your role) load just after the page.
  const shopLoading = !!tenantId && !noStore && (user === undefined || (!!user && (!tenantUser || !shopId)));
  const canManage = !!tenantId && !!shopId && !noStore && (isOwner || hasPermission('products.view'));

  useEffect(() => {
    const previous = document.title;
    document.title = `${t('My listings')} · Sellio`;
    return () => { document.title = previous; };
  }, [textKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="min-h-screen bg-slate-50">
      <ExploreTabHeader title={t('My listings')} shopMenu right={tenantId ? <><OrdersButton /><ShopBell /></> : null} />
      <main className="max-w-6xl mx-auto px-4 pt-4" style={{ paddingBottom: TAB_BAR_SPACE }}>
        <ShopNotice tenantId={canManage ? shopId : null} className="mb-3" />
        {canManage ? <Products embedded />
          : shopLoading ? <ListingsSkeleton />
            : <MyListingsContent tenantId={tenantId} signedIn={!!appUser} returnPath="/explore/listings" />}
      </main>
      <ExploreTabBar active="listings" />
    </div>
  );
}
