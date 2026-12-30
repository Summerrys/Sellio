import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Ban, Loader2 } from 'lucide-react';
import { englishText } from '@/lib/appText';
import { showError } from '@/lib/plainError';
import { unblockSeller } from '@/lib/sellerBlocks';
import { BRAND_GRADIENT } from './shared';

// In place of an item or a shop's page whose seller this person has blocked: just now (SellerSheet.jsx), or before, when they
// open it by its link. t: the t of the page that shows it.
export default function BlockedSeller({ shop, onBack, onUnblocked, t = englishText }) {
  const [busy, setBusy] = useState(false);
  const unblock = async () => {
    setBusy(true);
    try { await unblockSeller(shop.id); onUnblocked?.(); } catch (e) { showError(e, t('Couldn’t unblock the seller'), { t }); setBusy(false); }
  };
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col" data-testid="blocked-seller">
      <div className="bg-white border-b border-slate-100" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
        <div className="max-w-2xl mx-auto h-14 px-3 flex items-center">
          {onBack && <button type="button" onClick={onBack} aria-label={t('Back')} className="w-10 h-10 rounded-full flex items-center justify-center text-slate-900"><ArrowLeft className="w-5 h-5" aria-hidden="true" /></button>}
        </div>
      </div>
      <div className="flex-1 flex flex-col items-center justify-center text-center px-6 pb-16">
        <span className="w-14 h-14 rounded-full bg-slate-200 text-slate-600 flex items-center justify-center"><Ban className="w-7 h-7" aria-hidden="true" /></span>
        <p className="mt-3 mb-0 text-base font-semibold text-slate-900">{t('You blocked {shop}', { shop: shop.name })}</p>
        <p className="mt-1 mb-0 max-w-xs text-sm leading-5 text-slate-600 [text-wrap:balance]">{t('Their shop, items and chats are hidden from you.')}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={unblock} disabled={busy} className="h-11 px-5 rounded-full border border-slate-200 bg-white text-sm font-semibold text-slate-700 inline-flex items-center gap-2 disabled:opacity-50" data-testid="unblock">{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}{t('Unblock')}</button>
          <Link to="/explore" replace className="h-11 px-5 rounded-full text-sm font-semibold text-white inline-flex items-center" style={{ background: BRAND_GRADIENT }}>{t('Browse Explore')}</Link>
        </div>
      </div>
    </div>
  );
}
