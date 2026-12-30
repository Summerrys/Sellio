import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, EyeOff, Flag, Loader2, Mail, MapPinOff, PauseCircle, Phone, RefreshCw, Search, ShieldAlert, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAppUser } from '@/lib/AppUserContext';
import { useSellioAdminPage } from '@/lib/myRoles';
import { showError } from '@/lib/plainError';
import { findShops, itemsAreFine, pauseShop, putItemBack, putPlaceBack, putShopBack, shopsToCheck, takeOffSale } from '@/lib/adminShops';
import { ItemImage, ShopAvatar, formatPrice } from '@/components/explore/shared';
import ExploreTabBar, { TAB_BAR_SPACE } from '@/components/explore/ExploreTabBar';

// /admin/shops — Admin → Shops to check, for Sellio's admins (Alvin, 30 Dec 2026: "As admin I would need to be able to
// remove a shop from the map too just in case the shop is selling something contraband. Make use of the AI to detect
// when any contraband items are listed to inform admin so that I can remove the shop temporary to investigate first").
// The AI only flags, and shoppers report (components/explore/SellerSheet.jsx): a shop is paused, an item taken off sale, and
// either put back, by a person. English only: it's for Sellio's own team.

const day = (when) => new Date(when).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
const clock = (when) => new Date(when).toLocaleTimeString('en-SG', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Singapore' });
const at = (when) => (day(when) === day(Date.now()) ? `today, ${clock(when)}` : day(when));
const kindOf = (shop) => [shop.type === 'merchant' ? 'Shop' : 'Home seller', shop.area].filter(Boolean).join(' · ');
const KIND = { vape: 'vape', tobacco: 'tobacco', drugs: 'drugs', medicine: 'medicine', gum: 'chewing gum', weapon: 'weapon', fake: 'fake', wildlife: 'protected wildlife', jammer: 'signal jammer', adult: 'obscene item', accounts: 'accounts or SIM cards', alcohol: 'alcohol', animal: 'live animal', other: 'other' };
const people = (n) => (n === 1 ? '1 shopper' : `${n} shoppers`);
const labelOf = (item) => (item.level === 'reported' ? `Reported by ${people(item.reports?.length || 1)}` : `${item.level === 'licence' ? 'May need a licence' : item.sure ? 'Can’t be sold' : 'Might not be allowed'}: ${KIND[item.kind] || 'other'}`);
const REPORTED = { banned: 'Not allowed to be sold', fake: 'A fake', scam: 'Looks like a scam', misleading: 'Not as described', offensive: 'Offensive', other: 'Something else' };
const quoted = (items) => items.map((i) => `“${i.name}”`).join(', ');

const BTN = 'h-10 px-4 rounded-full text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40';
const Plain = (props) => <button type="button" {...props} className={`${BTN} border border-slate-200 bg-white text-slate-700 ${props.className || ''}`} />;
const Quiet = (props) => <button type="button" {...props} className={`${BTN} text-slate-600`} />;
const Dark = (props) => <button type="button" {...props} className={`${BTN} bg-slate-900 text-white ${props.className || ''}`} />;
const Spin = ({ on }) => (on ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : null);

function Card({ title, count, note, children, ...rest }) {
  return (
    <section className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100" {...rest}>
      <div className="px-4 pt-3.5 pb-2.5">
        <h2 className="m-0 text-[15px] font-bold text-slate-900">{title}{count === undefined ? '' : ` (${count})`}</h2>
        {note && <p className="m-0 mt-0.5 text-[12.5px] leading-[17px] text-slate-500">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function ShopLine({ shop, children, chip }) {
  return (
    <div className="flex items-center gap-3">
      <ShopAvatar name={shop.name} logo={shop.logo_url} size={36} />
      <div className="flex-1 min-w-0">
        <p className="m-0 text-[15px] leading-5 font-semibold text-slate-900 truncate">{shop.name}</p>
        <p className="m-0 text-[13px] leading-[18px] text-slate-500 truncate">{kindOf(shop)}</p>
        {children}
      </div>
      {chip}
    </div>
  );
}

// What shoppers said about it. Only Sellio's admins see who.
function Reports({ item }) {
  const list = item.reports || [];
  if (!list.length) return null;
  return (
    <div className="mt-1.5 rounded-xl bg-slate-50 px-3 py-2 text-[13px] leading-[18px] text-slate-700" data-testid={`reports-${item.id}`}>
      {item.level !== 'reported' && <p className="m-0 mb-1 font-semibold text-slate-800">Reported by {people(list.length)}</p>}
      {list.map((r, i) => (
        <p key={i} className="m-0 mt-1.5 first:mt-0 break-words"><b className="font-semibold text-slate-800">{REPORTED[r.reason] || 'Something else'}</b>{r.details ? `: “${r.details}”` : ''}
          <span className="block mt-0.5 text-[12px] leading-4 text-slate-500">{r.by || 'Someone who has left Sellio'} · {at(r.at)}{r.email && r.email !== r.by && <span className="block break-all select-all">{r.email}</span>}</span></p>
      ))}
    </div>
  );
}

// What the AI saw, and why it stopped at it; or what shoppers reported. off: takes the one item off sale.
function FlaggedItem({ item, currency, off = null }) {
  const banned = item.level === 'banned', reported = item.level === 'reported';
  return (
    <div className="flex gap-3" data-testid={`flag-${item.id}`}>
      <ItemImage src={item.photo} name={item.name} rounded="rounded-xl" className="w-[84px] h-[84px] text-2xl flex-shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="m-0 text-[14.5px] leading-[19px] font-semibold text-slate-900 break-words">{item.name} <span className="font-normal text-slate-500">{formatPrice(item.price, currency)}</span></p>
        <p className={`m-0 mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-semibold ${banned ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>
          {reported ? <Flag className="w-3.5 h-3.5" aria-hidden="true" /> : <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />}{labelOf(item)}
        </p>
        {!reported && <p className="m-0 mt-1 text-[13px] leading-[18px] text-slate-600 break-words">{item.reason}</p>}
        <Reports item={item} />
        <p className="m-0 mt-1 text-[12px] leading-4 text-slate-500 flex items-center gap-1">
          {item.hidden && <EyeOff className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />}
          {item.gone ? 'Deleted by the seller' : item.hidden ? 'Hidden until you decide' : 'Still on sale'} · listed {at(item.listed_at)}
        </p>
        {item.changed && <p className="m-0 mt-1 text-[12px] leading-4 text-slate-500">The seller has changed it since. This is how it was.</p>}
        {item.description && (
          <details className="group mt-1">
            <summary className="inline-flex items-center gap-1 cursor-pointer list-none py-1 text-[12.5px] font-semibold text-slate-600">What the seller wrote<ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" aria-hidden="true" /></summary>
            <p className="m-0 text-[13px] leading-[18px] text-slate-700 whitespace-pre-wrap break-words">{item.description}</p>
          </details>
        )}
        {off && !item.gone && <button type="button" onClick={() => off(item)} className="mt-0.5 -ml-1 px-1 min-h-[36px] inline-flex items-center text-[13px] font-semibold text-slate-700 underline underline-offset-2" data-testid={`off-sale-${item.id}`}>{item.hidden ? 'Keep it off sale' : 'Take it off sale'}</button>}
      </div>
    </div>
  );
}

// (a step that opens under a button is brought into view, clear of the bottom bar)
function Step({ children, ...rest }) {
  const box = useRef(null);
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, []);
  return <div ref={box} className="mt-3 rounded-xl bg-slate-50 border border-slate-200 p-3 scroll-mb-36" {...rest}>{children}</div>;
}

function PauseStep({ shop, items = [], busy, onCancel, onPause }) {
  const [note, setNote] = useState(items.length ? `We’re checking ${items.length > 1 ? 'some items' : 'an item'} in your shop: ${items.map((i) => i.name).join(', ')}.` : 'We’re checking your shop.');
  return (
    <Step data-testid="pause-step">
      <p className="m-0 text-[13.5px] leading-[19px] text-slate-700"><b className="text-slate-900">Pause {shop.name}?</b> It goes off the map, Explore and the game, its page says “Store unavailable”, and it takes no online orders. Nothing is deleted.</p>
      <label className="block mt-3 text-[12px] font-semibold text-slate-600" htmlFor={`note-${shop.tenant_id}`}>What the owner is told</label>
      <textarea id={`note-${shop.tenant_id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={300}
        className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-[14px] leading-5 text-slate-800 resize-none focus:outline-none focus:ring-2 focus:ring-slate-200" />
      <div className="mt-2 flex gap-2 justify-end">
        <Quiet onClick={onCancel} disabled={busy}>Cancel</Quiet>
        <Dark onClick={() => onPause(note)} disabled={busy} data-testid="pause-confirm"><Spin on={busy} />Pause shop</Dark>
      </div>
    </Step>
  );
}

function ToCheck({ shop, busy, act, asked }) {
  const [pausing, setPausing] = useState(asked), [taking, setTaking] = useState(null), box = useRef(null);
  useEffect(() => { if (asked) { setPausing(true); } }, [asked]);
  const { items } = shop;
  return (
    <article ref={box} className="px-4 py-3.5 scroll-mt-3" data-testid={`check-${shop.tenant_id}`}>
      <ShopLine shop={shop} chip={<span className="self-start rounded-full bg-emerald-50 px-2 py-0.5 text-[12px] font-semibold text-emerald-700">Open</span>} />
      <div className="mt-3 space-y-3">{items.map((i) => <FlaggedItem key={i.id} item={i} currency={shop.currency} off={busy || pausing ? null : setTaking} />)}</div>
      {taking && !pausing ? (
        <Step data-testid="take-step">
          <p className="m-0 text-[13.5px] leading-[19px] text-slate-700"><b className="text-slate-900">Take “{taking.name}” off sale?</b> Shoppers can’t see it or buy it, and {shop.name} is told. The rest of the shop stays open. You can put it back.</p>
          <div className="mt-2.5 flex gap-2 justify-end">
            <Quiet onClick={() => setTaking(null)} disabled={busy}>Cancel</Quiet>
            <Dark disabled={busy} onClick={() => act(shop, () => takeOffSale([taking.id]), `“${taking.name}” is off sale.`, () => setTaking(null))} data-testid="take-confirm"><Spin on={busy} />Take off sale</Dark>
          </div>
        </Step>
      ) : pausing ? <PauseStep shop={shop} items={items} busy={busy} onCancel={() => setPausing(false)} onPause={(note) => act(shop, () => pauseShop(shop.tenant_id, note), `${shop.name} is paused.`)} /> : (
        <div className="mt-3 flex gap-2">
          <Plain className="flex-1" disabled={busy} onClick={() => act(shop, () => itemsAreFine(items.map((i) => i.id)), 'Marked as fine.')} data-testid="check-fine"><Spin on={busy} />{busy ? '' : <ShieldCheck className="w-4 h-4" aria-hidden="true" />}It’s fine</Plain>
          <Dark className="flex-1" disabled={busy} onClick={() => setPausing(true)} data-testid="check-pause"><PauseCircle className="w-4 h-4" aria-hidden="true" />Pause shop</Dark>
        </div>
      )}
    </article>
  );
}

function Paused({ shop, busy, act }) {
  const [asking, setAsking] = useState(false), [keepOff, setKeepOff] = useState(true);
  const items = shop.items || [];
  return (
    <article className="px-4 py-3.5" data-testid={`paused-${shop.tenant_id}`}>
      <ShopLine shop={shop} chip={!asking && <Plain onClick={() => setAsking(true)} disabled={busy} data-testid="paused-back">Put back</Plain>}>
        <p className="m-0 mt-0.5 text-[13px] leading-[18px] text-slate-600">Paused {at(shop.paused_at)}</p>
      </ShopLine>
      {items.length > 0 && <div className="mt-3 space-y-3">{items.map((i) => <FlaggedItem key={i.id} item={i} currency={shop.currency} />)}</div>}
      {shop.owner && (
        <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2.5 text-[13px] leading-[19px] text-slate-600">
          <p className="m-0"><b className="font-semibold text-slate-800">{shop.owner.name}</b> · on Sellio since {day(shop.since)}</p>
          <p className="m-0 mt-0.5 flex flex-wrap gap-x-3">
            <span className="inline-flex items-center gap-1.5 min-w-0"><Mail className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" /><span className="break-all select-all">{shop.owner.email}</span></span>
            {shop.owner.phone && <span className="inline-flex items-center gap-1.5"><Phone className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" /><span className="select-all">{shop.owner.phone}</span></span>}
          </p>
          {items.length > 0 && <p className="m-0 mt-0.5">{shop.orders ? `${shop.orders} ${shop.orders === 1 ? 'order has' : 'orders have'} ${items.length > 1 ? 'these items' : 'this item'}.` : `No orders for ${items.length > 1 ? 'these items' : 'this item'}.`}</p>}
        </div>
      )}
      {asking && (
        <Step data-testid="back-step">
          <p className="m-0 text-[13.5px] leading-[19px] text-slate-700"><b className="text-slate-900">Put {shop.name} back?</b> Shoppers see it and can order straight away, and its owner gets an alert.</p>
          {items.length > 0 && (
            <label className="mt-2.5 flex items-start gap-2.5 text-[13.5px] leading-[19px] text-slate-700">
              <input type="checkbox" checked={keepOff} onChange={(e) => setKeepOff(e.target.checked)} className="mt-0.5 w-[18px] h-[18px] accent-slate-900 flex-shrink-0" />
              <span>Keep {quoted(items)} off sale</span>
            </label>
          )}
          <div className="mt-2.5 flex gap-2 justify-end">
            <Quiet onClick={() => setAsking(false)} disabled={busy}>Cancel</Quiet>
            <Dark disabled={busy} onClick={() => act(shop, () => putShopBack(shop.tenant_id, items.length > 0 && keepOff), `${shop.name} is back on sale.`)} data-testid="back-confirm"><Spin on={busy} />Put back</Dark>
          </div>
        </Step>
      )}
    </article>
  );
}

function OffSale({ item, busy, act }) {
  const [asking, setAsking] = useState(false);
  return (
    <article className="px-4 py-3.5" data-testid={`sale-${item.id}`}>
      <div className="flex items-center gap-3">
        <ItemImage src={item.photo} name={item.name} rounded="rounded-lg" className="w-11 h-11 text-base flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="m-0 text-[14.5px] leading-5 font-semibold text-slate-900 truncate">{item.name}</p>
          <p className="m-0 text-[13px] leading-[18px] text-slate-500 truncate">{item.shop}</p>
          <p className="m-0 text-[13px] leading-[18px] text-slate-600">Off since {day(item.off_at)}</p>
        </div>
        {!asking && <Plain onClick={() => setAsking(true)} disabled={busy}>Put back</Plain>}
      </div>
      {asking && (
        <Step>
          <p className="m-0 text-[13.5px] leading-[19px] text-slate-700">Put “{item.name}” back on sale? {item.shop} gets an alert.</p>
          <div className="mt-2.5 flex gap-2 justify-end">
            <Quiet onClick={() => setAsking(false)} disabled={busy}>Cancel</Quiet>
            <Dark disabled={busy} onClick={() => act({ tenant_id: item.id }, () => putItemBack(item.id), `“${item.name}” is back on sale.`)}><Spin on={busy} />Put back</Dark>
          </div>
        </Step>
      )}
    </article>
  );
}

function OffMap({ shop, busy, act }) {
  const [asking, setAsking] = useState(false);
  return (
    <article className="px-4 py-3.5" data-testid={`off-${shop.tenant_id}`}>
      <ShopLine shop={shop} chip={!asking && <Plain onClick={() => setAsking(true)} disabled={busy}>Put back</Plain>}>
        <p className="m-0 mt-0.5 text-[13px] leading-[18px] text-slate-600 flex items-center gap-1"><MapPinOff className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />Off since {day(shop.off_at)}</p>
      </ShopLine>
      {asking && (
        <Step>
          <p className="m-0 text-[13.5px] leading-[19px] text-slate-700">Put {shop.name}’s pin back? Only do this when the seller has asked. The owner gets an alert.</p>
          <div className="mt-2.5 flex gap-2 justify-end">
            <Quiet onClick={() => setAsking(false)} disabled={busy}>Cancel</Quiet>
            <Dark disabled={busy} onClick={() => act(shop, () => putPlaceBack(shop.tenant_id), `${shop.name} is back on the map.`)}><Spin on={busy} />Put back</Dark>
          </div>
        </Step>
      )}
    </article>
  );
}

function FindShop({ busyId, act, first }) {
  const [words, setWords] = useState(''), [found, setFound] = useState(null), [pausing, setPausing] = useState(first?.tenant_id || null);
  useEffect(() => { if (first) { setFound([first]); setPausing(first.tenant_id); } }, [first]);
  useEffect(() => {
    const q = words.trim();
    if (q.length < 2) { if (words) setFound(null); return undefined; }
    let live = true;
    const id = setTimeout(() => findShops(q).then((list) => { if (live) setFound(list); }, (e) => { if (live) showError(e, 'Couldn’t search just now'); }), 250);
    return () => { live = false; clearTimeout(id); };
  }, [words]);
  return (
    <Card title="Pause another shop" data-testid="find-shop">
      <div className="px-4 py-3">
        <label className="flex items-center gap-2 h-11 px-3 rounded-xl border border-slate-200 focus-within:ring-2 focus-within:ring-slate-200">
          <Search className="w-4 h-4 text-slate-400 flex-shrink-0" aria-hidden="true" />
          <input value={words} onChange={(e) => setWords(e.target.value)} placeholder="Shop name" aria-label="Shop name" className="flex-1 min-w-0 bg-transparent text-[15px] outline-none" data-testid="find-shop-words" />
        </label>
      </div>
      {found && found.length === 0 && <p className="m-0 px-4 py-3 text-sm text-slate-500">No shop by that name.</p>}
      {found?.map((shop) => (
        <article key={shop.tenant_id} className="px-4 py-3.5">
          <ShopLine shop={shop} chip={pausing === shop.tenant_id ? null : shop.paused ? <span className="text-[13px] font-semibold text-slate-500">Paused</span> : <Plain onClick={() => setPausing(shop.tenant_id)} disabled={busyId === shop.tenant_id} data-testid="find-pause">Pause</Plain>} />
          {pausing === shop.tenant_id && !shop.paused && (
            <PauseStep shop={shop} busy={busyId === shop.tenant_id} onCancel={() => setPausing(null)}
              onPause={(note) => act(shop, () => pauseShop(shop.tenant_id, note), `${shop.name} is paused.`, () => { setPausing(null); setWords(''); setFound(null); })} />
          )}
        </article>
      ))}
    </Card>
  );
}

const LOOKS_FOR = [
  ['Can’t be sold: you get an alert, and it’s hidden at once if the AI is sure', 'Vapes, refills and shisha · cigarettes and tobacco · drugs · prescription medicines, contact lenses and beauty injections · chewing gum · guns, replicas, flick knives, stun guns, pepper spray and firecrackers · fakes and pirated copies · ivory and other protected wildlife · signal jammers · obscene items · bank accounts, SIM cards and logins'],
  ['May need a licence: only in this list', 'Alcohol from a home seller · live animals'],
];
function LooksFor() {
  return (
    <details className="group px-4 py-3">
      <summary className="flex items-center justify-between cursor-pointer list-none text-[13.5px] font-semibold text-slate-700">What the AI looks for<ChevronDown className="w-4 h-4 text-slate-400 transition-transform group-open:rotate-180" aria-hidden="true" /></summary>
      {LOOKS_FOR.map(([title, what]) => <p key={title} className="m-0 mt-2 text-[13px] leading-[19px] text-slate-600"><b className="block font-semibold text-slate-800">{title}</b>{what}</p>)}
      <p className="m-0 mt-2 text-[13px] leading-[19px] text-slate-600">It reads each item’s name, words, options and photos when it is added or changed. It doesn’t read chats.</p>
    </details>
  );
}

export default function ShopsAdmin() {
  const { appUser } = useAppUser() || {};
  const admin = useSellioAdminPage(appUser);
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState('loading'); // loading | denied | error | ready
  const [lists, setLists] = useState({ to_check: [], paused: [], off_sale: [], off_map: [], unchecked: 0 });
  const [busyId, setBusyId] = useState(null);
  const [asked, setAsked] = useState(null); // the shop whose "Pause this shop" was tapped on the map…
  const [first, setFirst] = useState(null); // …when the AI hasn't flagged it
  const load = useCallback(() => shopsToCheck().then((next) => { setLists(next); setState('ready'); }, () => setState((now) => (now === 'ready' ? now : 'error'))), []);

  useEffect(() => { const previous = document.title; document.title = 'Shops to check · Sellio'; return () => { document.title = previous; }; }, []);
  useEffect(() => { if (admin === null) setState('loading'); else if (!admin) setState('denied'); else load(); }, [admin, load]);
  const wanted = params.get('pause');
  useEffect(() => {
    if (!wanted || state !== 'ready') return;
    setParams({}, { replace: true });
    setAsked(wanted);
    if (!lists.to_check.some((s) => s.tenant_id === wanted) && !lists.paused.some((s) => s.tenant_id === wanted)) findShops(wanted).then((l) => setFirst(l.find((s) => s.tenant_id === wanted) || null), () => {});
  }, [wanted, state, lists, setParams]);

  const act = async (shop, how, done, after) => {
    if (busyId) return;
    setBusyId(shop.tenant_id);
    try { await how(); toast.success(done); after?.(); await load(); } catch (e) { showError(e, 'That didn’t work'); } finally { setBusyId(null); }
  };
  const each = (shop) => ({ shop, act, busy: busyId === shop.tenant_id });
  return (
    <div className="min-h-screen bg-slate-50" data-testid="shops-admin">
      <header className="bg-slate-50" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
        <div className="max-w-xl mx-auto px-5 pt-4">
          <h1 className="m-0 text-[28px] leading-[34px] font-extrabold text-slate-900">Shops to check</h1>
          <p className="mt-0.5 mb-0 text-sm text-slate-600">Items the AI flagged or shoppers reported. Only you can pause a shop.</p>
        </div>
      </header>
      <main className="max-w-xl mx-auto px-5 pt-3 space-y-3" style={{ paddingBottom: `calc(${TAB_BAR_SPACE} + 24px)` }}>
        {state === 'loading' && <div className="bg-white rounded-2xl border border-slate-200 p-8 flex justify-center"><Loader2 className="w-5 h-5 text-slate-400 animate-spin" /></div>}
        {state === 'denied' && <section className="bg-white rounded-2xl border border-slate-200 p-8 text-center"><p className="m-0 text-sm font-semibold text-slate-900">This page is for Sellio’s admins.</p></section>}
        {state === 'error' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
            <p className="m-0 text-sm text-slate-600">We couldn’t load the shops just now.</p>
            <button type="button" onClick={load} className="mt-3 h-9 px-4 rounded-full border border-slate-200 text-sm font-semibold text-slate-700 inline-flex items-center gap-1.5"><RefreshCw className="w-4 h-4" /> Try again</button>
          </div>
        )}
        {state === 'ready' && (
          <>
            <Card title="To check" count={lists.to_check.length} data-testid="to-check">
              {lists.unchecked > 0 && <p className="m-0 px-4 py-3 text-[13px] leading-[18px] font-semibold text-amber-800" data-testid="unchecked">{lists.unchecked === 1 ? '1 item hasn’t' : `${lists.unchecked} items haven’t`} been checked: the AI isn’t answering.</p>}
              {lists.to_check.length === 0 && <p className="m-0 px-4 py-4 text-sm text-slate-500">Nothing to check.</p>}
              {lists.to_check.map((shop) => <ToCheck key={shop.tenant_id} asked={asked === shop.tenant_id} {...each(shop)} />)}
              <LooksFor />
            </Card>
            {lists.paused.length > 0 && <Card title="Paused by Sellio" count={lists.paused.length} note="Shoppers can’t see these or order from them." data-testid="paused">{lists.paused.map((shop) => <Paused key={shop.tenant_id} {...each(shop)} />)}</Card>}
            {lists.off_sale.length > 0 && <Card title="Taken off sale" count={lists.off_sale.length} note="Their shops are open." data-testid="off-sale">{lists.off_sale.map((item) => <OffSale key={item.id} item={item} act={act} busy={busyId === item.id} />)}</Card>}
            <FindShop busyId={busyId} act={act} first={first} />
            {lists.off_map.length > 0 && <Card title="Off the map" count={lists.off_map.length} note="Taken off by the seller. Still on sale in Explore." data-testid="off-map">{lists.off_map.map((shop) => <OffMap key={shop.tenant_id} {...each(shop)} />)}</Card>}
          </>
        )}
      </main>
      <ExploreTabBar active="me" />
    </div>
  );
}
