import React, { useCallback, useEffect, useId, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowUpRight, Check, ChevronDown, CircleCheck, House, Loader2, MessageCircle, RefreshCw, Store } from 'lucide-react';
import { useAppUser } from '@/lib/AppUserContext';
import { rememberReturnPath } from '@/lib/authNavigation';
import { RUPIAH_NOTE, SELLIO_WHATSAPP, plansFor, rupiahAmount, sellioWhatsAppUrl } from '@/lib/plans';
import { usePlanRegion } from '@/lib/usePlanRegion';
import { PLANS_ON_WEBSITE, isNativeApp, outsideLinkProps, sellsPlans } from '@/lib/nativeApp';
import { PLAY_CARRIES_INVITE, androidBrowser, playStoreLink } from '@/lib/appStores';
import { forgetReferral, keepReferral, keptReferral, referralCode, referralCodeInfo, whatsAppLink, withReferral } from '@/lib/referral';
import { BRAND_GRADIENT, LOGO_URL } from '@/components/explore/shared';
import TornTicket from '@/components/refer/TornTicket';
import GooglePlayBadge, { GOOGLE_PLAY_LEGAL } from '@/components/refer/GooglePlayBadge';
import AppLanguageSwitch from '@/components/ui-custom/AppLanguageSwitch';
import { useAppText, N_ } from '@/lib/appText';

// The invite page, sellio.sg/r/CODE: who invited them, the code applied, and how to start. Alvin,
// 3 Dec 2026 ("Your ticket", option 1 of the mockups): in the app's look (Explore's grey page and
// header, white cards, Sellio's blue-to-purple buttons), not the orange-pink page it was. Its top
// is the stub the inviting shop tears off Me's pass (components/refer/TornTicket.jsx), from the
// other side: who sent it and the code, applied. Then "How will you sell?": a free home shop, or a
// business with the 7-day trial and its plans (open from the start for a business's invitation;
// a home shop's invitation shows the home shop first). The code is kept on this device for 60
// days (lib/referral.js), so the plan buttons here and on the landing page carry it into Stripe's
// checkout; an owner who already sells from home logs in and moves their shop to a business plan
// with the code filled in. Signed out, so it reads only referral_code_info: the shop's name and
// logo, the owner's first name, and their WhatsApp if they chose to show it. A distributor's code
// earns a commission, any other shop's earns Sellio Coins (the line at the bottom says which).
// Alvin, 3 Dec 2026 (choice A, option 1): on an Android phone in a browser, "Get the Sellio app"
// comes first, under the stub: Google Play, with the code passed along (lib/appStores.js; on only
// once the Play version that reads it is out), and the browser's sign-up still below.

// Explore's page and header (pages/Explore.jsx): a grey page under a wash of the visitor's colour.
const PAGE_BG = '#f3f4f7';
const WASH = 'linear-gradient(rgba(255,255,255,0.88), rgba(255,255,255,0.88)), var(--color-wash, linear-gradient(135deg, #fb923c 0%, #e0449a 50%, #8b2fc9 100%))';
const WASH_FADE = 'linear-gradient(to bottom, #000 0%, transparent 100%)';
const CARD = 'bg-white rounded-2xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const CHIP = 'h-[22px] px-2 rounded-full inline-flex items-center text-[11.5px] font-bold flex-shrink-0';
const MAIN_BUTTON = 'h-[46px] rounded-[13px] text-white text-[15px] font-bold inline-flex items-center justify-center gap-1.5';
const QUIET_BUTTON = 'h-[46px] rounded-[13px] bg-white ring-1 ring-inset ring-slate-200 text-slate-900 text-[15px] font-bold inline-flex items-center justify-center gap-1.5';

const HIGHLIGHTS = [
  N_('POS counter, QR ordering and storefront'),
  N_('Kitchen display and receipt printing'),
  N_('Reports and Sellio AI tools'),
];
const money = (amount) => `S$${Number(amount).toLocaleString('en-SG')}`;
const sellioNumber = `+${SELLIO_WHATSAPP.slice(0, 2)} ${SELLIO_WHATSAPP.slice(2, 6)} ${SELLIO_WHATSAPP.slice(6)}`;

