// The plan window for a business with outlets (Alvin, 11 Dec 2026): an extra outlet's plan is its
// main outlet's, so it points there; a main with outlets changes its plan with us for now, so the
// outlets move with it (a checkout would start a plan without them).
import React, { useState } from 'react';
import { Loader2, MessageCircle, Store } from 'lucide-react';
import { toast } from 'sonner';
import { useAppText } from '@/lib/appText';
import { outsideLinkProps } from '@/lib/nativeApp';
import { MULTI_OUTLET_URL } from '@/lib/plans';
import { outletLabel, useSwitchOutlet } from '@/lib/outlets';

// Which case a shop is in: 'outlet' (an extra outlet), 'main' (a main with outlets), or null.
export function outletPlanCase(shop, info) {
  if (shop?.main_tenant_id) return 'outlet';
  if ((Number(info?.count) || 0) > 1) return 'main';
  return null;
}

export default function OutletPlanNote({ shop, info, className = '' }) {
  const { t } = useAppText();
  const switchOutlet = useSwitchOutlet();
  const [switching, setSwitching] = useState(false);
  const which = outletPlanCase(shop, info);
  if (!which) return null;
  const main = info?.outlets?.find((o) => o.main) || null;
  const mainName = main ? outletLabel(main, t) : (info?.mainName || t('Main outlet'));

  if (which === 'outlet') {
    const go = async () => {
      if (!main?.id || switching) return;
      setSwitching(true);
      try {
        await switchOutlet(main.id);
      } catch (error) {
        console.warn('Outlet switch failed:', error);
        toast.error(t('Could not switch outlets. Please try again.'));
        setSwitching(false);
      }
    };
    return (
      <div data-testid="outlet-plan-note" className={className}>
        <p className="text-[14px] leading-snug text-slate-700">
          {t('This outlet is on your main outlet’s plan ({name}). Its plan and bill are managed there.', { name: mainName })}
        </p>
        {main?.id && (
          <button type="button" onClick={go} disabled={switching} data-testid="outlet-plan-switch"
            className="mt-3 h-11 px-4 rounded-xl text-sm font-bold text-white inline-flex items-center gap-2 disabled:opacity-60"
            style={{ background: 'linear-gradient(135deg, #fb923c, #e0449a 55%, #8b2fc9)' }}>
            {switching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Store className="w-4 h-4" />}
            {t('Switch to {name}', { name: mainName })}
          </button>
        )}
      </div>
    );
  }

  return (
    <div data-testid="outlet-plan-note" className={className}>
      <p className="text-[14px] leading-snug text-slate-700">
        {t('Your plan covers {count} outlets. To change it, talk to us on WhatsApp, so your outlets move with it.', { count: info.count })}
      </p>
      <a {...outsideLinkProps(MULTI_OUTLET_URL)} data-testid="outlet-plan-whatsapp"
        className="mt-3 h-11 px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 inline-flex items-center gap-2">
        <MessageCircle className="w-4 h-4" />{t('Talk to us on WhatsApp')}
      </a>
    </div>
  );
}
