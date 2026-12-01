import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAppText } from '@/lib/appText';

// The phone bottom bar: Home · Listings · Sell · Chat · Me for Explore and a free shop,
// Home · Products · Counter · Chat · Me for a business (see MerchantTabBar). Home is the house
// icon again (Alvin, 30 Nov 2026: "revert back to the Home icon"; one icon set for the whole app
// comes later), and on Explore it turns into the rocket (RocketTab).
// tabs: [{ key, label, icon, to, active, pulse, badge, onClick }] (four of them; the
// middle button sits between the second and third). sell: { to, onClick, pulse } (onClick
// opens the new-listing form), or center: { … } for another middle button.
// hideFrom: 'lg' (the workspace) or 'md' (Explore).

// Scrolled down Explore, Home turns into a rocket that takes the page back to the top, as
// Taobao's does (Alvin, 30 Nov 2026). The rocket is the shop's colour (its gradient, or its own
// colour once a theme is chosen) cut to a rocket's shape.
const ROCKET_SHAPE = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><path fill-rule='evenodd' d='M32 3c8.6 6.6 13 17.5 13 30v11.5H19V33C19 20.5 23.4 9.6 32 3Zm0 16.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Z'/><path d='M19 32.5 9 43.5V54l10-6.5ZM45 32.5l10 11V54l-10-6.5ZM25.5 47.5h13L35 57.5 32 62l-3-4.5Z'/></svg>",
)}")`;
const ROCKET_AFTER = 0.75; // of the screen's height scrolled down

function useScrolledDown(on) {
  const [down, setDown] = useState(false);
  useEffect(() => {
    if (!on) { setDown(false); return undefined; }
    let frame = 0;
    const check = () => { frame = 0; setDown(window.scrollY > window.innerHeight * ROCKET_AFTER); };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(check); };
    check();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (frame) cancelAnimationFrame(frame); };
  }, [on]);
  return down;
}

