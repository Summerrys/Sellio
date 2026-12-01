import React from 'react';
import { Globe } from 'lucide-react';
import { useLanguage, SUPPORTED_LANGUAGES } from '@/lib/LanguageContext';
import { LANGUAGE_NAMES, LanguageList, useLanguageMenu } from '@/components/ui-custom/AppLanguageSwitch';

// A store page's language: the first part of the header's pill, before Your orders and the cart
// (Alvin, 2 Dec 2026: "Number 2!"; components/storefront/StorefrontView.jsx). The globe and the
// language in use (EN, 中文, MY, ID: Alvin, 16 Nov 2026) open the same list as the app's own
// (components/ui-custom/AppLanguageSwitch.jsx), in the shop's colour. It's the visitor's language
// for this page, apart from the app's, and kept on their device (lib/LanguageContext.jsx).
// The list hangs from the pill: the nearest box with a position.
const SHORT = { en: 'EN', zh: '中文', ms: 'MY', id: 'ID' };

const tint = (hex, alpha) => {
  const h = String(hex || '#6366f1').replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) || 0);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};
// The list's colours: the shop's, where the app's list has the app's theme.
const shopLook = (colour) => ({
  hover: 'hover:bg-[var(--sf-menu-tint)] focus-visible:bg-[var(--sf-menu-tint)]',
  otherStyle: { background: tint(colour, 0.1), color: colour },
  chosen: colour,
  tick: colour,
  listStyle: { '--sf-menu-tint': tint(colour, 0.06) },
});

export default function LanguageToggle({ primaryColor = '#6366f1' }) {
  const { lang, setLang, t } = useLanguage();
  const menu = useLanguageMenu();
  const choices = SUPPORTED_LANGUAGES.map(({ code }) => ({ code, short: SHORT[code], name: LANGUAGE_NAMES[code] }));
  const current = choices.find(({ code }) => code === lang) || choices[0];
  const pick = (code) => {
    menu.close();
    if (code !== lang) setLang(code);
  };

  return (
    <div ref={menu.box} data-testid="store-language" style={{ display: 'inline-flex', pointerEvents: 'auto' }}>
      <button
        ref={menu.button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={menu.open}
        aria-controls={menu.open ? menu.menuId : undefined}
        title={current.name}
        onClick={menu.toggle}
        className="outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-300"
        style={{
          height: 38, padding: '0 10px 0 12px', display: 'inline-flex', alignItems: 'center', gap: 5,
          border: 'none', background: 'none', borderRadius: '999px 0 0 999px', cursor: 'pointer',
          fontSize: 'calc(12px * var(--sf-type-scale, 1))', fontWeight: 600, color: '#334155',
        }}
      >
        <Globe aria-hidden="true" size={16} color="#334155" />
        {/* Read out as "Language: EN". */}
        <span className="sr-only">{t('language')}: </span>
        <span lang={current.code}>{current.short}</span>
      </button>
      {menu.open && <LanguageList menu={menu} label={t('language')} choices={choices} current={lang} onPick={pick} look={shopLook(primaryColor)} />}
    </div>
  );
}
