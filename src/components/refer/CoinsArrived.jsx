import React from 'react';
import { useBackToClose } from '@/lib/useBackToClose';
import { BRAND_GRADIENT } from '@/components/explore/shared';

// Coins arriving in Refer & earn (Alvin, 29 Nov 2026, option C of the mockups): a sheet rises with a
// spinning coin and a burst, "+50 coins" and why; Collect (or Back) tucks it away while the coin
// drops into Coins earned, which glows as its number rolls up (pages/Refer.jsx does the drop).
// With reduced motion on, the sheet just appears and the number just changes.

export const COINS_ARRIVED_CSS = `
.sca-dim{animation:sca-dim .25s ease-out both}
.sca-sheet{animation:sca-up .45s cubic-bezier(.2,.85,.2,1) both}
.sca-closing .sca-dim{animation:sca-undim .35s ease-in both}
.sca-closing .sca-sheet{animation:sca-down .35s ease-in both}
.sca-spin{animation:sca-spin 1.3s .15s cubic-bezier(.3,0,.2,1) both}
.sca-glow{animation:sca-glow 1.2s .2s ease-out both}
.sca-burst{animation:sca-burst .9s .45s ease-out both}
.sca-pulse{animation:sca-pulse .9s ease-out both}
.sca-roll{animation:sca-roll .5s cubic-bezier(.2,.9,.2,1.2) both}
@keyframes sca-dim{from{opacity:0}to{opacity:1}}
@keyframes sca-undim{from{opacity:1}to{opacity:0}}
@keyframes sca-up{from{transform:translateY(105%)}to{transform:translateY(0)}}
@keyframes sca-down{from{transform:translateY(0)}to{transform:translateY(105%)}}
@keyframes sca-spin{0%{transform:rotateY(0) scale(.6)}35%{transform:rotateY(360deg) scale(1.08)}100%{transform:rotateY(720deg) scale(1)}}
@keyframes sca-glow{0%{transform:scale(.6);opacity:0}40%{transform:scale(1.15);opacity:1}100%{transform:scale(1);opacity:.85}}
@keyframes sca-burst{0%{transform:translate(0,0) scale(.4);opacity:0}15%{opacity:1}100%{transform:translate(var(--x),var(--y)) scale(1);opacity:0}}
@keyframes sca-pulse{0%{transform:scale(1);box-shadow:0 0 0 0 rgba(251,191,36,0)}35%{transform:scale(1.06);box-shadow:0 0 0 4px rgba(251,191,36,.55)}100%{transform:scale(1);box-shadow:0 0 0 0 rgba(251,191,36,0)}}
@keyframes sca-roll{from{transform:translateY(0)}to{transform:translateY(-50%)}}
@media (prefers-reduced-motion: reduce){.sca-dim,.sca-sheet,.sca-spin,.sca-glow,.sca-burst,.sca-pulse,.sca-roll,.sca-closing .sca-dim,.sca-closing .sca-sheet{animation:none}.sca-burst{opacity:0}}
`;

const BURST = [
  ['#fb923c', 8, -70, -44], ['#e0449a', 7, 68, -50], ['#8b2fc9', 9, -80, 22],
  ['#f59e0b', 7, 78, 26], ['#e0449a', 6, -24, -78], ['#fb923c', 6, 30, 74],
];

export function Coin({ size = 22, className = '', style }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={className} style={style}>
      <circle cx="12" cy="12" r="11" fill="#f59e0b" />
      <circle cx="12" cy="12" r="8" fill="#fbbf24" stroke="#d97706" strokeWidth="1" />
      <path d="M14.6 9.2c-.5-.8-1.5-1.3-2.7-1.3-1.6 0-2.7.8-2.7 2s1 1.6 2.7 2c1.7.3 2.9.8 2.9 2.1s-1.2 2.1-2.9 2.1c-1.3 0-2.4-.5-2.9-1.4" fill="none" stroke="#92400e" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export default function CoinsArrived({ t, arrival, closing, onCollect, coinRef }) {
  useBackToClose(!!arrival && !closing, onCollect);
  if (!arrival) return null;
  const why = arrival.kind === 'seller'
    ? t('A home seller opened a free shop with your code and listed their first item.')
    : arrival.kind === 'business'
      ? t('A business signed up with your code and made its first payment.')
      : t('Your code earned you more coins.');
  return (
    <div className={`fixed inset-0 z-[60]${closing ? ' sca-closing' : ''}`} data-pull-refresh-block data-testid="coins-arrived">
      <div className="sca-dim absolute inset-0 bg-slate-900/45" aria-hidden="true" />
      <div role="dialog" aria-modal="true" aria-labelledby="coins-arrived-title"
        className="sca-sheet absolute inset-x-0 bottom-0 mx-auto max-w-xl bg-white rounded-t-3xl px-6 pt-7 flex flex-col items-center gap-2.5 text-center"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 28px)' }}>
        <div className="relative w-[120px] h-[120px] flex items-center justify-center" style={{ perspective: 300 }} aria-hidden="true">
          <span className="sca-glow absolute inset-0 rounded-full bg-amber-100" />
          {BURST.map(([color, size, x, y], i) => (
            <span key={i} className="sca-burst absolute rounded-full" style={{ left: 56, top: 56, width: size, height: size, background: color, '--x': `${x}px`, '--y': `${y}px` }} />
          ))}
          <span ref={coinRef} className="sca-spin relative flex"><Coin size={84} /></span>
        </div>
        <h2 id="coins-arrived-title" className="m-0 text-[32px] leading-[38px] font-extrabold text-amber-700">{t('+{coins} coins', { coins: arrival.coins })}</h2>
        <p className="m-0 max-w-[300px] text-[15px] leading-[22px] text-slate-700">{why}</p>
        <button type="button" onClick={onCollect} disabled={closing} data-testid="coins-arrived-collect"
          className="mt-2 w-full h-12 rounded-[14px] text-white text-base font-bold" style={{ background: BRAND_GRADIENT }}>
          {t('Collect')}
        </button>
      </div>
    </div>
  );
}
