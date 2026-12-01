import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, Gift, Link2, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import ShareSheet from '@/components/explore/ShareSheet';
import ReferShareSheet from '@/components/refer/ShareSheet';

// Me's shop card (Alvin, 1 Dec 2026: design D from round 7, with the code bigger, a slow shine and a
// stub that tears off). A pass for the shop: its logo and name, and its link to copy or share. For
// the shop's owner, a stub below the perforation is the invite to other sellers (Refer & earn) with
// the shop's referral code, big. Staff get the pass alone. The styles are in index.css
// (.sellio-pass); the words on the shop's colour are white, or dark on a light colour (themeUtils).
//  - The shine crosses the pass once each time Me opens, not over and over: moving content that
//    keeps going needs a pause button (WCAG 2.2.2). None when the phone asks for less motion.
//  - The stub tears off with a sideways swipe that follows the finger. Let go before 60% and it
//    springs back; past it, it drops away and the invite's share sheet opens (the one on Refer &
//    earn), and a fresh stub slides back in once the sheet closes. With less motion asked for the
//    stub doesn't move: a long enough swipe just opens the sheet. Up and down stays the page's.
//  - A tap on the stub opens Refer & earn, as before: also the way in without a swipe (a keyboard,
//    a screen reader), since the code's Share is there.
//  - While a free seller's code can't be shared (canShare: used, or paused by Sellio) the code is
//    dimmed, as on Refer & earn, and the stub doesn't tear.

const TEAR_AT = 0.6; // the share of a full swipe that tears the stub off
const FULL = 0.7; // a full swipe: 70% of the stub's width
const DECIDE = 8; // px moved before a press is a sideways swipe or the page's scroll

// The clipboard, or (where a web view refuses it) the old way.
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const previous = document.activeElement;
    const field = Object.assign(document.createElement('textarea'), { value: text });
    field.setAttribute('readonly', '');
    field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
    document.body.append(field);
    field.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      field.remove();
      previous?.focus?.({ preventScroll: true });
    }
  }
}

