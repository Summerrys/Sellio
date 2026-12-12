// The outlet switch in the shop card (Alvin, 11 Dec 2026; as the mockups he approved that day):
// which outlet is on screen, the business's other outlets, and adding one. Shown to a business
// with outlets, and to one that may add one (lib/outlets.js showsOutlets).
import React, { useEffect, useId, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Info, Loader2, MapPin, MessageCircle, Plus, Store, X } from 'lucide-react';
import { toast } from 'sonner';
import BottomSheet from '@/components/explore/BottomSheet';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTenant } from '@/components/tenant/TenantContext';
import { useAppText } from '@/lib/appText';
import { outsideLinkProps } from '@/lib/nativeApp';
import { MULTI_OUTLET_URL, plansFor } from '@/lib/plans';
import { usePlanRegion } from '@/lib/usePlanRegion';
import {
  OUTLETS_KEY, addOutlet, newRequestId, outletError, outletLabel, previewOutlet, sgd, showsOutlets,
  useOutlets, useSwitchOutlet,
} from '@/lib/outlets';

export const BRAND = 'linear-gradient(135deg, #fb923c, #e0449a 55%, #8b2fc9)';
export const PICKED = '#8b2fc9';
const DAY_MS = 24 * 60 * 60 * 1000;

function CloseButton({ onClick, label }) {
  return (
    <button type="button" onClick={onClick} aria-label={label}
      className="absolute right-0 top-0 w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center">
      <X className="w-4 h-4" />
    </button>
  );
}

// The extra outlet price for the business's plan (lib/plans.js), monthly or yearly.
function extraPrice(plans, planKey, cycle) {
  const plan = plans.find((p) => p.key === planKey);
  const extra = plan?.outlets?.extra;
  return extra ? (cycle === 'yearly' ? extra.yearly : extra.monthly) : null;
}

function UpsellBox({ info, plans, onSeePlans, t }) {
  const growth = plans.find((p) => p.key === 'growth');
  const pro = plans.find((p) => p.key === 'pro');
  const planName = plans.find((p) => p.key === info.plan)?.name || '';
  const multi = (Number(info.count) || 0) > 1;
  let title;
  let body;
  if (info.plan === 'growth' || info.plan === 'pro') {
    title = t('{plan} includes up to {max} outlets', { plan: planName, max: info.max });
    body = info.plan === 'growth'
      ? t('Move to Professional for up to 10, at {price} a month for each extra outlet.', { price: sgd(pro?.outlets?.extra?.monthly) })
      : t('For more outlets, talk to us on WhatsApp.');
  } else {
    title = t('More outlets come with Growth and Professional');
    body = t('Growth: up to 3 outlets, {growth} a month for each extra one. Professional: up to 10, {pro} a month for each extra one.', {
      growth: sgd(growth?.outlets?.extra?.monthly), pro: sgd(pro?.outlets?.extra?.monthly),
    });
  }
  // A business with outlets changes its plan with us for now (its outlets move with it).
  const byWhatsApp = multi || info.plan === 'pro' || !onSeePlans;
  return (
    <div className="mt-3 rounded-[14px] px-3.5 py-3" style={{ background: '#faf5ff', border: '1.5px solid #e9d5ff' }} data-testid="outlets-upgrade">
      <p className="text-[13px] font-bold text-slate-900">{title}</p>
      <p className="mt-0.5 text-[12px] leading-snug text-slate-600">{body}</p>
      {byWhatsApp ? (
        <a {...outsideLinkProps(MULTI_OUTLET_URL)} data-testid="outlets-whatsapp"
          className="mt-2.5 h-9 px-3.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 inline-flex items-center gap-1.5">
          <MessageCircle className="w-4 h-4" />{t('Talk to us on WhatsApp')}
        </a>
      ) : (
        <button type="button" onClick={onSeePlans} className="mt-2.5 h-9 px-3.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700">
          {t('See plans')}
        </button>
      )}
    </div>
  );
}