// rocket: this tab's page is on screen (Explore), so scrolled down it offers the way back up:
// the icon and its name give way to the rocket, which a tap sends off as the page goes up.
function RocketTab({ tab }) {
  const { t } = useAppText();
  const Icon = tab.icon;
  const down = useScrolledDown(!!tab.rocket);
  const [launched, setLaunched] = useState(false);
  useEffect(() => { if (!down) setLaunched(false); }, [down]);
  const rocket = down && !launched;
  const fade = 'transition-[opacity,transform] duration-300 ease-out motion-reduce:transition-none';
  return (
    <Link
      to={tab.to}
      onClick={(event) => { if (down) setLaunched(true); tab.onClick?.(event); }}
      aria-current={tab.active ? 'page' : undefined}
      aria-label={down ? t('Back to top') : tab.label}
      data-testid="tab-home"
      data-rocket={rocket ? '' : undefined}
      className={cn(
        'relative flex-1 flex flex-col items-center justify-center py-2 gap-0.5 text-xs font-medium transition-colors min-h-[60px]',
        tab.active ? 'text-[rgb(var(--color-primary))]' : 'text-slate-600',
      )}
    >
      <Icon className={cn('w-[22px] h-[22px]', fade, down ? 'opacity-0 scale-50' : 'opacity-100 scale-100')} aria-hidden="true" />
      <span className={cn(fade, down ? 'opacity-0' : 'opacity-100')}>{tab.label}</span>
      <span
        aria-hidden="true"
        className={cn('absolute left-1/2 top-1/2 -ml-[15px] -mt-[15px] w-[30px] h-[30px] transition-[opacity,transform] ease-out motion-reduce:transition-none',
          launched ? 'duration-300 opacity-0 -translate-y-6' : rocket ? 'duration-300 opacity-100 translate-y-0' : 'duration-200 opacity-0 translate-y-3')}
        style={{ background: 'var(--color-primary-gradient, linear-gradient(135deg, #3b82f6 0%, #9333ea 100%))', WebkitMaskImage: ROCKET_SHAPE, maskImage: ROCKET_SHAPE, WebkitMaskSize: 'contain', maskSize: 'contain', WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat', WebkitMaskPosition: 'center', maskPosition: 'center' }}
      />
    </Link>
  );
}

function Tab({ tab }) {
  const { t } = useAppText();
  const Icon = tab.icon;
  const badge = Number(tab.badge) > 0 ? (tab.badge > 99 ? '99+' : String(tab.badge)) : null;
  if ('rocket' in tab) return <RocketTab tab={tab} />;
  return (
    <Link
      to={tab.to}
      onClick={tab.onClick}
      aria-current={tab.active ? 'page' : undefined}
      aria-label={badge ? t('{label}, {badge} unread', { label: tab.label, badge }) : tab.label}
      className={cn(
        'relative flex-1 flex flex-col items-center justify-center py-2 gap-0.5 text-xs font-medium transition-colors min-h-[60px]',
        tab.active ? 'text-[rgb(var(--color-primary))]' : 'text-slate-600', // dark grey, not black
      )}
    >
      <span className="relative">
        <Icon className="w-[22px] h-[22px]" />
        {badge ? (
          <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold leading-[18px] text-center">
            {badge}
          </span>
        ) : tab.pulse ? (
          <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75" style={{ background: 'var(--color-primary-gradient)' }} />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5" style={{ background: 'var(--color-primary-gradient)' }} />
          </span>
        ) : null}
      </span>
      <span>{tab.label}</span>
    </Link>
  );
}

// The raised middle button: Sell (a new listing) or, for a business, the Counter.
// center: { to, onClick, label, icon, iconClassName, ariaLabel, dataTour, active, pulse }
function CenterButton({ center }) {
  const Icon = center.icon;
  return (
    <div className="flex-1 flex flex-col items-center justify-end pb-1" style={{ minHeight: 60 }}>
      <Link
        to={center.to}
        onClick={center.onClick}
        data-tour={center.dataTour}
        aria-label={center.ariaLabel}
        aria-current={center.active ? 'page' : undefined}
        className="relative flex min-h-11 min-w-11 flex-col items-center gap-0.5 -mt-5 rounded-xl transition-transform active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[rgb(var(--color-primary))]"
      >
        <span
          className="relative w-11 h-11 rounded-xl flex items-center justify-center shadow-lg"
          style={{ background: 'var(--color-primary-gradient)' }}
        >
          {/* White, or dark on a light shop colour (Alvin, 1 Dec 2026; --color-on-primary) */}
          <Icon className={center.iconClassName || 'w-7 h-7'} style={{ color: 'rgb(var(--color-on-primary, 255 255 255))' }} aria-hidden="true" />
          {center.pulse && (
            <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75" style={{ background: 'rgb(var(--color-on-primary, 255 255 255))' }} />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 ring-2 ring-[rgb(var(--color-primary))]" style={{ background: 'rgb(var(--color-on-primary, 255 255 255))' }} />
            </span>
          )}
        </span>
        <span className="text-xs font-semibold" style={{ color: 'rgb(var(--color-primary))' }}>{center.label}</span>
      </Link>
    </div>
  );
}

// sell: the Sell button in the middle. center: any other middle button (the Counter).
// With neither, the four tabs share the bar.
export default function BottomTabBar({ tabs, sell, center, hideFrom = 'lg', bottomInset, zIndex = 'z-30' }) {
  const { t } = useAppText();
  const [first, second, third, fourth] = tabs;
  const middle = sell
    ? { ...sell, label: t('Sell'), icon: Plus, ariaLabel: t('Sell — add a listing'), dataTour: 'sell-shortcut' }
    : center || null;
  return (
    <nav
      data-tour="bottom-nav"
      aria-label={t('Main')}
      className={cn(
        hideFrom === 'md' ? 'md:hidden' : 'lg:hidden',
        'fixed bottom-0 left-0 right-0 bg-white border-t border-slate-100 flex items-stretch',
        zIndex,
      )}
      style={{ paddingBottom: bottomInset }}
    >
      <Tab tab={first} />
      <Tab tab={second} />
      {middle && <CenterButton center={middle} />}
      <Tab tab={third} />
      <Tab tab={fourth} />
    </nav>
  );
}
