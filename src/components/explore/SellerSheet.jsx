import React, { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ban, Check, ChevronRight, Flag, Loader2 } from 'lucide-react';
import { rememberReturnPath } from '@/lib/authNavigation';
import { englishText } from '@/lib/appText';
import { explainError } from '@/lib/plainError';
import { REPORT_REASONS, blockSeller, needsAccount, reportItem } from '@/lib/sellerBlocks';
import BottomSheet from './BottomSheet';
import { BRAND_GRADIENT, ItemImage, ShopAvatar } from './shared';

// The ⋯ on an item and in a chat, and the links on a shop's page: report the item to Sellio, or block its seller, which
// hides that seller from this account alone (Alvin, 30 Dec 2026). One sheet, a step at a time.
const BTN = 'h-12 rounded-[14px] text-[15px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50';

function Choice({ icon: Icon, label, detail, onClick, testId }) {
  return (
    <button type="button" onClick={onClick} data-testid={testId} className="w-full min-h-[64px] px-1 flex items-center gap-3.5 text-left active:bg-slate-50 rounded-xl">
      <span className="w-10 h-10 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center flex-shrink-0"><Icon className="w-5 h-5" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold text-slate-900 truncate">{label}</span>
        <span className="block text-[13px] leading-[18px] text-slate-500">{detail}</span>
      </span>
      <ChevronRight className="w-4 h-4 text-slate-300 flex-shrink-0" aria-hidden="true" />
    </button>
  );
}

/**
 * item: { id, name, image } or null (then only blocking is offered). shop: { id, name, slug, logo_url, type }. signedIn: false
 * asks them to log in first. start: 'more' (both), 'report' or 'block'. t: the t of the page that shows it. Once the seller is
 * blocked the sheet closes and the page says so (useBlockedSellers, BlockedSeller.jsx); onBlocked() for what else it does.
 */