export function OutletsSheet({ open, onClose, info, tenantId, onAdd, onSeePlans }) {
  const { t } = useAppText();
  const titleId = useId();
  const switchOutlet = useSwitchOutlet();
  const region = usePlanRegion(info ? { country: info.country } : null);
  const plans = plansFor(region);
  const [switching, setSwitching] = useState(null);
  if (!info) return null;
  const planName = plans.find((p) => p.key === info.plan)?.name || '';
  const price = extraPrice(plans, info.plan, info.cycle);
  const go = async (id) => {
    if (switching) return;
    setSwitching(id);
    try {
      await switchOutlet(id);
    } catch (error) {
      console.warn('Outlet switch failed:', error);
      toast.error(t('Could not switch outlets. Please try again.'));
      setSwitching(null);
    }
  };
  return (
    <BottomSheet open={open} onClose={onClose} labelledBy={titleId}>
      <div className="relative pt-1" data-testid="outlets-sheet">
        <CloseButton onClick={onClose} label={t('Close')} />
        <h2 id={titleId} className="pr-10 text-xl font-extrabold tracking-tight text-slate-900">{t('Your outlets')}</h2>
        <p className="mt-1 pr-6 text-[13px] leading-snug text-slate-500">{t('{name} · one login, one bill', { name: info.mainName })}</p>
        <div className="mt-4 space-y-2" role="list" aria-label={t('Outlets')}>
          {info.outlets.map((outlet) => {
            const here = outlet.id === tenantId;
            return (
              <button key={outlet.id} type="button" role="listitem" data-outlet={outlet.id} aria-current={here ? 'true' : undefined}
                onClick={() => (here ? onClose() : go(outlet.id))} disabled={!!switching}
                className="w-full flex items-center gap-3 rounded-[14px] bg-white px-3 py-2.5 text-left"
                style={{ border: here ? `2px solid ${PICKED}` : '1.5px solid #e2e8f0', background: here ? '#faf5ff' : '#fff', padding: here ? '9.5px 11.5px' : undefined }}>
                <span className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: here ? '#f3e8ff' : '#f1f5f9' }}>
                  <Store className="w-[18px] h-[18px]" style={{ color: here ? PICKED : '#64748b' }} />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[14px] font-bold text-slate-900 truncate">{outletLabel(outlet, t)}</span>
                  {outlet.address && <span className="block text-[11.5px] leading-snug text-slate-500 truncate">{outlet.address}</span>}
                </span>
                {here
                  ? <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-green-100 text-green-700">{t('You’re here')}</span>
                  : switching === outlet.id
                    ? <Loader2 className="w-4 h-4 animate-spin" style={{ color: PICKED }} />
                    : <span className="text-[12px] font-bold" style={{ color: PICKED }}>{t('Switch')}</span>}
              </button>
            );
          })}
        </div>
        {info.isOwner && (info.canAdd ? (
          <button type="button" onClick={onAdd} data-testid="add-outlet"
            className="mt-3 w-full flex items-center gap-3 rounded-[14px] px-3 py-3 text-left"
            style={{ border: `1.5px dashed ${PICKED}`, background: '#fff' }}>
            <span className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: BRAND }}>
              <Plus className="w-[18px] h-[18px] text-white" />
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-[14px] font-bold" style={{ color: PICKED }}>{t('Add outlet')}</span>
              <span className="block text-[11.5px] leading-snug text-slate-500">
                {info.max
                  ? t('{plan}: up to {max} outlets · {count} of {max} used', { plan: planName, max: info.max, count: info.count })
                  : t('{plan} · {count} outlets', { plan: planName, count: info.count })}
              </span>
            </span>
            {price != null && (
              <span className="text-[13px] font-extrabold text-slate-900">
                {sgd(price)}<span className="text-[10.5px] font-semibold text-slate-400">{info.cycle === 'yearly' ? t('/yr') : t('/mo')}</span>
              </span>
            )}
          </button>
        ) : (
          <UpsellBox info={info} plans={plans} onSeePlans={onSeePlans} t={t} />
        ))}
        <p className="mt-3 text-[11.5px] leading-snug text-slate-500">
          {t('Each outlet has its own menu, stock, tables, kitchen display and orders.')}
        </p>
      </div>
    </BottomSheet>
  );
}

