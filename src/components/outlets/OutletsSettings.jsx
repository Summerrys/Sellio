// Settings › Outlets (Alvin, 11 Dec 2026): the owner renames an outlet, changes its address, or
// removes an extra outlet (remove-outlet: off the bill with credit for the unused days, then
// closed; nothing is deleted). The main outlet holds the plan and isn't removed.
import React, { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2, MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useTenant } from '@/components/tenant/TenantContext';
import { getSupabase } from '@/lib/supabaseClient';
import { useAppText } from '@/lib/appText';
import { plansFor } from '@/lib/plans';
import { usePlanRegion } from '@/lib/usePlanRegion';
import { OUTLETS_KEY, outletError, outletLabel, removeOutlet, sgd, showsOutlets, useOutlets, useSwitchOutlet } from '@/lib/outlets';
import { SHOP } from './shopColour';

function OutletRow({ outlet, here, price, cycle, onSaved, onRemove, t }) {
  const [name, setName] = useState(outlet.outletName || '');
  const [address, setAddress] = useState(outlet.address || '');
  const [saving, setSaving] = useState(false);
  useEffect(() => { setName(outlet.outletName || ''); setAddress(outlet.address || ''); }, [outlet.outletName, outlet.address]);
  const changed = name.trim() !== (outlet.outletName || '') || address.trim() !== (outlet.address || '');

  const save = async () => {
    const trimmed = name.replace(/\s+/g, ' ').trim();
    if (!trimmed || trimmed.length > 60) {
      toast.error(t('Give the outlet a name (up to 60 characters).'));
      return;
    }
    setSaving(true);
    try {
      const supabase = await getSupabase();
      // The store page shows settings.branch_name: both stay the outlet's name.
      const { data: row, error: readError } = await supabase.from('tenants').select('settings').eq('id', outlet.id).maybeSingle();
      if (readError) throw readError;
      const { error } = await supabase.from('tenants')
        .update({ outlet_name: trimmed, address: address.trim() || null, settings: { ...(row?.settings || {}), branch_name: trimmed } })
        .eq('id', outlet.id);
      if (error) throw error;
      toast.success(t('Outlet saved'));
      onSaved();
    } catch (error) {
      console.warn('Outlet rename failed:', error);
      toast.error(t('Could not save the outlet. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 p-3 space-y-2" data-testid="outlet-row" data-outlet={outlet.id}>
      <div className="flex items-center gap-2">
        <MapPin className="w-4 h-4 text-slate-400 flex-shrink-0" />
        <p className="flex-1 min-w-0 text-sm font-semibold text-slate-900 truncate">{outletLabel(outlet, t)}</p>
        {outlet.main && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full" style={{ background: SHOP.soft, color: SHOP.ink }}>{t('Main outlet')}</span>}
        {here && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-green-100 text-green-700">{t('You’re here')}</span>}
      </div>
      <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={t('Outlet name')} aria-label={t('Outlet name')} />
      <Input value={address} maxLength={300} onChange={(e) => setAddress(e.target.value)} placeholder={t('Street, unit and postcode')} aria-label={t('Address')} />
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={save} disabled={!changed || saving}>
          {saving && <Loader2 className="w-4 h-4 animate-spin mr-1" />}{t('Save')}
        </Button>
        {!outlet.main && (
          <Button size="sm" variant="outline" className="text-red-600 border-red-200 hover:bg-red-50" onClick={() => onRemove(outlet)} data-testid="remove-outlet">
            {t('Remove outlet')}
          </Button>
        )}
        {!outlet.main && price != null && (
          <span className="ml-auto text-[11.5px] text-slate-500">{sgd(price)}{cycle === 'yearly' ? t('/yr') : t('/mo')}</span>
        )}
      </div>
    </div>
  );
}

export default function OutletsSettings({ tenantId }) {
  const { t } = useAppText();
  const { isOwner, tenant } = useTenant();
  const queryClient = useQueryClient();
  const switchTo = useSwitchOutlet();
  const business = !!tenant && tenant.seller_type !== 'individual';
  const { data: info } = useOutlets(tenantId, isOwner && business);
  const region = usePlanRegion(info ? { country: info.country } : null);
  const plans = plansFor(region);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!isOwner || !business || !showsOutlets(info)) return null;
  const extra = plans.find((p) => p.key === info.plan)?.outlets?.extra;
  const price = extra ? (info.cycle === 'yearly' ? extra.yearly : extra.monthly) : null;
  const refresh = () => queryClient.invalidateQueries({ queryKey: [OUTLETS_KEY] });

  const confirmRemove = async () => {
    if (!removing || busy) return;
    setBusy(true);
    try {
      await removeOutlet(removing.id);
      toast.success(t('{name} is removed.', { name: outletLabel(removing, t) }));
      setRemoving(null);
      // The outlet on screen was removed: the app opens on the main outlet now (the sign-in's
      // copy of the person too, so the next start doesn't go back to the removed one).
      if (removing.id === tenantId) await switchTo(info.main).catch(() => window.location.reload());
      else refresh();
    } catch (error) {
      toast.error(outletError(error, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border border-slate-100 shadow-sm p-6 mt-6" data-testid="outlets-settings">
      <h3 className="text-base font-semibold text-slate-900">{t('Outlets')}</h3>
      <p className="mt-1 mb-4 text-sm text-slate-500">
        {t('Each outlet has its own menu, stock, tables, kitchen display and orders. Its name and address show on its store page.')}
      </p>
      <div className="space-y-3">
        {info.outlets.map((outlet) => (
          <OutletRow key={outlet.id} outlet={outlet} here={outlet.id === tenantId} price={price} cycle={info.cycle}
            onSaved={refresh} onRemove={setRemoving} t={t} />
        ))}
      </div>
      <AlertDialog open={!!removing} onOpenChange={(open) => { if (!open && !busy) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Remove {name}?', { name: removing ? outletLabel(removing, t) : '' })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('It stops taking orders, leaves its store page, and its staff can’t sign in to it. Its orders and menu are kept.')}
              {price != null && ` ${t('Your bill goes down by {price} from the next one, with credit for the days left.', { price: `${sgd(price)}${info.cycle === 'yearly' ? t('/yr') : t('/mo')}` })}`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); confirmRemove(); }} disabled={busy}
              className="bg-red-600 hover:bg-red-700" data-testid="confirm-remove-outlet">
              {busy && <Loader2 className="w-4 h-4 animate-spin mr-1" />}{t('Remove outlet')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