export default function SellerSheet({ open, onClose, item = null, shop, signedIn = true, start = 'more', onBlocked, zIndex, t = englishText }) {
  const [step, setStep] = useState(start); // 'more' | 'report' | 'sent' | 'block' | 'signin'
  const [reason, setReason] = useState(null), [details, setDetails] = useState(''), [busy, setBusy] = useState(false), [note, setNote] = useState(null);
  const heading = useId(), first = item ? start : 'block';
  useEffect(() => { if (open) { setStep(signedIn ? first : first === 'more' ? 'more' : 'signin'); setReason(null); setDetails(''); setNote(null); setBusy(false); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (next) => { setNote(null); setStep(signedIn ? next : 'signin'); };

  const send = async () => {
    setBusy(true); setNote(null);
    try { await reportItem(item.id, reason, details); setStep('sent'); } catch (e) {
      if (needsAccount(e)) setStep('signin'); else setNote(explainError(e, { title: t('Couldn’t send your report'), t }));
    } finally { setBusy(false); }
  };
  const block = async () => {
    setBusy(true); setNote(null);
    try { await blockSeller(shop); onClose(); onBlocked?.(); } catch (e) { if (needsAccount(e)) setStep('signin'); else setNote(explainError(e, { title: t('Couldn’t block the seller'), t })); } finally { setBusy(false); }
  };

  const problem = note && <p role="alert" className="mt-3 mb-0 rounded-xl bg-red-50 px-3 py-2.5 text-[13px] leading-[18px] text-red-800"><b className="block">{note.title}</b>{note.description}</p>;
  const title = (words) => <h2 id={heading} className="m-0 text-[19px] leading-6 font-bold text-slate-900">{words}</h2>;
  const ready = reason && (reason !== 'other' || details.trim());
  return (
    <BottomSheet open={open} onClose={onClose} labelledBy={heading} zIndex={zIndex}
      footer={step === 'report' ? <button type="button" onClick={send} disabled={!ready || busy} className={`${BTN} w-full text-white`} style={{ background: BRAND_GRADIENT }} data-testid="report-send">{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}{t('Send report')}</button>
        : step === 'block' ? (
          <div className="flex gap-3">
            <button type="button" onClick={onClose} disabled={busy} className={`${BTN} flex-1 bg-slate-100 text-slate-800`}>{t('Cancel')}</button>
            <button type="button" onClick={block} disabled={busy} className={`${BTN} flex-1 bg-red-600 text-white`} data-testid="block-confirm">{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Ban className="w-4 h-4" aria-hidden="true" />}{t('Block seller')}</button>
          </div>
        ) : step === 'sent' ? <button type="button" onClick={onClose} className={`${BTN} w-full bg-slate-100 text-slate-800`}>{t('Done')}</button>
          : step === 'signin' ? <Link to="/Auth" onClick={() => rememberReturnPath(`${window.location.pathname}${window.location.search}`)} className={`${BTN} w-full text-white`} style={{ background: BRAND_GRADIENT }}>{t('Log in')}</Link> : null}
    >
      <div className="pt-3 pb-1" data-testid={`seller-sheet-${step}`}>
        {step === 'more' && (
          <>
            <h2 id={heading} className="sr-only">{item?.name || shop.name}</h2>
            <Choice icon={Flag} label={t('Report this item')} detail={t('Banned, fake or not as described')} onClick={() => go('report')} testId="choose-report" />
            <Choice icon={Ban} label={t('Block {shop}', { shop: shop.name })} detail={t('You won’t see this seller any more')} onClick={() => go('block')} testId="choose-block" />
          </>
        )}
        {step === 'report' && (
          <>
            {title(t('What’s wrong with it?'))}
            <div className="mt-3 flex items-center gap-3 rounded-xl bg-slate-50 p-2">
              <ItemImage src={item.image} name={item.name} className="w-11 h-11 text-base flex-shrink-0" rounded="rounded-lg" />
              <span className="min-w-0"><span className="block text-sm font-semibold text-slate-900 truncate">{item.name}</span><span className="block text-xs text-slate-500 truncate">{shop.name}</span></span>
            </div>
            <fieldset className="mt-2 border-0 p-0 m-0">
              <legend className="sr-only">{t('What’s wrong with it?')}</legend>
              {REPORT_REASONS.map(([value, label, example]) => (
                <label key={value} className="min-h-[54px] py-1.5 flex items-center gap-3 cursor-pointer">
                  <input type="radio" name={heading} value={value} checked={reason === value} onChange={() => setReason(value)} className="w-5 h-5 flex-shrink-0" style={{ accentColor: 'rgb(var(--color-primary, 59 130 246))' }} />
                  <span className="min-w-0"><span className="block text-[15px] leading-5 font-medium text-slate-900">{t(label)}</span><span className="block text-[13px] leading-[17px] text-slate-500">{t(example)}</span></span>
                </label>
              ))}
            </fieldset>
            <textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={2} maxLength={500} aria-label={t('More about it')} placeholder={reason === 'other' ? t('What’s wrong with it?') : t('Anything that helps us look into it (optional)')}
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-[15px] leading-5 text-slate-900 placeholder:text-slate-500 resize-none outline-none focus:ring-2 focus:ring-slate-200" data-testid="report-details" />
            <p className="mt-1.5 mb-0 text-[13px] leading-[18px] text-slate-500">{t('Sellio will look at it. The seller isn’t told who sent it.')}</p>
            {problem}
          </>
        )}
        {step === 'sent' && (
          <div className="text-center pt-2">
            <span className="mx-auto w-14 h-14 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center"><Check className="w-7 h-7" aria-hidden="true" /></span>
            <div className="mt-3">{title(t('Thanks for telling us'))}</div>
            <p className="mt-1.5 mb-0 text-sm leading-5 text-slate-600 [text-wrap:balance]">{t('We’ll look at it, and take it off sale if it breaks Sellio’s rules.')}</p>
            <button type="button" onClick={() => go('block')} className="mt-3 h-11 px-3 text-sm font-semibold text-slate-700 inline-flex items-center gap-2" data-testid="sent-block"><Ban className="w-4 h-4" aria-hidden="true" />{t('Block {shop} too', { shop: shop.name })}</button>
          </div>
        )}
        {step === 'block' && (
          <>
            <div className="flex items-center gap-3"><ShopAvatar name={shop.name} logo={shop.logo_url} size={44} />{title(t('Block {shop}?', { shop: shop.name }))}</div>
            <p className="mt-3 mb-0 text-[15px] leading-[21px] text-slate-700">{t('You won’t see their shop, items or chats. Everyone else still does, and the seller isn’t told.')}</p>
            <p className="mt-2 mb-0 text-[13px] leading-[18px] text-slate-500">{t('Your orders with them stay in My purchases. You can undo this in Me › Blocked sellers.')}</p>
            {problem}
          </>
        )}
        {step === 'signin' && (
          <>
            {title(t('Log in first'))}
            <p className="mt-1.5 mb-0 text-[15px] leading-[21px] text-slate-700">{t('You need a Sellio account to report an item or block a seller.')}</p>
          </>
        )}
      </div>
    </BottomSheet>
  );
}