function Avatar({ info }) {
  const [broken, setBroken] = useState(false);
  const letter = (info.shopName || info.firstName || 'S').trim().charAt(0).toUpperCase();
  if (info.logoUrl && !broken) {
    return <img src={info.logoUrl} alt="" onError={() => setBroken(true)} className="w-11 h-11 rounded-[14px] object-cover bg-white ring-1 ring-slate-900/5 flex-shrink-0" />;
  }
  return (
    <span aria-hidden="true" className="w-11 h-11 rounded-[14px] text-white text-lg font-extrabold flex items-center justify-center flex-shrink-0" style={{ background: BRAND_GRADIENT }}>
      {letter}
    </span>
  );
}

// Selling from home, free (Alvin, 24 Nov 2026: any shop's code brings in home sellers too, and
// earns its owner coins). Signed out, /Join makes the account first; signed in, /Account opens the
// shop. The code goes along (?ref=), so it isn't lost if the phone opens the Sellio app instead.
function HomeCard({ t, signedIn, code }) {
  return (
    <section className={`${CARD} flex flex-col gap-3`} data-testid="invite-home-shop">
      <div className="flex items-center gap-3">
        <span className="sellio-pass-gift"><House className="w-5 h-5" aria-hidden="true" /></span>
        <h3 className="flex-1 min-w-0 text-[17px] leading-[22px] font-extrabold text-slate-900">{t('Sell from home')}</h3>
        <span className={`${CHIP} text-emerald-700 bg-emerald-100`}>{t('Free')}</span>
      </div>
      <p className="text-sm leading-5 text-slate-600">{t('Open a home shop on Sellio for free: your own shop page, orders and chats with buyers. The code stays applied.')}</p>
      <Link to={`${signedIn ? '/Account' : '/Join'}${code ? `?ref=${encodeURIComponent(code)}` : ''}`} className={MAIN_BUTTON} style={{ background: BRAND_GRADIENT }} data-testid="invite-home-shop-start">
        {t('Open a free home shop')}
      </Link>
    </section>
  );
}

