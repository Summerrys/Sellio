import React, { useId } from 'react';
import { Fingerprint, Loader2, ScanFace } from 'lucide-react';
import BottomSheet from '@/components/explore/BottomSheet';
import { Switch } from '@/components/ui/switch';
import { SHOP } from '@/components/outlets/shopColour';
import { useBiometricSignIn } from '@/lib/biometricSignIn';
import { useAppText, N_ } from '@/lib/appText';

// Signing in with a fingerprint (Android) or Face ID (iPhone; Touch ID on the few that have it
// instead), in the apps (Alvin, 20 and 23 Dec 2026: "so sellers can login easily"): the icon on
// the sign-in page, the offer after signing in, and Me's switch. The sign-in page keeps Sellio's
// orange; inside the app it's the shop's colour.

const WORDS = {
  fingerprint: {
    logIn: N_('Log in with fingerprint'),
    name: N_('Fingerprint sign-in'),
    turnOn: N_('Turn on fingerprint sign-in'),
    isOn: N_('Fingerprint sign-in is on'),
    offer: N_('Use your fingerprint to sign in to Sellio on this phone, without a password or code.'),
    stays: N_('Your fingerprint stays on your phone. Sellio never sees it.'),
  },
  face: {
    logIn: N_('Log in with Face ID'),
    name: N_('Face ID sign-in'),
    turnOn: N_('Turn on Face ID sign-in'),
    isOn: N_('Face ID sign-in is on'),
    offer: N_('Use Face ID to sign in to Sellio on this phone, without a password or code.'),
    stays: N_('Your face stays on your phone. Sellio never sees it.'),
  },
  touch: {
    logIn: N_('Log in with Touch ID'),
    name: N_('Touch ID sign-in'),
    turnOn: N_('Turn on Touch ID sign-in'),
    isOn: N_('Touch ID sign-in is on'),
    offer: N_('Use Touch ID to sign in to Sellio on this phone, without a password or code.'),
    stays: N_('Your fingerprint stays on your phone. Sellio never sees it.'),
  },
};
export const wordsFor = (kind) => WORDS[kind] || WORDS.fingerprint;

function BiometricIcon({ kind, ...props }) {
  const Icon = kind === 'face' ? ScanFace : Fingerprint;
  return <Icon aria-hidden="true" {...props} />;
}

// The sign-in page's icon, beside its button (Alvin, 23 Dec 2026: "the original interface of
// mobile number and password should remain but add in the fingerprint icon at the side"). Only on
// a phone that has a sign-in saved; anywhere else the page is as it was.
export function BiometricButton({ kind, busy = false, disabled = false, onClick }) {
  const { t } = useAppText();
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy || disabled}
      aria-label={t(wordsFor(kind).logIn)}
      className="w-12 flex-shrink-0 rounded-xl border border-orange-200 bg-orange-50 inline-flex items-center justify-center hover:bg-orange-100 active:bg-orange-100 disabled:opacity-60"
      style={{ color: '#e86a1a' }}
      data-testid="biometric-button"
    >
      {busy
        ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
        : <BiometricIcon kind={kind} className="w-6 h-6" strokeWidth={1.8} />}
    </button>
  );
}

// After signing in on a phone that can (BiometricOfferHost): once per account, until they choose.
export function BiometricOffer({ open, kind, busy, error = '', onTurnOn, onLater }) {
  const { t } = useAppText();
  const titleId = useId();
  const words = wordsFor(kind);
  return (
    <BottomSheet open={open} onClose={busy ? () => {} : onLater} labelledBy={titleId}>
      <div className="pt-1 text-center" data-testid="biometric-offer">
        <span className="mx-auto w-16 h-16 rounded-2xl flex items-center justify-center" style={{ background: SHOP.tile }}>
          <BiometricIcon kind={kind} className="w-9 h-9" style={{ color: SHOP.ink }} strokeWidth={1.7} />
        </span>
        <h2 id={titleId} className="mt-3 text-xl font-extrabold tracking-tight text-slate-900">{t('Sign in faster next time')}</h2>
        <p className="mt-1.5 text-[14px] leading-snug text-slate-500">{t(words.offer)}</p>
        <p className="mt-2 text-xs text-slate-400">{t(words.stays)}</p>
        {error && <p role="alert" className="mt-3 text-xs font-medium text-rose-600">{error}</p>}
        <button
          type="button"
          onClick={onTurnOn}
          disabled={busy}
          className="mt-5 w-full h-12 rounded-[13px] text-[15px] font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-60"
          style={{ background: SHOP.fill, color: SHOP.onFill }}
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          {t(words.turnOn)}
        </button>
        <button type="button" onClick={onLater} disabled={busy} className="mt-1 w-full h-11 text-sm font-semibold text-slate-500">{t('Not now')}</button>
      </div>
    </BottomSheet>
  );
}

// Me: on or off for this phone.
export function BiometricSetting() {
  const { t } = useAppText();
  const { available, kind, on, busy, error, turnOn, turnOff } = useBiometricSignIn();
  if (!available) return null;
  const words = wordsFor(kind);
  return (
    <section className="mt-4 bg-white rounded-2xl border border-slate-100" data-testid="me-biometric">
      <div className="flex items-center gap-3 px-4 py-3">
        <span className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center flex-shrink-0">
          <BiometricIcon kind={kind} className="w-[18px] h-[18px] text-slate-600" />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-[15px] font-semibold text-slate-900">{t(words.name)}</span>
          <span className="block text-xs text-slate-500">{on ? t('On for this phone') : t('Sign in without a password or code')}</span>
        </span>
        <Switch checked={on} disabled={!!busy} onCheckedChange={(next) => (next ? turnOn() : turnOff())} aria-label={t(words.name)} />
      </div>
      {error && <p role="alert" className="px-4 pb-3 -mt-1 text-xs font-medium text-rose-600">{error}</p>}
    </section>
  );
}
