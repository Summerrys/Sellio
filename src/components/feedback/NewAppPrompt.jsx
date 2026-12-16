import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, Download, ExternalLink, LogIn, Sparkle, Trash2 } from 'lucide-react';
import BottomSheet from '@/components/explore/BottomSheet';
import { useAppText } from '@/lib/appText';
import { openOutside } from '@/lib/nativeApp';
import { GOT_IT_MS, LATER_MS, NEW_APP_LISTING, NEW_APP_MOVE_ON, askToMoveNow, snoozeMove } from '@/lib/newApp';
import { calmMoment } from './AppRatingPrompt';

// "Sellio has a new app" (Alvin, 16 Dec 2026: A, "looks much better"): only in the first Android
// app (lib/newApp.js), to move people to SELLIO PTE. LTD.'s own app, sg.sellio.app. A sheet in the
// colour and light of Me's shop pass (.sellio-move-* in index.css, so it follows the shop's theme):
// the move drawn (this app, faded, → the new one in a glow), then three numbered steps, "Get the
// new app" (sg.sellio.app's Google Play page) and "Later". At a calm moment as the rating question
// is (calmMoment: never while taking orders, at the counter or kitchen, checking out, chatting or
// signing in): 12 seconds after Sellio opens or comes back on screen, looked at again every 15
// seconds for a few minutes.

const SETTLE_MS = 12000;
const RETRY_MS = 15000;
const RETRIES = 12;
const ICON = '/icons/sellio-pwa-512.png';

export function NewAppSheet({ open, onLater, onGet }) {
  const { t } = useAppText('explore');
  const steps = [
    { icon: Download, title: t('Install the new app'), line: t('It’s on Google Play') },
    { icon: LogIn, title: t('Sign in as you do now'), line: t('Your shop, orders and chats are all there') },
    { icon: Trash2, title: t('Delete this app'), line: t('So alerts don’t come twice') },
  ];
  return (
    <BottomSheet open={open} onClose={onLater} labelledBy="new-app-title" zIndex={1000}>
      <div className="sellio-move" data-testid="new-app-sheet">
        {/* The move, drawn: this app, faded, → the new one in the light */}
        <div className="sellio-move-hero" aria-hidden="true">
          <span className="sellio-move-face"><span className="sellio-pass-shine" /></span>
          <Sparkle className="sellio-move-spark" style={{ top: 26, right: 74, width: 18, height: 18 }} fill="currentColor" />
          <Sparkle className="sellio-move-spark" style={{ bottom: 40, right: 50, width: 11, height: 11, opacity: 0.6 }} fill="currentColor" />
          <Sparkle className="sellio-move-spark" style={{ top: 34, left: 46, width: 12, height: 12, opacity: 0.45 }} fill="currentColor" />
          <div className="sellio-move-icons">
            <img src={ICON} alt="" draggable={false} className="sellio-move-old" />
            <span className="sellio-move-path"><i /><i /><i /><ChevronRight className="w-4 h-4" strokeWidth={3} /></span>
            <span className="sellio-move-new"><img src={ICON} alt="" draggable={false} /></span>
            <span className="sellio-move-label">{t('This app')}</span>
            <span />
            <span className="sellio-move-label">{t('New app')}</span>
          </div>
        </div>
        <h2 id="new-app-title" className="sellio-move-title">{t('Sellio has a new app')}</h2>
        <p className="sellio-move-lead">{t('Same Sellio, same account.')}</p>
        <ol className="sellio-move-steps">
          {steps.map(({ icon: Icon, title, line }, i) => (
            <li key={title} className="sellio-move-step">
              <span className="sellio-move-step-icon" aria-hidden="true">
                <Icon className="w-5 h-5" />
                <span className="sellio-move-step-n">{i + 1}</span>
              </span>
              <span className="min-w-0">
                <span className="sellio-move-step-title">{title}</span>
                <span className="sellio-move-step-line">{line}</span>
              </span>
            </li>
          ))}
        </ol>
        <button type="button" onClick={onGet} className="sellio-move-go" data-testid="new-app-get">
          {t('Get the new app')}
          <ExternalLink className="w-[18px] h-[18px]" aria-hidden="true" />
        </button>
        <button type="button" onClick={onLater} className="sellio-move-later">{t('Later')}</button>
      </div>
    </BottomSheet>
  );
}

// When to ask (mounted in App.jsx in the Android app while NEW_APP_MOVE_ON). on, settleMs,
// retryMs and retries: for tests.
export default function NewAppPrompt({ on = NEW_APP_MOVE_ON, settleMs = SETTLE_MS, retryMs = RETRY_MS, retries = RETRIES }) {
  const [open, setOpen] = useState(false);
  const shown = useRef(false);
  const timer = useRef(null);

  const look = useCallback(async (triesLeft) => {
    timer.current = null;
    if (shown.current) return;
    const later = () => { if (triesLeft > 0 && !shown.current) timer.current = setTimeout(() => look(triesLeft - 1), retryMs); };
    if (!calmMoment()) { later(); return; }
    if (!(await askToMoveNow({ on }))) return;
    if (shown.current) return;
    if (!calmMoment()) { later(); return; }
    shown.current = true;
    setOpen(true);
  }, [on, retryMs]);

  const lookSoon = useCallback(() => {
    if (shown.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => look(retries), settleMs);
  }, [look, settleMs, retries]);

  // Sellio opened, or back on screen (after Google Play, say): look in a moment.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') { clearTimeout(timer.current); return; }
      lookSoon();
    };
    document.addEventListener('visibilitychange', onVisibility);
    lookSoon();
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      clearTimeout(timer.current);
    };
  }, [lookSoon]);

  const close = useCallback((ms) => {
    snoozeMove(ms);
    shown.current = false; // asked again when it's time and Sellio comes back on screen
    setOpen(false);
  }, []);
  const later = useCallback(() => close(LATER_MS), [close]);
  const get = useCallback(() => {
    close(GOT_IT_MS);
    openOutside(NEW_APP_LISTING);
  }, [close]);

  return <NewAppSheet open={open} onLater={later} onGet={get} />;
}