export function AddOutletSheet({ open, onClose, info, tenantId, currentLabel }) {
  const { t } = useAppText();
  const titleId = useId();
  const queryClient = useQueryClient();
  const switchOutlet = useSwitchOutlet();
  const region = usePlanRegion(info ? { country: info.country } : null);
  const plans = plansFor(region);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [menu, setMenu] = useState('copy');
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [requestId, setRequestId] = useState(newRequestId);

  // Each time it opens: the price from Stripe, and a fresh form.
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setPreview(null);
    setPreviewError('');
    setError('');
    previewOutlet(tenantId)
      .then((data) => { if (!cancelled) setPreview(data); })
      .catch((failure) => { if (!cancelled) setPreviewError(outletError(failure)); });
    return () => { cancelled = true; };
  }, [open, tenantId]);

  const planName = plans.find((p) => p.key === (preview?.tier || info?.plan))?.name || '';
  const trimmed = name.trim();
  const renews = preview?.renewsAt ? new Date(preview.renewsAt) : null;
  const renewText = renews ? renews.toLocaleDateString('en-SG', { day: 'numeric', month: 'short' }) : '';
  const daysLeft = renews ? Math.max(1, Math.ceil((renews.getTime() - Date.now()) / DAY_MS)) : null;
  const perCycle = preview?.cycle === 'yearly' ? t('/year') : t('/month');
  const listed = preview ? (Number(preview.planPrice) || 0) + (Number(preview.extraOutlets) || 0) * (Number(preview.extraPrice) || 0) : 0;
  const discounted = preview && preview.nextBill != null && preview.nextBill < listed - 0.005;

  const submit = async () => {
    if (busy || !trimmed || !preview) return;
    setBusy(true);
    setError('');
    try {
      const result = await addOutlet({
        tenantId, name: trimmed, address: address.trim(), copyMenuFrom: menu === 'copy' ? tenantId : null, requestId,
      });
      const outlet = result?.outlet;
      setRequestId(newRequestId());
      setName('');
      setAddress('');
      queryClient.invalidateQueries({ queryKey: [OUTLETS_KEY] });
      onClose();
      toast.success(t('{name} is added.', { name: outlet?.outletName || trimmed }), {
        description: result?.charged > 0 ? t('{amount} was charged to the card on your plan.', { amount: sgd(result.charged) }) : undefined,
        action: outlet?.id ? { label: t('Switch'), onClick: () => switchOutlet(outlet.id).catch(() => {}) } : undefined,
        duration: 10000,
      });
    } catch (failure) {
      setError(outletError(failure, t));
      // Refused for sure (nothing charged, nothing made): the next press is a new request, so
      // Stripe doesn't answer it with this one's refusal. Unsure (no answer): the next press
      // repeats this one, which never charges or adds twice.
      if (!['offline', 'failed'].includes(failure?.code)) setRequestId(newRequestId());
    } finally {
      setBusy(false);
    }
  };

  const today = preview?.trial ? 0 : Number(preview?.today) || 0;
  const cta = !trimmed
    ? t('Add outlet')
    : today > 0
      ? t('Add {name} · {amount} today', { name: trimmed, amount: sgd(today) })
      : t('Add {name}', { name: trimmed });
  const footer = (
    <>
      {error && <p role="alert" data-testid="add-outlet-error" className="mb-2 text-center text-[12.5px] font-semibold text-red-600">{error}</p>}
      <button type="button" onClick={submit} disabled={busy || !trimmed || !preview} data-testid="add-outlet-submit"
        className="w-full h-12 rounded-[13px] text-[15px] font-extrabold text-white inline-flex items-center justify-center gap-2 disabled:opacity-60"
        style={{ background: BRAND }}>
        {busy && <Loader2 className="w-4 h-4 animate-spin" />}{cta}
      </button>
      <p className="mt-2 text-center text-[11.5px] leading-snug text-slate-400">
        {t('Charged to the card on your plan. Remove an outlet anytime in Settings › Outlets.')}
      </p>
    </>
  );

  return (
    <BottomSheet open={open} onClose={busy ? () => {} : onClose} labelledBy={titleId} footer={footer}>
      <div className="relative pt-1" data-testid="add-outlet-sheet">
        <CloseButton onClick={busy ? () => {} : onClose} label={t('Close')} />
        <h2 id={titleId} className="pr-10 text-xl font-extrabold tracking-tight text-slate-900">{t('Add an outlet')}</h2>
        <p className="mt-1 pr-6 text-[13px] leading-snug text-slate-500">{[info?.mainName, planName].filter(Boolean).join(' · ')}</p>
        <div className="mt-4 space-y-3.5">
          <div>
            <Label htmlFor={`${titleId}-name`}>{t('Outlet name *')}</Label>
            <Input id={`${titleId}-name`} value={name} maxLength={60} onChange={(e) => setName(e.target.value)}
              placeholder={t('The area or mall it’s in')} className="mt-1.5" data-testid="outlet-name" />
          </div>
          <div>
            <Label htmlFor={`${titleId}-address`}>{t('Address')}</Label>
            <Input id={`${titleId}-address`} value={address} maxLength={300} onChange={(e) => setAddress(e.target.value)}
              placeholder={t('Street, unit and postcode')} className="mt-1.5" data-testid="outlet-address" />
            <p className="text-xs text-slate-500 mt-1.5">{t('Buyers see it on this outlet’s store page.')}</p>
          </div>
          <div>
            <Label>{t('Menu')}</Label>
            <div className="mt-1.5 space-y-2" role="radiogroup" aria-label={t('Menu')}>
              {[
                ['copy', t('Copy {name}’s menu', { name: currentLabel }), t('Items, prices, options and categories. Change them anytime.')],
                ['empty', t('Start with an empty menu'), t('Add items yourself or scan a menu.')],
              ].map(([key, title, sub]) => {
                const on = menu === key;
                return (
                  <button key={key} type="button" role="radio" aria-checked={on} data-menu={key} onClick={() => setMenu(key)}
                    className="w-full flex items-start gap-3 rounded-[14px] bg-white px-3 py-2.5 text-left"
                    style={{ border: on ? `2px solid ${PICKED}` : '1.5px solid #e2e8f0', background: on ? '#faf5ff' : '#fff', padding: on ? '9.5px 11.5px' : undefined }}>
                    <span aria-hidden="true" className="mt-0.5 w-[18px] h-[18px] rounded-full flex-shrink-0 flex items-center justify-center" style={{ border: `2px solid ${on ? PICKED : '#cbd5e1'}` }}>
                      {on && <span className="w-2 h-2 rounded-full" style={{ background: PICKED }} />}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[14px] font-bold text-slate-900">{title}</span>
                      <span className="block text-[11.5px] leading-snug text-slate-500">{sub}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          {menu === 'copy' && (
            <p className="flex items-start gap-1.5 text-[12px] leading-snug text-slate-500" data-testid="outlet-stock-note">
              <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />{t('Stock starts at 0 here: items that track stock show sold out until you count them in Inventory.')}
            </p>
          )}
          <p className="flex items-start gap-1.5 text-[12px] leading-snug text-slate-500">
            <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />{t('Staff, tables and printers are set up in each outlet’s Settings.')}
          </p>
          <div className="rounded-[14px] bg-slate-50 border border-slate-200 px-3.5 py-3 space-y-1.5" data-testid="outlet-price">
            {!preview && !previewError && (
              <p className="flex items-center gap-2 text-[13px] text-slate-500"><Loader2 className="w-4 h-4 animate-spin" />{t('Working out the price…')}</p>
            )}
            {previewError && <p className="text-[13px] text-red-600">{previewError}</p>}
            {preview && (
              <>
                <div className="flex justify-between gap-3 text-[13px]">
                  <span className="text-slate-600">{t('Extra outlet on {plan}', { plan: planName })}</span>
                  <span className="font-bold text-slate-900">{sgd(preview.extraPrice)}{perCycle}</span>
                </div>
                <div className="flex justify-between gap-3 text-[13px]">
                  <span className="text-slate-600">
                    {preview.trial
                      ? t('Today: nothing, in your free trial to {date}', { date: renewText })
                      : daysLeft === 1
                        ? t('Today, for the last day to {date}', { date: renewText })
                        : t('Today, for the {days} days to {date}', { days: daysLeft, date: renewText })}
                  </span>
                  <span className="font-bold text-slate-900" data-testid="outlet-price-today">{sgd(today)}</span>
                </div>
                <div className="h-px bg-slate-200 my-1" />
                <div className="flex justify-between gap-3 text-[13px]">
                  <span className="font-semibold text-slate-900">{t('Your bill from {date}', { date: renewText })}</span>
                  <span className="font-extrabold text-slate-900" data-testid="outlet-price-next">{sgd(preview.nextBill)}{perCycle}</span>
                </div>
                <p className="text-[11px] leading-snug text-slate-500">
                  {Number(preview.extraOutlets) === 1
                    ? t('{plan} {planPrice} + 1 extra outlet × {price}', { plan: planName, planPrice: sgd(preview.planPrice), price: sgd(preview.extraPrice) })
                    : t('{plan} {planPrice} + {count} extra outlets × {price}', {
                      plan: planName, planPrice: sgd(preview.planPrice), count: preview.extraOutlets, price: sgd(preview.extraPrice),
                    })}
                  {discounted ? ` ${t('(after your discount)')}` : ''}
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </BottomSheet>
  );
}

export default function OutletSwitch({ tenant, onSeePlans }) {
  const { t } = useAppText();
  const { tenantId } = useTenant();
  const business = !!tenant && tenant.seller_type !== 'individual';
  const { data: info } = useOutlets(tenantId, business);
  const [sheet, setSheet] = useState(null);
  const current = useMemo(() => info?.outlets?.find((o) => o.id === tenantId)
    || { id: tenantId, outletName: tenant?.outlet_name || tenant?.settings?.branch_name || null, main: !tenant?.main_tenant_id },
  [info, tenantId, tenant]);
  if (!business || !showsOutlets(info)) return null;
  const label = outletLabel(current, t);
  const count = Number(info.count) || 1;
  return (
    <>
      <button type="button" data-testid="outlet-switch" onClick={() => setSheet('outlets')}
        className="w-full mb-1.5 flex items-center gap-1.5 rounded-lg bg-white/20 hover:bg-white/30 px-2 py-1.5 text-left transition-colors">
        <MapPin className="w-3.5 h-3.5 text-white flex-shrink-0" />
        <span className="flex-1 min-w-0 truncate text-[12px] font-semibold text-white">{label}</span>
        {count > 1 && <span className="text-[10.5px] font-semibold text-white/85">{t('{count} outlets', { count })}</span>}
        <ChevronDown className="w-3.5 h-3.5 text-white flex-shrink-0" />
      </button>
      <OutletsSheet open={sheet === 'outlets'} onClose={() => setSheet(null)} info={info} tenantId={tenantId}
        onAdd={() => setSheet('add')} onSeePlans={onSeePlans ? () => { setSheet(null); onSeePlans(); } : null} />
      <AddOutletSheet open={sheet === 'add'} onClose={() => setSheet(null)} info={info} tenantId={tenantId} currentLabel={label} />
    </>
  );
}
