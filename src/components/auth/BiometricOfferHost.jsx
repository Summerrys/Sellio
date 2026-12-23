import React, { useEffect, useState } from 'react';
import { useAppUser } from '@/lib/AppUserContext';
import { useAppText } from '@/lib/appText';
import { offerWanted, useBiometricSignIn } from '@/lib/biometricSignIn';
import { calmMoment } from '@/components/feedback/AppRatingPrompt';
import { toast } from 'sonner';
import { BiometricOffer, wordsFor } from './BiometricSignIn';

// "Sign in faster next time" (lib/biometricSignIn.js): after someone signs in to the app on a
// phone with a fingerprint or Face ID, once per account, at a calm moment (nothing open, nothing
// being typed, not on the orders, counter or chat pages), after the alerts prompt has had its turn
// (PushPrompt, about 1.5 s after the page opens). App.jsx mounts it in Sellio's apps only.
const FIRST_LOOK_MS = 3500;
const AGAIN_MS = 4000;
const LOOKS = 40;

// firstMs, againMs and looks: for tests.
export default function BiometricOfferHost({ firstMs = FIRST_LOOK_MS, againMs = AGAIN_MS, looks = LOOKS }) {
  const { t } = useAppText();
  const { appUser } = useAppUser() || {};
  const { kind, ready, busy, error, turnOn, later } = useBiometricSignIn();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (open || !offerWanted(appUser)) return undefined;
    let left = looks;
    let timer;
    const look = () => {
      if (!offerWanted(appUser)) return;
      if (calmMoment()) { setOpen(true); return; }
      left -= 1;
      if (left > 0) timer = setTimeout(look, againMs);
    };
    timer = setTimeout(look, firstMs);
    return () => clearTimeout(timer);
  }, [appUser, ready, open, firstMs, againMs, looks]);

  const start = async () => {
    if (await turnOn()) {
      setOpen(false);
      toast.success(t(wordsFor(kind).isOn));
    }
  };
  return <BiometricOffer open={open} kind={kind} busy={!!busy} error={error} onTurnOn={start} onLater={() => { later(); setOpen(false); }} />;
}
