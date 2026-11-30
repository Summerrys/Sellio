import React, { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { readLaunch } from '@/lib/appLaunch';
import { hasSignInWelcome, takeSignInWelcome } from '@/lib/signInWelcome';
import { useAppText } from '@/lib/appText';
import { useAppUser } from '@/lib/AppUserContext';
import { ProfileAvatar } from '@/components/profile/ProfilePhoto';
import { IslandMessage, TOAST_TICK } from '@/components/ui-custom/ToastParts';

const CHECK_MS = 100;
// Once the page is up, how long the welcome waits for the account, for its name and photo.
const WAIT_FOR_ACCOUNT_MS = 2000;
const GRADIENT = 'var(--color-primary-gradient, linear-gradient(135deg, #3b82f6 0%, #9333ea 100%))';

// The welcome after a sign-in, as an Island toast (Alvin, 30 Nov 2026): their photo, or their
// first letter, with a small tick, "Welcome back, Nurul!" and "You're all set.". Without a name,
// the message as the sign-in page left it ("Welcome back!").
export function SignInWelcomeCard({ message, name = '', email = '' }) {
  const { t } = useAppText();
  const first = String(name || '').trim().split(/\s+/)[0] || '';
  const initial = (first || email || '?').charAt(0).toUpperCase();
  const title = first && message === t('Welcome back!') ? t('Welcome back, {name}!', { name: first }) : message;
  return (
    <IslandMessage
      icon={(
        <span className="sellio-toast-avatar">
          <ProfileAvatar email={email || null} initial={initial} size={34} fallbackClassName="text-white text-[15px] font-bold" fallbackStyle={{ background: GRADIENT }} />
          <span className="sellio-toast-avatar-tick">{TOAST_TICK}</span>
        </span>
      )}
      title={title}
      note={t('You\'re all set.')}
    />
  );
}

// Shows the message a sign-in left for this page (lib/signInWelcome.js) once the page is on
// screen: straight away on a website, after the launch splash in the app; a moment later if the
// account is still loading. Mounted once, in App, so it works whichever page the sign-in opens.
export default function SignInWelcome() {
  const account = useAppUser()?.appUser || null;
  const latest = useRef(account);
  latest.current = account;
  useEffect(() => {
    if (!hasSignInWelcome()) return undefined;
    let upAt = 0;
    const timer = setInterval(() => {
      if (readLaunch()) return; // the app's splash is still up
      if (!upAt) upAt = Date.now();
      if (!latest.current && Date.now() - upAt < WAIT_FOR_ACCOUNT_MS) return;
      clearInterval(timer);
      const message = takeSignInWelcome();
      const who = latest.current;
      if (message) toast.custom(() => <SignInWelcomeCard message={message} name={who?.full_name} email={who?.email} />);
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, []);
  return null;
}
