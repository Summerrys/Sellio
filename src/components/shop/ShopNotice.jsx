import React from 'react';
import { EyeOff, PauseCircle } from 'lucide-react';
import { useAppText } from '@/lib/appText';
import { useShopNotice } from '@/lib/shopNotice';

// Across the top of a shop's own pages while Sellio has it paused, or is checking one of its items.
export default function ShopNotice({ tenantId, className = '' }) {
  const { t } = useAppText('shop');
  const notice = useShopNotice(tenantId);
  if (!notice) return null;
  const { paused, items = [] } = notice, Icon = paused ? PauseCircle : EyeOff;
  return (
    <section className={`rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 ${className}`} data-testid="shop-notice">
      <div className="flex gap-3">
        <span className="mt-0.5 w-9 h-9 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center flex-shrink-0"><Icon className="w-5 h-5" aria-hidden="true" /></span>
        <div className="min-w-0">
          <p className="m-0 text-[15px] leading-5 font-semibold text-amber-950">{paused ? t('Sellio has paused your shop') : t('Sellio is checking an item')}</p>
          {paused?.note && <p className="m-0 mt-1 text-[13.5px] leading-[19px] text-amber-950 break-words">{paused.note}</p>}
          <p className="m-0 mt-1 text-[13px] leading-[18px] text-amber-900 break-words">
            {paused ? t('Shoppers can’t see your shop or order from it for now. Your items and orders are kept.')
              : t('“{item}” is hidden from shoppers until we’ve looked at it. The rest of your shop is open.', { item: items.map((i) => i.name).join('”, “') })}
          </p>
          <p className="m-0 mt-1.5 text-[13px] leading-[18px] text-amber-900">{t('Questions?')} <a href="mailto:hello@sellio.sg" className="font-semibold underline underline-offset-2">hello@sellio.sg</a></p>
        </div>
      </div>
    </section>
  );
}
