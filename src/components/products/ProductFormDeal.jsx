import React, { useId } from 'react';
import { Check, Store, Truck } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { currencyDecimals, currencyPrefix, formatMoney } from '@/lib/money';
import { WAYS, itemWays, sameWays, shopWays } from '@/lib/shopSelling';
import { useAppText } from '@/lib/appText';

// "Collection & delivery" on a home seller's listing (Alvin, 1 Jan 2027: "allow each item to change
// for the self collection/delivery rather than fixing it all the same under setting > Selling"):
// it starts as the shop sells (Settings → Selling), and what's changed here is this listing's own.
//   formData.deal_methods     null: as the shop; else the ways this one is offered
//   formData.delivery_charge  null: the shop's usual charge; else this one's ('' while it's typed)
const PRIMARY = 'rgb(var(--color-primary, 59 130 246))';

function Way({ icon: Icon, label, on, disabled, error, onClick }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      disabled={disabled}
      onClick={onClick}
      className="relative h-12 px-1 rounded-xl border-2 text-[clamp(13px,3.8vw,15px)] font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors"
      style={on
        ? { borderColor: PRIMARY, background: 'rgb(var(--color-primary, 59 130 246) / 0.08)', color: PRIMARY }
        : { borderColor: error ? '#fca5a5' : '#e2e8f0', background: disabled ? '#f8fafc' : '#fff', color: disabled ? '#94a3b8' : '#475569' }}
    >
      <Icon className="w-[18px] h-[18px] flex-shrink-0" aria-hidden="true" />{label}
      {on && (
        <span className="absolute -top-2 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center text-white" style={{ background: PRIMARY }} aria-hidden="true">
          <Check className="w-3 h-3" strokeWidth={3} />
        </span>
      )}
    </button>
  );
}

function ChargeOption({ name, on, onPick, title, hint, children }) {
  return (
    <div className={`rounded-lg border p-3 ${on ? 'border-slate-900 bg-slate-50' : 'border-slate-200'}`}>
      <label className="flex items-start gap-3 cursor-pointer">
        <input type="radio" name={name} checked={on} onChange={onPick} className="mt-1" />
        <span className="min-w-0">
          <span className="block text-sm font-medium text-slate-800">{title}</span>
          <span className="block text-[11px] text-slate-500">{hint}</span>
        </span>
      </label>
      {children}
    </div>
  );
}

