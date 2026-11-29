import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { ALLERGENS, SUITS, cleanFoodInfo, trimEnds } from '@/lib/richDescription';

// An item's food details for buyers (products.food_info, see src/lib/richDescription.js): who it
// suits, how spicy it is, what it contains, the portion, how long it keeps, its ingredients.
// word(key) gives the page's own words for: title, contains, portion, keeps, ingredients,
// spice0–spice3, and each allergen and "suits" value (egg, halal_certified, …).
// translate(text): the buyer's language for the seller's own words (portion, keeps, ingredients).
export default function FoodDetails({ info, word, translate, headingClassName = '', className = '' }) {
  const food = cleanFoodInfo(info);
  if (!food) return null;
  const say = (text) => translate?.(trimEnds(text)) || text;
  const suits = SUITS.filter((s) => food.suits?.includes(s));
  const allergens = ALLERGENS.filter((a) => food.allergens?.includes(a));
  const rows = [
    ['portion', food.portion],
    ['keeps', food.keeps],
    ['ingredients', food.ingredients],
  ].filter(([, value]) => value && String(value).trim());

  return (
    <div className={className} data-testid="food-details-panel">
      <h2 className={headingClassName || 'text-[15px] font-bold text-slate-900'}>{word('title')}</h2>
      {(suits.length > 0 || food.spice != null) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {suits.map((s) => (
            <span key={s} className="h-7 px-2.5 rounded-full bg-emerald-50 text-emerald-800 text-[13px] font-semibold inline-flex items-center">
              {word(s)}
            </span>
          ))}
          {food.spice != null && (
            <span className="h-7 px-2.5 rounded-full bg-orange-50 text-orange-800 text-[13px] font-semibold inline-flex items-center gap-1">
              {food.spice > 0 && <span aria-hidden="true">{'🌶️'.repeat(food.spice)}</span>}
              {word(`spice${food.spice}`)}
            </span>
          )}
        </div>
      )}
      {allergens.length > 0 && (
        <p className="mt-3 flex gap-2 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">
          <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
          <span><b>{word('contains')}</b> {allergens.map((a) => word(a)).join(' · ')}</span>
        </p>
      )}
      {rows.length > 0 && (
        <dl className="mt-3 space-y-2 text-sm">
          {rows.map(([key, value]) => (
            <div key={key} className="flex gap-3">
              <dt className="w-24 flex-shrink-0 text-slate-500">{word(key)}</dt>
              <dd className="min-w-0 flex-1 text-slate-800 whitespace-pre-line break-words">{say(value)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