// The stub: a link to Refer & earn that tears off with a sideways swipe (onTorn gets a function
// that brings a fresh stub back).
function TearStub({ canTear, onTorn, children, ...props }) {
  const ref = useRef(null);
  const press = useRef(null); // { x, y, id, sideways: null | true }
  const swiped = useRef(false); // a swipe isn't a tap: no Refer & earn after it
  const onTornRef = useRef(onTorn);
  onTornRef.current = onTorn;
  const [tear, setTear] = useState({ p: 0, side: 'right', phase: 'rest' }); // rest | pull | torn | back

  useEffect(() => {
    if (tear.phase === 'torn') {
      // The sheet opens once the stub has dropped away (at once when it doesn't move).
      const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const timer = setTimeout(() => onTornRef.current?.(() => setTear((t) => ({ ...t, p: 0, phase: 'back' }))), calm ? 0 : 380);
      return () => clearTimeout(timer);
    }
    if (tear.phase === 'back') {
      const timer = setTimeout(() => setTear((t) => ({ ...t, phase: 'rest' })), 560);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [tear.phase]);

  const busy = tear.phase === 'torn' || tear.phase === 'back';
  const onPointerDown = (event) => {
    swiped.current = false;
    if (!canTear || busy || (event.pointerType === 'mouse' && event.button !== 0)) return;
    press.current = { x: event.clientX, y: event.clientY, id: event.pointerId, sideways: null };
  };
  const onPointerMove = (event) => {
    const p = press.current;
    if (!p || event.pointerId !== p.id) return;
    const dx = event.clientX - p.x;
    const dy = event.clientY - p.y;
    if (p.sideways === null) {
      if (Math.abs(dx) < DECIDE && Math.abs(dy) < DECIDE) return;
      if (Math.abs(dx) <= Math.abs(dy) * 1.2) { press.current = null; return; } // up or down: the page scrolls
      p.sideways = true;
      try { ref.current?.setPointerCapture?.(event.pointerId); } catch { /* it still follows */ }
    }
    swiped.current = true;
    const width = ref.current?.offsetWidth || 300;
    setTear({ p: Math.min(1, Math.abs(dx) / (width * FULL)), side: dx >= 0 ? 'right' : 'left', phase: 'pull' });
  };
  // Let go: torn past 60%, otherwise back into place. A cancelled press (the phone took the
  // gesture) never tears.
  const release = (cancelled) => (event) => {
    const p = press.current;
    if (!p || event.pointerId !== p.id) return;
    press.current = null;
    if (!p.sideways) return;
    setTear((t) => (!cancelled && t.p >= TEAR_AT ? { ...t, p: 1, phase: 'torn' } : { ...t, p: 0, phase: 'rest' }));
  };

  return (
    <Link
      ref={ref}
      to="/refer"
      {...props}
      data-tear={tear.phase}
      data-side={tear.side}
      data-no-edge-swipe=""
      style={{ '--tear': tear.p, '--tear-side': tear.side === 'right' ? 1 : -1 }}
      draggable={false}
      onDragStart={(event) => event.preventDefault()}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={release(false)}
      onPointerCancel={release(true)}
      onClick={(event) => {
        if (swiped.current || busy) event.preventDefault();
        swiped.current = false;
      }}
    >
      {children}
    </Link>
  );
}

// tenant: the shop; storeUrl: its page's address (the pass shows with one); referral:
// referral_overview's answer when this login is the shop's owner and it has a code (the stub
// shows with one); referralNew: NEW on the gift until someone joins with the code; t: Me's words.
export default function ShopPass({ tenant, storeUrl, referral, referralNew = false, t }) {
  const [copyState, setCopyState] = useState(''); // '' | 'copied' | 'failed'
  const copyTimer = useRef(0);
  const [shareOpen, setShareOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const bringStubBack = useRef(null);
  useEffect(() => () => clearTimeout(copyTimer.current), []);

  const copyLink = async () => {
    const ok = await copyText(storeUrl);
    clearTimeout(copyTimer.current);
    setCopyState(ok ? 'copied' : 'failed');
    copyTimer.current = setTimeout(() => setCopyState(''), 2000);
  };
  const closeShare = useCallback(() => setShareOpen(false), []);
  const closeInvite = useCallback(() => {
    setInviteOpen(false);
    const back = bringStubBack.current;
    bringStubBack.current = null;
    if (back) setTimeout(back, 250); // once the sheet is out of the way
  }, []);

  const name = tenant?.name?.trim() || t('My shop');
  const code = referral?.code || null;
  const canTear = !!code && !!referral?.canShare && !!referral?.link;
  const copyWords = copyState === 'copied' ? t('Copied') : copyState === 'failed' ? t('Couldn’t copy') : t('Copy link');

  const stub = code && (
    <TearStub
      canTear={canTear}
      onTorn={(back) => { bringStubBack.current = back; setInviteOpen(true); }}
      className={storeUrl ? 'sellio-pass-stub' : 'sellio-pass-stub sellio-pass-alone'}
      data-testid="refer-row"
    >
      <span className="sellio-pass-stub-face" aria-hidden="true" />
      <span className="sellio-pass-gift">
        <Gift className="w-5 h-5" aria-hidden="true" />
        {referralNew && <span className="sellio-pass-new">{t('NEW')}</span>}
      </span>
      <span className="flex-1 min-w-0">
        <span className="sellio-pass-stub-title">{t('Refer & earn')}</span>
        <span className="sellio-pass-stub-line">{t('Invite another seller')}</span>
      </span>
      <span className="sellio-pass-code" data-paused={referral?.canShare ? undefined : ''}>
        <span className="sellio-pass-code-label">{t('Your code')}</span>
        <span className="sellio-pass-code-value" data-testid="me-referral-code">{code}</span>
      </span>
    </TearStub>
  );

  return (
    <>
      <section className="sellio-pass" data-testid="shop-pass">
        {storeUrl && (
          <div className="sellio-pass-body" data-whole={stub ? undefined : ''}>
            <span className="sellio-pass-face" aria-hidden="true"><span className="sellio-pass-shine" /></span>
            <div className="flex items-center gap-3">
              {tenant?.logo_url
                ? <img src={tenant.logo_url} alt="" className="sellio-pass-logo" />
                : <span className="sellio-pass-logo sellio-pass-letter" aria-hidden="true">{name.charAt(0).toUpperCase()}</span>}
              <div className="min-w-0 flex-1">
                <p className="sellio-pass-eyebrow">{t('Your shop')}</p>
                <p className="sellio-pass-name">{name}</p>
              </div>
            </div>
            <p className="sellio-pass-chip">
              <Link2 className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
              <span className="truncate" data-testid="shop-pass-link">{storeUrl.replace(/^https?:\/\//, '')}</span>
            </p>
            <div className="sellio-pass-actions">
              <button type="button" onClick={copyLink} className="sellio-pass-button sellio-pass-copy" data-testid="shop-pass-copy" data-copied={copyState || undefined}>
                {copyState === 'copied' ? <Check className="w-4 h-4 flex-shrink-0" aria-hidden="true" /> : <Copy className="w-4 h-4 flex-shrink-0" aria-hidden="true" />}
                <span className="truncate">{copyWords}</span>
              </button>
              <button type="button" onClick={() => setShareOpen(true)} className="sellio-pass-button sellio-pass-share" data-testid="shop-pass-share">
                <Share2 className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
                <span className="truncate">{t('Share')}</span>
              </button>
            </div>
            {/* What the copy did, for screen readers (the button's own words change too) */}
            <span role="status" className="sr-only">{copyState === 'copied' ? t('Link copied') : copyState === 'failed' ? t('Couldn’t copy the link') : ''}</span>
          </div>
        )}
        {stub}
      </section>
      {storeUrl && (
        <ShareSheet
          open={shareOpen}
          onClose={closeShare}
          url={storeUrl}
          title={name}
          shopName={t('Your shop page')}
          image={tenant?.logo_url}
          onCopied={(copied) => (copied ? toast.success(t('Link copied')) : toast.info(storeUrl))}
          t={t}
        />
      )}
      {canTear && (
        <ReferShareSheet
          open={inviteOpen}
          onClose={closeInvite}
          code={code}
          link={referral.link}
          shopName={tenant?.name}
          tenantId={tenant?.id}
          homeShop={!!referral.homeShop}
        />
      )}
    </>
  );
}