// selling: how the shop sells (get_shop_selling); undefined while it loads, null when it couldn't.
export default function ProductFormDeal({ formData, onChange, selling, currency = 'SGD', errors = {} }) {
  const { t } = useAppText();
  const id = useId();
  if (selling === undefined) return <div className="h-[104px] rounded-lg bg-slate-50 animate-pulse" aria-hidden="true" data-testid="listing-deal-loading" />;
  if (!selling) return <p className="text-xs text-slate-500" data-testid="listing-deal">{t('Couldn’t load your selling settings, so this part stays as it is.')}</p>;

  const offered = shopWays(selling);
  const ways = itemWays(formData, selling);
  const chosen = Array.isArray(formData.deal_methods) ? formData.deal_methods : offered;
  const money = (n) => formatMoney(Number(n) || 0, currency);
  // As the shop again: nothing of its own to keep, so it follows Settings from then on.
  const toggle = (way) => {
    const next = WAYS.filter((w) => (w === way ? !ways.includes(w) : ways.includes(w)));
    onChange({ deal_methods: sameWays(next, offered) ? null : next });
  };

  const d = selling.delivery || {};
  const own = formData.delivery_charge != null;
  const extra = d.fee_mode === 'extra' && Number(d.fee) > 0;
  const freeFrom = extra && Number(d.free_above) > 0 ? Number(d.free_above) : null;
  const price = Number(formData.price) || 0;
  const goesFree = !own && freeFrom != null && price >= freeFrom;

  // The way it's offered is turned off for the whole shop: nobody can order it.
  const off = chosen.length > 0 && !ways.length;
  const hint = !chosen.length ? t('Choose at least one way')
    : offered.length < 2
      ? (offered[0] === 'collection'
        ? t('Your shop only offers self-collection. To deliver too, turn on delivery in Settings › Selling.')
        : t('Your shop only offers delivery. For self-collection too, turn it on in Settings › Selling.'))
      : ways.length === 2 ? t('Starts from Settings › Selling. Changing it here is for this listing only.')
        : ways[0] === 'collection' ? t('Buyers can only collect this one. Your other listings stay the same.')
          : t('This one is delivery only. Your other listings stay the same.');

  return (
    <div className="space-y-3" data-testid="listing-deal">
      <div>
        <Label id={`${id}-ways`}>{t('How do buyers get it? *')}</Label>
        <div className="mt-2.5 grid grid-cols-2 gap-3" role="group" aria-labelledby={`${id}-ways`}>
          {[{ way: 'collection', icon: Store, label: t('Self-collect') }, { way: 'delivery', icon: Truck, label: t('Delivery') }].map(({ way, icon, label }) => (
            <Way
              key={way}
              icon={icon}
              label={label}
              on={ways.includes(way)}
              // Only what the shop offers; and with one way there's nothing to choose (unless the
              // listing was set to the one that's off now).
              disabled={!offered.includes(way) || (offered.length < 2 && ways.includes(way))}
              error={!!errors.deal}
              onClick={() => toggle(way)}
            />
          ))}
        </div>
        {errors.deal ? <p className="text-xs text-red-500 mt-2" role="alert" data-problem="">{errors.deal}</p>
          : off ? (
            <p className="mt-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2" data-testid="listing-deal-off">
              {t('Buyers can’t order this one now: the way you chose for it is turned off in Settings › Selling.')}
            </p>
          ) : <p className="text-xs text-slate-500 mt-2">{hint}</p>}
      </div>

      {ways.includes('delivery') && (
        <div className="space-y-2" role="radiogroup" aria-label={t('Delivery charge')}>
          <p className="text-xs font-medium text-slate-600">{t('Delivery charge')}</p>
          <ChargeOption
            name={`${id}-charge`}
            on={!own}
            onPick={() => onChange({ delivery_charge: null })}
            title={t('My usual charge')}
            hint={!extra ? t('Included in my prices') : freeFrom != null ? t('{fee}, free from {amount}', { fee: money(d.fee), amount: money(freeFrom) }) : money(d.fee)}
          />
          {goesFree && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2" data-testid="listing-deal-free">
              {t('At {price}, buyers get free delivery on this one.', { price: money(price) })}
            </p>
          )}
          <ChargeOption
            name={`${id}-charge`}
            on={own}
            onPick={() => { if (!own) onChange({ delivery_charge: '' }); }}
            title={t('A charge for this listing')}
            hint={t('For big or heavy items. Charged for each one, and never free.')}
          >
            {own && (
              <div className="mt-2 pl-7">
                <div className="flex items-center gap-2">
                  <span className="text-sm text-slate-500" aria-hidden="true">{currencyPrefix(currency).trim()}</span>
                  <Input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step={currencyDecimals(currency) === 0 ? '1' : '0.01'}
                    value={formData.delivery_charge}
                    onChange={(e) => onChange({ delivery_charge: e.target.value })}
                    placeholder={currency === 'IDR' ? '50000' : '50.00'}
                    aria-label={t('Delivery charge for this listing')}
                    aria-invalid={errors.charge ? 'true' : undefined}
                    aria-describedby={errors.charge ? `${id}-charge-error` : undefined}
                    className={`h-9 w-32 bg-white ${errors.charge ? 'border-red-400' : ''}`}
                    data-testid="listing-deal-charge"
                  />
                </div>
                {errors.charge && <p id={`${id}-charge-error`} className="text-xs text-red-500 mt-1" role="alert" data-problem="">{errors.charge}</p>}
              </div>
            )}
          </ChargeOption>
        </div>
      )}
    </div>
  );
}
