import React from 'react';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ALLERGENS, SUITS, FOOD_TEXT_LIMITS } from '@/lib/richDescription';
import { useAppText, N_ } from '@/lib/appText';

// Food details for a food and drinks shop's item (Alvin, 29 Nov 2026): what it contains, how
// spicy it is, who it suits, the portion, how long it keeps and its ingredients. Buyers see them
// as a panel on the item (components/rich/FoodDetails.jsx). The form keeps what's typed as it
// is; ProductFormDialog saves it cleaned (richDescription.cleanFoodInfo).

export const ALLERGEN_WORDS = {
  egg: N_('Egg'), milk: N_('Milk'), peanuts: N_('Peanuts'), tree_nuts: N_('Tree nuts'), gluten: N_('Gluten'),
  shellfish: N_('Shellfish'), fish: N_('Fish'), soy: N_('Soy'), sesame: N_('Sesame'),
};
export const SUIT_WORDS = {
  halal_certified: N_('Halal-certified'), no_pork_no_lard: N_('No pork, no lard'), vegetarian: N_('Vegetarian'), vegan: N_('Vegan'),
};
export const SPICE_WORDS = [N_('Not spicy'), N_('Mild'), N_('Medium'), N_('Hot')];

function Chip({ on, onClick, children }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className="h-8 px-3 rounded-full border text-sm transition-colors"
      style={on
        ? { borderColor: 'rgb(var(--color-primary))', background: 'rgb(var(--color-primary) / 0.1)', color: 'rgb(var(--color-primary))', fontWeight: 600 }
        : { borderColor: '#e2e8f0', background: '#fff', color: '#334155' }}
    >
      {children}
    </button>
  );
}

export default function FoodDetailsFields({ value, onChange }) {
  const { t } = useAppText();
  const info = value && typeof value === 'object' ? value : {};
  const set = (patch) => onChange({ ...info, ...patch });
  const toggle = (key, item) => {
    const list = Array.isArray(info[key]) ? info[key] : [];
    set({ [key]: list.includes(item) ? list.filter((x) => x !== item) : [...list, item] });
  };

  return (
    <div className="space-y-4" data-testid="food-details">
      <p className="text-xs text-slate-500">{t('Shown to buyers on this item. Leave out what you’re not sure of.')}</p>

      <div>
        <Label>{t('Contains')}</Label>
        <p className="text-[11px] text-slate-400 mt-0.5">{t('Tick everything it contains.')}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {ALLERGENS.map((a) => (
            <Chip key={a} on={(info.allergens || []).includes(a)} onClick={() => toggle('allergens', a)}>{t(ALLERGEN_WORDS[a])}</Chip>
          ))}
        </div>
      </div>

      <div>
        <Label>{t('Spice level')}</Label>
        <div className="mt-2 flex flex-wrap gap-2">
          {SPICE_WORDS.map((word, level) => (
            <Chip key={word} on={info.spice === level} onClick={() => set({ spice: info.spice === level ? undefined : level })}>
              {level > 0 && <span aria-hidden="true">{'🌶️'.repeat(level)} </span>}{t(word)}
            </Chip>
          ))}
        </div>
      </div>

      <div>
        <Label>{t('Suitable for')}</Label>
        <div className="mt-2 flex flex-wrap gap-2">
          {SUITS.map((s) => (
            <Chip key={s} on={(info.suits || []).includes(s)} onClick={() => toggle('suits', s)}>{t(SUIT_WORDS[s])}</Chip>
          ))}
        </div>
        <p className="text-[11px] text-slate-400 mt-1.5">{t('Halal-certified: only with a halal certificate for your kitchen (MUIS, JAKIM or your state’s).')}</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <Label>{t('Portion')}</Label>
          <Input value={info.portion || ''} maxLength={FOOD_TEXT_LIMITS.portion} onChange={(e) => set({ portion: e.target.value })}
            placeholder={t('e.g., Serves 2, 300 g')} className="mt-1.5" />
        </div>
        <div>
          <Label>{t('Keeps for')}</Label>
          <Input value={info.keeps || ''} maxLength={FOOD_TEXT_LIMITS.keeps} onChange={(e) => set({ keeps: e.target.value })}
            placeholder={t('e.g., 3 days in the fridge')} className="mt-1.5" />
        </div>
      </div>

      <div>
        <Label>{t('Ingredients')}</Label>
        <Textarea value={info.ingredients || ''} maxLength={FOOD_TEXT_LIMITS.ingredients} onChange={(e) => set({ ingredients: e.target.value })}
          placeholder={t('e.g., Rice flour, coconut milk, pandan')} className="mt-1.5 h-20" />
      </div>
    </div>
  );
}
