import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BellOff, BellRing, Link2Off, Loader2, RefreshCw } from 'lucide-react';
import AppLanguageSwitch from '@/components/ui-custom/AppLanguageSwitch';
import { offersByToken } from '@/lib/announcements';
import { useAppText } from '@/lib/appText';

// sellio.sg/unsubscribe?t=… (Admin → Announcements, 17 Dec 2026): the link at the foot of every
// announcement email, and in its List-Unsubscribe header. Opening it turns that address's Offers &
// news off at once (no sign-in: the link is the key, and it can only turn Offers & news off or on
// for that one address), and the page offers to turn them back on. Emails about the account and
// its orders aren't affected. Not for search engines (App.jsx keeps every page but the public
// ones out).

const BRAND = 'linear-gradient(90deg, #fb923c, #e0449a 55%, #8b2fc9)';
const SELLIO = 'linear-gradient(135deg, #f97316 0%, #ec4899 52%, #8b5cf6 100%)';
const TOKEN = /^[0-9a-f]{32}$/;

export default function Unsubscribe() {
  const { t } = useAppText();
  const { search } = useLocation();
  const token = String(new URLSearchParams(search).get('t') || '').trim().toLowerCase();
  const [page, setPage] = useState('loading'); // loading | off | on | invalid | error
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const previous = document.title;
    document.title = `${t('Offers & news')} · Sellio`;
    return () => { document.title = previous; };
  }, [t]);

  useEffect(() => {
    if (!TOKEN.test(token)) { setPage('invalid'); return undefined; }
    let live = true;
    setPage('loading');
    offersByToken(token, false)
      .then((answer) => {
        if (!live) return;
        if (answer?.ok) {
          setEmail(answer.email || '');
          setPage('off');
        } else {
          setPage('invalid');
        }
      })
      .catch(() => { if (live) setPage('error'); });
    return () => { live = false; };
  }, [token, attempt]);

  const change = async (on) => {
    setBusy(true);
    try {
      const answer = await offersByToken(token, on);
      if (answer?.ok) setPage(answer.on ? 'on' : 'off');
      else setPage('invalid');
    } catch {
      setPage('error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen text-slate-900" style={{ background: 'radial-gradient(ellipse at top left, #faeee6 0%, #fdf6f2 30%, #ffffff 60%, #fdf4f0 100%)' }} data-testid="unsubscribe-page">
      <div className="mx-auto max-w-md px-4 pt-4 pb-10">
        <header className="flex items-center justify-between">
          <Link to="/explore" className="text-xl font-extrabold bg-clip-text text-transparent" style={{ backgroundImage: BRAND }}>Sellio</Link>
          <AppLanguageSwitch />
        </header>

        <section className="mt-10 rounded-[24px] bg-white px-6 py-8 text-center shadow-[0_18px_40px_-22px_rgba(15,23,42,0.35)]">
          {page === 'loading' && (
            <div className="py-16 flex justify-center text-slate-400" data-testid="unsubscribe-loading">
              <Loader2 className="w-7 h-7 animate-spin" aria-label="…" />
            </div>
          )}

          {(page === 'off' || page === 'on') && (
            <div data-testid={`unsubscribe-${page}`}>
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-full text-white shadow-[0_14px_28px_-14px_rgba(236,72,153,0.9)]" style={{ background: SELLIO }}>
                {page === 'off' ? <BellOff className="h-7 w-7" aria-hidden="true" /> : <BellRing className="h-7 w-7" aria-hidden="true" />}
              </span>
              <p className="m-0 mt-4 text-[11px] font-bold uppercase tracking-[0.12em] text-pink-600">{t('Offers & news')}</p>
              <h1 className="m-0 mt-1 text-[26px] leading-8 font-extrabold">
                {page === 'off' ? t('You’re unsubscribed') : t('Offers & news is back on')}
              </h1>
              <p className="m-0 mt-2 text-[15px] leading-6 text-slate-600">
                {page === 'off'
                  ? t('{email} won’t get offers and news from Sellio any more.', { email })
                  : t('{email} will get offers and news again, at most one every 3 days.', { email })}
              </p>
              {page === 'off' && <p className="m-0 mt-2 text-[13px] leading-5 text-slate-500">{t('Emails about your account and orders still come.')}</p>}

              <div className="mt-6 rounded-2xl bg-slate-50 px-4 py-3.5">
                {page === 'off' && <p className="m-0 text-[13px] font-semibold text-slate-700">{t('Changed your mind?')}</p>}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => change(page === 'off')}
                  className={`mt-2 h-11 w-full rounded-full text-[14px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 ${page === 'off' ? 'text-white shadow-[0_10px_20px_-10px_rgba(236,72,153,0.9)]' : 'border border-slate-200 bg-white text-slate-700'}`}
                  style={page === 'off' ? { background: SELLIO } : undefined}
                  data-testid="unsubscribe-change"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  {page === 'off' ? t('Turn them back on') : t('Turn them off again')}
                </button>
              </div>
              <p className="m-0 mt-4 text-[12.5px] leading-5 text-slate-500">{t('You can turn them on or off any time in your Sellio account’s Preferences.')}</p>
            </div>
          )}

          {page === 'invalid' && (
            <div className="space-y-2" data-testid="unsubscribe-invalid">
              <div className="w-14 h-14 mx-auto rounded-full bg-slate-100 text-slate-500 flex items-center justify-center">
                <Link2Off className="w-7 h-7" aria-hidden="true" />
              </div>
              <h1 className="m-0 text-lg font-bold">{t('This link isn’t working')}</h1>
              <p className="m-0 text-sm text-slate-600">{t('You can turn them on or off any time in your Sellio account’s Preferences.')}</p>
            </div>
          )}

          {page === 'error' && (
            <div className="space-y-3" data-testid="unsubscribe-error">
              <p className="m-0 text-sm text-slate-700">{t('Couldn’t reach Sellio. Check the internet and try again.')}</p>
              <button type="button" onClick={() => setAttempt((n) => n + 1)} className="h-10 px-4 rounded-full bg-slate-900 text-white text-sm font-semibold inline-flex items-center gap-1.5">
                <RefreshCw className="w-4 h-4" aria-hidden="true" />{' '}{t('Try again')}
              </button>
            </div>
          )}
        </section>

        <p className="mt-6 text-center">
          <Link to="/explore" className="text-sm font-semibold text-slate-600 underline underline-offset-4">{t('Open Sellio')}</Link>
        </p>
      </div>
    </main>
  );
}
