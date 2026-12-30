import React, { useEffect, useState } from 'react';
import { Ban, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { useAppText } from '@/lib/appText';
import { showError } from '@/lib/plainError';
import { blockSeller, loadBlocked, unblockSeller, useBlockedSellers } from '@/lib/sellerBlocks';
import ExploreTabBar, { TAB_BAR_SPACE } from './ExploreTabBar';
import { ExploreTabHeader, ShopAvatar } from './shared';

// Me → Blocked sellers: who this person has blocked, and unblocking them.
export default function ExploreBlocked() {
  const { t, locale, textKey } = useAppText('explore');
  const { sellers } = useBlockedSellers();
  const [state, setState] = useState('loading'), [busy, setBusy] = useState(null); // loading | ready | error
  const load = () => loadBlocked({ again: true }).then(() => setState('ready'), (e) => { console.warn('Blocked sellers:', e?.message || e); setState((s) => (s === 'ready' ? s : 'error')); });
  useEffect(() => { load(); }, []);
  useEffect(() => { const previous = document.title; document.title = `${t('Blocked sellers')} · Sellio`; return () => { document.title = previous; }; }, [textKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const unblock = async (seller) => {
    setBusy(seller.tenant_id);
    try {
      await unblockSeller(seller.tenant_id);
      toast.success(t('{shop} is unblocked', { shop: seller.name }), { action: { label: t('Undo'), onClick: () => blockSeller({ id: seller.tenant_id, name: seller.name, slug: seller.slug, logo_url: seller.logo_url, type: seller.type }).catch((e) => showError(e, t('Couldn’t block the seller'), { t })) } });
    } catch (e) { showError(e, t('Couldn’t unblock the seller'), { t }); } finally { setBusy(null); }
  };
  const day = (when) => new Date(when).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <div className="min-h-screen bg-slate-50" data-testid="blocked-page">
      <ExploreTabHeader title={t('Blocked sellers')} />
      <main className="max-w-xl mx-auto px-4 pt-4" style={{ paddingBottom: TAB_BAR_SPACE }}>
        {state === 'loading' && !sellers.length && <div className="bg-white rounded-2xl border border-slate-100 p-8 flex justify-center"><Loader2 className="w-5 h-5 text-slate-400 animate-spin" aria-label={t('Loading…')} /></div>}
        {state === 'error' && !sellers.length && (
          <div className="bg-white rounded-2xl border border-slate-100 p-8 text-center">
            <p className="m-0 text-sm text-slate-600">{t('We couldn’t load this list. Check your connection and try again.')}</p>
            <button type="button" onClick={() => { setState('loading'); load(); }} className="mt-3 h-10 px-4 rounded-full border border-slate-200 text-sm font-semibold text-slate-700 inline-flex items-center gap-1.5"><RefreshCw className="w-4 h-4" aria-hidden="true" />{t('Try again')}</button>
          </div>
        )}
        {state === 'ready' && !sellers.length && (
          <div className="bg-white rounded-2xl border border-slate-100 p-8 text-center">
            <Ban className="w-8 h-8 mx-auto text-slate-300" aria-hidden="true" />
            <p className="mt-3 mb-0 text-base font-bold text-slate-900">{t('You haven’t blocked anyone')}</p>
            <p className="mt-1 mb-0 text-sm text-slate-500 [text-wrap:balance]">{t('To block a seller, tap ⋯ on one of their items.')}</p>
          </div>
        )}
        {sellers.length > 0 && (
          <section className="bg-white rounded-2xl border border-slate-100 divide-y divide-slate-100">
            {sellers.map((s) => (
              <div key={s.tenant_id} className="px-4 py-3 flex items-center gap-3">
                <ShopAvatar name={s.name} logo={s.logo_url} size={40} />
                <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold text-slate-900 truncate">{s.name}</span><span className="block text-[13px] text-slate-500 truncate">{t('Blocked on {date}', { date: day(s.blocked_at) })}</span></span>
                <button type="button" onClick={() => unblock(s)} disabled={busy === s.tenant_id} className="h-10 px-4 rounded-full border border-slate-200 text-sm font-semibold text-slate-700 inline-flex items-center gap-2 disabled:opacity-50">{busy === s.tenant_id && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}{t('Unblock')}</button>
              </div>
            ))}
          </section>
        )}
        {sellers.length > 0 && <p className="mt-3 mb-0 px-1 text-[13px] leading-[18px] text-slate-500">{t('They’re hidden from you only, and they aren’t told.')}</p>}
      </main>
      <ExploreTabBar active="me" />
    </div>
  );
}
