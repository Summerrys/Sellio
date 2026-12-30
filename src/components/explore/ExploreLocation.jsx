import React, { useId } from 'react';
import { Check, Globe, LocateFixed, MapPin, X } from 'lucide-react';
import { useAppText } from '@/lib/appText';
import { countryNamed } from '@/lib/countries';
import { SEARCH_COUNTRIES } from '@/lib/exploreSearch';
import BottomSheet from './BottomSheet';
import { BRAND_COLOR } from './shared';

// Explore's location pin (Alvin, 28 Nov 2026, after Taobao's: "a location icon that you can click
// and immediately choose a country"; "the location icon can place it at the left side of the
// searchbar"; "The pin should be outside of the search bar but at the left side"). It sits just
// left of the search bar, as the cart sits right of it. A tap opens the countries, and a tap on
// one shows Explore in it at once: the listings, the shops and the merchants of that country,
// and searches start there (lib/exploreSearch.js keeps the pick on the device). By default
// ("make it detect where the location is and immediately show that location items") Explore
// shows where the visitor is: "Use my location", detected from their connection, every country
// when that isn't one of Sellio's. The country shown has its code (SG, MY, ID) beside the pin,
// and every country "All" (Alvin, 1 Dec 2026: it showed the pin alone); nothing while it's
// still finding where the visitor is, so it doesn't flick from All to SG.
// On phones the pin has the top left of Explore, where the logo and "Explore" were (Alvin, 30 Nov
// 2026: "remove the top logo of the Explore and the text and move the pin location to that spot";
// he picked it as it was, the pin and SG): place="top". On computers, which keep the logo, it
// stays beside the search bar: place="search".

const countryLabel = (key) => SEARCH_COUNTRIES.find((c) => c.key === key)?.label || SEARCH_COUNTRIES[0].label;

// country: the one Explore shows (null: every country); pending: still finding where the
// visitor is.
// name: where the person is on Home's map ("Marsiling"), in place of the country's code.
export function LocationPin({ country, pending = false, onOpen, place = 'search', name = null }) {
  const { t } = useAppText('explore');
  const code = name || countryNamed(country)?.code || (pending ? null : t('All'));
  const top = place === 'top';
  // A 44px tap area. Beside the search it overhangs the row's padding, as the cart's does, so
  // the row keeps its height.
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-label={t('Location: {place}', { place: name || t(countryLabel(country)) })}
      data-testid={top ? 'explore-location' : 'explore-location-wide'}
      className={top
        ? 'md:hidden h-11 min-w-[44px] -ml-1.5 px-1.5 rounded-md inline-flex items-center gap-1 text-[15px] font-bold text-slate-800 hover:bg-white/60 active:opacity-70'
        : 'hidden md:inline-flex flex-shrink-0 h-11 min-w-[36px] -my-[3px] -ml-1.5 px-1 rounded-md items-center justify-center gap-[2px] text-[13px] font-bold text-slate-800 hover:bg-white/60 active:opacity-70'}
    >
      <MapPin className="w-[22px] h-[22px] flex-shrink-0" style={{ color: BRAND_COLOR }} strokeWidth={2.3} aria-hidden="true" />
      {/* At the top it gives way before the row's buttons do ("Semua" beside "Kedai saya" on a
          narrow phone with large text): shortened with "…", the pin itself always whole */}
      {code && <span data-testid="explore-location-code" className="min-w-0 truncate">{code}</span>}
    </button>
  );
}

// choice: 'auto' (where the visitor is), 'all', or a country's name; detected: that country
// (undefined while it's being found, null when it isn't one of Sellio's or couldn't be told).
export function LocationSheet({ open, choice, detected, onPick, onClose }) {
  const { t } = useAppText('explore');
  const titleId = useId();
  const where = detected === undefined ? t('Finding where you are…') : detected ? t(countryLabel(detected)) : t('Not found');
  const options = [
    { key: 'auto', label: t('Use my location'), note: where, badge: <LocateFixed className="w-[18px] h-[18px]" /> },
    ...SEARCH_COUNTRIES.map(({ key, label }) => ({
      key: key || 'all',
      label: t(label),
      badge: countryNamed(key)?.code || <Globe className="w-[18px] h-[18px]" />,
    })),
  ];
  return (
    <BottomSheet open={open} onClose={onClose} labelledBy={titleId}>
      <div className="flex items-center">
        <h2 id={titleId} className="flex-1 text-[17px] font-bold text-slate-900">{t('Location')}</h2>
        <button type="button" onClick={onClose} aria-label={t('Close')} className="w-11 h-11 -mr-2.5 rounded-full flex items-center justify-center text-slate-600 hover:bg-slate-50">
          <X className="w-5 h-5" />
        </button>
      </div>
      <div role="radiogroup" aria-labelledby={titleId} data-testid="explore-location-sheet">
        {options.map(({ key, label, note, badge }) => {
          const on = choice === key;
          return (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={on}
              data-option={key}
              onClick={() => { onPick(key); onClose(); }}
              className="w-full min-h-[52px] flex items-center gap-3 border-b border-slate-100 last:border-b-0 text-left text-[15px] text-slate-900"
            >
              <span
                aria-hidden="true"
                className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 text-[12px] font-bold"
                style={on ? { background: 'rgb(var(--color-primary, 59 130 246) / 0.12)', color: BRAND_COLOR } : { background: '#f1f5f9', color: '#475569' }}
              >
                {badge}
              </span>
              <span className="flex-1 min-w-0">
                <span className={`block ${on ? 'font-semibold' : ''}`}>{label}</span>
                {note && <span data-testid="explore-location-found" className="block text-[12.5px] text-slate-500 truncate">{note}</span>}
              </span>
              {on && <Check className="w-5 h-5 flex-shrink-0" style={{ color: BRAND_COLOR }} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[12.5px] leading-relaxed text-slate-600">{t('Explore shows listings from shops in the country you pick, and your searches start there.')}</p>
    </BottomSheet>
  );
}
