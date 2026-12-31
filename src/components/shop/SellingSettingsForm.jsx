import React, { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabaseClient';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Loader2, Store, Truck, CalendarDays } from 'lucide-react';
import { toast } from 'sonner';
import { explainError } from '@/lib/plainError';
import ErrorNote from '@/components/ui-custom/ErrorNote';
import { emptySellingForm, sellingFormFrom, sellingPayload } from '@/lib/shopSelling';
import AddressMap from '@/components/ui-custom/AddressMap';
import { useAppText } from '@/lib/appText';

// "How you sell" for a free shop: self-collection, delivery (postage & courier
// included or an extra charge), pre-orders. Used in the setup steps and in
// Settings → Selling. Saved with save_shop_selling, which checks everything again.
function Section({ icon: Icon, title, description, checked, onChange, children, testId }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white" data-testid={testId}>
      <div className="flex items-start justify-between gap-3 p-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center flex-shrink-0">
            <Icon className="w-4 h-4 text-slate-600" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900">{title}</p>
            <p className="text-xs text-slate-500">{description}</p>
          </div>
        </div>
        <Switch checked={checked} onCheckedChange={onChange} aria-label={title} />
      </div>
      {checked && <div className="px-4 pb-4 space-y-3 border-t border-slate-100 pt-3">{children}</div>}
    </div>
  );
}

function Field({ label, hint, children, htmlFor }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={htmlFor} className="text-xs font-medium text-slate-600">{label}</Label>
      {children}
      {hint && <p className="text-[11px] text-slate-400">{hint}</p>}
    </div>
  );
}

// Listings offered only one way (products.deal_methods, set on the listing itself): with that way
// off here, buyers can't order them. { collection: how many are collection only, delivery: … }
async function listingsWithOneWay(supabase, tenantId) {
  const { data, error } = await supabase.from('products').select('deal_methods')
    .eq('tenant_id', tenantId).not('deal_methods', 'is', null).or('is_active.eq.true,is_active.is.null');
  if (error) throw error;
  const only = (way) => (data || []).filter((p) => p.deal_methods?.length === 1 && p.deal_methods[0] === way).length;
  return { collection: only('collection'), delivery: only('delivery') };
}

const Warning = ({ children, testId }) => (
  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2" data-testid={testId}>{children}</p>
);