// A business: what Sellio does, then its plans with the 7-day trial, each carrying the code
// (client_reference_id ref_CODE). In an app that doesn't sell plans (lib/nativeApp.js): the
// website's line instead.
function BusinessCard({ t, code, open, onToggle }) {
  const selling = sellsPlans();
  const plansId = useId();
  const [yearly, setYearly] = useState(false);
  const region = usePlanRegion();
  const plans = plansFor(region);
  return (
    <>
      <section className={`${CARD} flex flex-col gap-3`} data-testid="invite-business">
        <div className="flex items-center gap-3">
          <span className="sellio-pass-gift"><Store className="w-5 h-5" aria-hidden="true" /></span>
          <h3 className="flex-1 min-w-0 text-[17px] leading-[22px] font-extrabold text-slate-900">{t('Run a business')}</h3>
          <span className={`${CHIP} text-violet-700 bg-violet-100`}>{t('7 days free')}</span>
        </div>
        <p className="text-sm leading-5 text-slate-600">{t('One app for your counter, table QR ordering, kitchen display and receipts. Try any plan free for 7 days.')}</p>
        <ul className="flex flex-col gap-1.5">
          {HIGHLIGHTS.map((line) => (
            <li key={line} className="flex items-center gap-2 text-sm leading-5 text-slate-700">
              <CircleCheck className="w-[18px] h-[18px] flex-shrink-0 text-blue-600" aria-hidden="true" />{t(line)}
            </li>
          ))}
        </ul>
        {selling ? (
          <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={plansId} className={QUIET_BUTTON} data-testid="invite-plans-toggle">
            {open ? t('Hide plans') : t('See plans and prices')}
            <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        ) : (
          <p className="text-sm leading-5 font-semibold text-slate-500">{t(PLANS_ON_WEBSITE)}</p>
        )}
      </section>
      {selling && open && (
        <div id={plansId} className="flex flex-col gap-3" data-testid="invite-plans">
          <div role="radiogroup" aria-label={t('Billing')} className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#e9ebf0]">
            {[[false, t('Monthly')], [true, `${t('Yearly')} · ${t('2 months free')}`]].map(([isYearly, label]) => (
              <button
                key={String(isYearly)}
                type="button"
                role="radio"
                aria-checked={yearly === isYearly}
                onClick={() => setYearly(isYearly)}
                className={`min-h-10 px-1 rounded-full text-[13px] leading-[17px] font-bold ${yearly === isYearly ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.12)]' : 'text-slate-500'}`}
              >
                {label}
              </button>
            ))}
          </div>
          {plans.map((plan) => {
            const featured = plan.key === 'growth';
            const price = yearly ? plan.yearly : plan.monthly;
            const href = withReferral(yearly ? plan.links.yearly : plan.links.monthly, code);
            const features = plan.features.filter((f) => !/^Everything in /.test(f)).slice(0, 3);
            return (
              <article
                key={plan.key}
                className="bg-white rounded-2xl p-4 flex flex-col gap-2.5"
                style={{ boxShadow: featured ? '0 0 0 2px rgb(147 51 234 / 0.55), 0 10px 22px -14px rgb(88 28 135 / 0.45)' : '0 1px 2px rgba(15,23,42,0.04)' }}
                data-plan={plan.key}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[17px] leading-[22px] font-extrabold text-slate-900">{plan.name}</h4>
                  {featured && <span className={`${CHIP} text-violet-700 bg-violet-100`}>{t('Most Popular')}</span>}
                </div>
                <p className="flex items-baseline gap-1">
                  <span className="text-[28px] leading-8 font-extrabold text-slate-900">{money(price)}</span>
                  <span className="text-sm text-slate-500">{yearly ? t('/year') : t('/month')}</span>
                  <span className="ml-auto text-[13px] text-slate-500">
                    {yearly ? t('or {price}/month', { price: money(plan.monthly) }) : t('or {price}/year', { price: money(plan.yearly) })}
                  </span>
                </p>
                {region === 'ID' && <p className="text-xs font-medium -mt-1.5 text-slate-500" data-testid="plan-rupiah">{t(RUPIAH_NOTE, { amount: rupiahAmount(price) })}</p>}
                <ul className="flex flex-col gap-1.5">
                  {features.map((feature) => (
                    <li key={feature} className="flex items-center gap-2 text-sm leading-5 text-slate-700">
                      <Check className="w-4 h-4 text-emerald-700 flex-shrink-0" strokeWidth={2.5} aria-hidden="true" />{t(feature)}
                    </li>
                  ))}
                </ul>
                <a
                  {...outsideLinkProps(href)}
                  className={featured ? MAIN_BUTTON : QUIET_BUTTON}
                  style={featured ? { background: BRAND_GRADIENT } : undefined}
                  data-testid="invite-trial"
                >
                  {t('Start 7-day free trial')}<ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                </a>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

export default function ReferralInvite() {
  const { t, textKey, language } = useAppText('signup');
  const { code: rawCode } = useParams();
  const code = referralCode(rawCode);
  const { appUser } = useAppUser() || {};
  const [info, setInfo] = useState(null);
  const [state, setState] = useState(code ? 'loading' : 'missing'); // loading | ready | missing | error
  const [plansOpen, setPlansOpen] = useState(null); // null: open for a business's invitation

  const load = useCallback(async () => {
    if (!code) { setState('missing'); return; }
    setState('loading');
    try {
      const answer = await referralCodeInfo(code);
      if (answer?.found) {
        keepReferral(answer);
        setInfo(answer);
        setState('ready');
      } else {
        // A code that no longer works (paused or closed): don't carry it into a checkout.
        if (keptReferral()?.code === code) forgetReferral();
        setState('missing');
      }
    } catch {
      setState('error');
    }
  }, [code]);
  useEffect(() => { load(); }, [load]);

  const name = info?.firstName || info?.shopName || '';
  useEffect(() => {
    const previous = document.title;
    document.title = state === 'ready' && name ? `${t('{name} invited you to Sellio', { name })} · Sellio` : 'Sellio';
    return () => { document.title = previous; };
  }, [state, name, textKey]); // eslint-disable-line react-hooks/exhaustive-deps

  let who = null;
  if (info?.firstName && info?.shopName) who = t('{name} from {shop}', { name: info.firstName, shop: info.shopName });
  else who = info?.shopName || info?.firstName || '';

  // Links on into Sellio carry the code (?ref=CODE, kept by App.jsx's ReferralCapture), so it
  // isn't lost when the phone opens them in the Sellio app rather than this browser.
  const refQuery = info?.code ? `?ref=${encodeURIComponent(info.code)}` : '';
  const homeSellerLink = appUser
    ? <Link to="/explore/me" className="font-bold text-blue-600">{t('Open Sellio')}</Link>
    : <Link to={`/Auth${refQuery}`} onClick={() => rememberReturnPath('/explore/me')} className="font-bold text-blue-600">{t('Log in')}</Link>;
  const showPlans = plansOpen ?? !info?.homeShop;
  // An Android phone in a browser, once Play passes the code along (lib/appStores.js)
  const [getApp] = useState(() => PLAY_CARRIES_INVITE && androidBrowser() && !isNativeApp());
  const home = info && <HomeCard t={t} signedIn={!!appUser} code={info.code} />;
  const business = info && <BusinessCard t={t} code={info.code} open={showPlans} onToggle={() => setPlansOpen(!showPlans)} />;

  return (
    <div className="min-h-screen relative" style={{ background: PAGE_BG }} data-testid="referral-invite">
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-40 pointer-events-none" style={{ background: WASH, WebkitMaskImage: WASH_FADE, maskImage: WASH_FADE }} />
      <header className="sticky top-0 z-30" style={{ paddingTop: 'env(safe-area-inset-top, 0px)', background: WASH }}>
        <div className="max-w-md mx-auto px-4 h-12 flex items-center gap-3">
          <a href="/" aria-label="Sellio" className="flex-shrink-0"><img src={LOGO_URL} alt="Sellio" className="h-9 w-auto object-contain" /></a>
          <div className="ml-auto flex items-center gap-2">
            <AppLanguageSwitch />
            {!appUser && (
              <Link to={`/Auth${refQuery}`} onClick={() => rememberReturnPath('/explore/me')} className="h-9 px-3 rounded-full text-sm font-semibold text-slate-700 inline-flex items-center hover:bg-white/60">
                {t('Log in')}
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="relative max-w-md mx-auto px-4 pt-3.5 pb-6 flex flex-col gap-3">
        {state === 'loading' && (
          <div className="py-24 flex justify-center"><Loader2 className="w-6 h-6 text-slate-400 animate-spin" /></div>
        )}

        {state === 'error' && (
          <section className={`${CARD} p-6 text-center`}>
            <p className="text-[15px] text-slate-600">{t('We couldn’t open this invite just now.')}</p>
            <button type="button" onClick={load} className="mt-3 h-10 px-4 rounded-full bg-white ring-1 ring-inset ring-slate-200 text-sm font-semibold text-slate-800 inline-flex items-center gap-1.5">
              <RefreshCw className="w-4 h-4" />{' '}{t('Try again')}
            </button>
          </section>
        )}

        {state === 'missing' && (
          <section className={`${CARD} p-6 text-center flex flex-col items-center`} data-testid="invite-missing">
            <p className="text-lg font-extrabold text-slate-900">{t('This invite link isn’t active.')}</p>
            <p className="mt-1 text-[15px] text-slate-600">{t('You can still try Sellio free for 7 days.')}</p>
            <a href="/#pricing" className={`${MAIN_BUTTON} mt-4 px-5`} style={{ background: BRAND_GRADIENT }}>{t('See plans')}</a>
          </section>
        )}

        {state === 'ready' && info && (
          <>
            <TornTicket aria-label={t('{who} invited you to Sellio.', { who })} data-testid="invite-from">
              <div className="flex items-center gap-3">
                <Avatar info={info} />
                <p className="min-w-0 flex-1 text-[15px] leading-[21px] text-slate-900">{t('{who} invited you to Sellio.', { who: <b>{who}</b> })}</p>
              </div>
              <div className="sellio-ticket-perf" aria-hidden="true" />
              <div className="flex items-center gap-3">
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-1.5 text-[15px] leading-5 font-bold text-emerald-700" data-testid="invite-applied">
                    <CircleCheck className="w-4 h-4 flex-shrink-0" aria-hidden="true" />{t('Code applied')}
                  </span>
                  <span className="sellio-pass-stub-line">{t('It stays with you when you sign up.')}</span>
                </span>
                <span className="sellio-pass-code">
                  <span className="sellio-pass-code-label">{t('Code')}</span>
                  <span className="sellio-pass-code-value" data-testid="invite-code">{info.code}</span>
                </span>
              </div>
            </TornTicket>

            {getApp && (
              <>
                <section className={`${CARD} flex flex-col gap-3`} data-testid="invite-app">
                  <div className="flex items-center gap-3">
                    <span className="w-12 h-12 rounded-[14px] bg-white ring-1 ring-slate-900/10 flex items-center justify-center flex-shrink-0">
                      <img src={LOGO_URL} alt="" className="w-9 h-9 object-contain" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-[17px] leading-[22px] font-extrabold text-slate-900">{t('Get the Sellio app')}</h3>
                      <p className="text-[13px] leading-[18px] text-slate-500">{t('Free on Google Play')}</p>
                    </div>
                  </div>
                  <p className="text-sm leading-5 text-slate-600">{t('Open your shop in the app. Your code {code} goes with you.', { code: <b className="text-slate-900">{info.code}</b> })}</p>
                  {/* Google's own badge, not a button of ours (Alvin, 3 Dec 2026), in the page's language */}
                  <GooglePlayBadge
                    {...outsideLinkProps(playStoreLink(info.code))}
                    language={language}
                    alt={t('Get it on Google Play')}
                    className="self-center mt-1"
                    data-testid="invite-get-app"
                  />
                </section>
                <p className="text-center text-sm text-slate-500">
                  {t('or {link} below', { link: <a href="#how-to-sell" className="font-bold text-blue-600">{t('carry on in the browser')}</a> })}
                </p>
              </>
            )}

            <h2 id="how-to-sell" className="px-1 pt-2.5 text-xs leading-4 font-bold tracking-[0.06em] uppercase text-slate-500 scroll-mt-16">{t('How will you sell?')}</h2>
            {info.homeShop ? <>{home}{business}</> : <>{business}{home}</>}

            <section className={`${CARD} flex flex-col gap-3`}>
              <h3 className="text-[17px] leading-[22px] font-extrabold text-slate-900">{t('Want help setting up?')}</h3>
              {info.whatsapp ? (
                <>
                  <p className="text-sm leading-5 text-slate-600">{t('{name} can show you around and help you set up.', { name })}</p>
                  <a
                    {...outsideLinkProps(whatsAppLink(t('Hi {name}, I opened your Sellio invite (code {code}). Can you help me get started?', { name, code: info.code }), info.whatsapp))}
                    className="h-[46px] rounded-[13px] bg-slate-900 text-white text-[15px] font-bold inline-flex items-center justify-center gap-2"
                    data-testid="invite-whatsapp"
                  >
                    <MessageCircle className="w-[18px] h-[18px]" aria-hidden="true" />{' '}{t('WhatsApp {name}', { name })}
                  </a>
                  <p className="text-[13px] leading-[19px] text-slate-500">
                    {t('Or message Sellio on WhatsApp at {number}.', {
                      number: <a {...outsideLinkProps(sellioWhatsAppUrl(t('Hi, I’d like help setting up Sellio. My referral code is {code}.', { code: info.code })))} className="font-semibold text-blue-600">{sellioNumber}</a>,
                    })}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm leading-5 text-slate-600">{t('Message Sellio on WhatsApp and we’ll help you set up.')}</p>
                  <a
                    {...outsideLinkProps(sellioWhatsAppUrl(t('Hi, I’d like help setting up Sellio. My referral code is {code}.', { code: info.code })))}
                    className="h-[46px] rounded-[13px] bg-slate-900 text-white text-[15px] font-bold inline-flex items-center justify-center gap-2"
                  >
                    <MessageCircle className="w-[18px] h-[18px]" aria-hidden="true" />{' '}{t('WhatsApp Sellio')}
                  </a>
                </>
              )}
            </section>

            <p className="px-1 text-sm leading-[21px] text-slate-600">
              {t('Already selling from home on Sellio? {link} and move your shop to a business plan. The code stays applied.', { link: homeSellerLink })}
            </p>
            <p className="px-1 text-xs leading-[18px] text-slate-500" data-testid="invite-disclosure">
              {info.distributor === false
                ? t('{name} earns Sellio Coins if you join with this code. It costs you nothing.', { name })
                : t('{name} earns a commission from Sellio if you subscribe. Your price is the same.', { name })}
            </p>
          </>
        )}

        <footer className="mt-3 px-1 pt-3.5 border-t border-slate-200 flex flex-wrap gap-x-4 gap-y-2 text-[13px] text-slate-500">
          <span>sellio.sg</span>
          <Link to="/privacy" className="underline underline-offset-2">{t('Privacy')}</Link>
          <Link to="/terms" className="underline underline-offset-2">{t('Terms')}</Link>
          {getApp && state === 'ready' && info && (
            <p className="basis-full text-[11px] leading-4" data-testid="invite-play-legal">{GOOGLE_PLAY_LEGAL}</p>
          )}
        </footer>
      </main>
    </div>
  );
}