// intro: a line above the settings (in Settings, not while a shop is being set up).
export default function SellingSettingsForm({ tenantId, currencySymbol = '$', country = '', onSaved, saveLabel, intro = null }) {
  const { t } = useAppText();
  const [form, setForm] = useState(emptySellingForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(null);
  // Why the last save didn't go through; stays above Save until the next try.
  const [saveNote, setSaveNote] = useState(null);
  const [oneWay, setOneWay] = useState({ collection: 0, delivery: 0 });

  useEffect(() => {
    let cancelled = false;
    getSupabase()
      .then((supabase) => listingsWithOneWay(supabase, tenantId))
      .then((found) => { if (!cancelled) setOneWay(found); })
      .catch(() => { /* no warning then; the settings work as they are */ });
    (async () => {
      try {
        const supabase = await getSupabase();
        const { data, error } = await supabase.rpc('my_shop_selling', { p_tenant_id: tenantId });
        if (error) throw error;
        if (!cancelled) setForm(sellingFormFrom(data?.saved ? data : null));
      } catch (err) {
        if (!cancelled) setLoadError(explainError(err, { title: t('Couldn’t load your selling settings'), t }));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [tenantId]);

  const set = (section, key, value) => setForm(prev => ({ ...prev, [section]: { ...prev[section], [key]: value } }));

  const save = async () => {
    setSaving(true);
    setSaveNote(null);
    try {
      const supabase = await getSupabase();
      const { data, error } = await supabase.rpc('save_shop_selling', { p_tenant_id: tenantId, p_settings: sellingPayload(form) });
      if (error) throw error;
      setForm(sellingFormFrom(data));
      toast.success(t('Selling settings saved'));
      onSaved?.(data);
    } catch (err) {
      setSaveNote(explainError(err, { title: t('Couldn’t save your selling settings'), t }));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-slate-400" /></div>;
  if (loadError) return <ErrorNote note={loadError} className="my-4" />;

  const c = form.collection;
  const d = form.delivery;
  const p = form.preorder;

  return (
    <div className="space-y-3" data-testid="selling-settings">
      {intro && <p className="text-xs text-slate-500">{intro}</p>}
      <Section
        icon={Store}
        title={t('Self-collection')}
        description={t('Buyers collect their order from you.')}
        checked={c.enabled}
        onChange={v => set('collection', 'enabled', v)}
        testId="selling-collection"
      >
        <Field label={t('Area shown on your store page (optional)')} hint={t('For example: your neighbourhood or a landmark near you')} htmlFor="sell-area">
          <Input id="sell-area" value={c.area} maxLength={60} onChange={e => set('collection', 'area', e.target.value)} placeholder={t('Neighbourhood')} />
        </Field>
        <Field label={t('Collection address')} hint={t('Buyers see this only after you accept their order.')} htmlFor="sell-address">
          <Textarea id="sell-address" value={c.address} maxLength={300} rows={2} onChange={e => set('collection', 'address', e.target.value)} placeholder={t('Street, building, unit')} />
        </Field>
        {/* So the seller can check the pin (the shop's country is added when missing). */}
        <AddressMap
          address={c.address}
          country={country}
          title={t('Map of your collection address')}
          hint={t('Check the pin is your collection point. Wrong spot? Add the postal code.')}
          testId="collection-map"
        />
        <Field label={t('Collection notes (optional)')} htmlFor="sell-cnotes">
          <Input id="sell-cnotes" value={c.notes} maxLength={200} onChange={e => set('collection', 'notes', e.target.value)} placeholder={t('Weekdays after 6pm, at the main entrance')} />
        </Field>
      </Section>

      {!c.enabled && oneWay.collection > 0 && (
        <Warning testId="selling-collection-only">
          {oneWay.collection === 1
            ? t('1 listing is collection only. Buyers can’t order it while self-collection is off.')
            : t('{count} listings are collection only. Buyers can’t order them while self-collection is off.', { count: oneWay.collection })}
        </Warning>
      )}

      <Section
        icon={Truck}
        title={t('Delivery (postage & courier)')}
        description={t('You send the order to the buyer.')}
        checked={d.enabled}
        onChange={v => set('delivery', 'enabled', v)}
        testId="selling-delivery"
      >
        <div className="space-y-2" role="radiogroup" aria-label={t('Postage and courier')}>
          <p className="text-xs font-medium text-slate-600">{t('Postage & courier')}</p>
          {[
            { value: 'included', label: t('Included in my prices'), hint: t('Buyers pay nothing extra for delivery.') },
            { value: 'extra', label: t('Extra charge'), hint: t('Added to the buyer’s total at checkout.') },
          ].map(opt => (
            <label key={opt.value} className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer ${d.fee_mode === opt.value ? 'border-slate-900 bg-slate-50' : 'border-slate-200'}`}>
              <input
                type="radio"
                name="delivery-fee-mode"
                value={opt.value}
                checked={d.fee_mode === opt.value}
                onChange={() => set('delivery', 'fee_mode', opt.value)}
                className="mt-1"
              />
              <span>
                <span className="block text-sm font-medium text-slate-800">{opt.label}</span>
                <span className="block text-[11px] text-slate-500">{opt.hint}</span>
              </span>
            </label>
          ))}
        </div>
        {d.fee_mode === 'extra' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('Delivery charge ({currencySymbol})', { currencySymbol: currencySymbol.trim() })} htmlFor="sell-fee">
              <Input id="sell-fee" inputMode="decimal" value={d.fee} onChange={e => set('delivery', 'fee', e.target.value)} placeholder="5.00" />
            </Field>
            <Field label={t('Free from ({currencySymbol}, optional)', { currencySymbol: currencySymbol.trim() })} hint={t('Free delivery for orders of this amount or more.')} htmlFor="sell-free">
              <Input id="sell-free" inputMode="decimal" value={d.free_above} onChange={e => set('delivery', 'free_above', e.target.value)} placeholder="50.00" />
            </Field>
          </div>
        )}
        <Field label={t('Areas you deliver to (optional)')} htmlFor="sell-areas">
          <Input id="sell-areas" value={d.areas} maxLength={200} onChange={e => set('delivery', 'areas', e.target.value)} placeholder={t('e.g. within 5 km')} />
        </Field>
        <Field label={t('Delivery notes (optional)')} hint={t('For example: by courier, 3–5 working days.')} htmlFor="sell-dnotes">
          <Input id="sell-dnotes" value={d.notes} maxLength={300} onChange={e => set('delivery', 'notes', e.target.value)} placeholder={t('Courier, 3–5 working days')} />
        </Field>
      </Section>

      {!d.enabled && oneWay.delivery > 0 && (
        <Warning testId="selling-delivery-only">
          {oneWay.delivery === 1
            ? t('1 listing is delivery only. Buyers can’t order it while delivery is off.')
            : t('{count} listings are delivery only. Buyers can’t order them while delivery is off.', { count: oneWay.delivery })}
        </Warning>
      )}

      <Section
        icon={CalendarDays}
        title={t('Pre-orders')}
        description={t('Buyers choose the date they want their order.')}
        checked={p.enabled}
        onChange={v => set('preorder', 'enabled', v)}
        testId="selling-preorder"
      >
        <Field label={t('Days of notice you need')} hint={t('0 means buyers can choose today.')} htmlFor="sell-days">
          <Input
            id="sell-days"
            type="number"
            min={0}
            max={30}
            step={1}
            value={p.min_days}
            onChange={e => set('preorder', 'min_days', e.target.value === '' ? '' : Math.max(0, Math.min(30, Math.floor(Number(e.target.value)) || 0)))}
            className="w-28"
          />
        </Field>
      </Section>

      {!c.enabled && !d.enabled && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">{t('Turn on self-collection, delivery, or both.')}</p>
      )}

      <ErrorNote note={saveNote} onDismiss={() => setSaveNote(null)} />

      <Button onClick={save} disabled={saving || (!c.enabled && !d.enabled)} className="w-full h-11 text-white" style={{ background: 'var(--color-primary-gradient, linear-gradient(135deg, #3b82f6, #9333ea))' }} data-testid="selling-save">
        {saving ? <><Loader2 className="w-4 h-4 animate-spin mr-2" />{' '}{t('Saving…')}</> : (saveLabel ?? t('Save'))}
      </Button>
    </div>
  );
}
