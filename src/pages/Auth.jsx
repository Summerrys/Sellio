import React, { useState, useEffect } from 'react';
import { Phone, Lock, User, Mail, ChevronDown, Check, AlertCircle, ArrowRight, BadgeCheck, Clock } from 'lucide-react';
import { getSupabase } from '../lib/supabaseClient';
import { toast } from 'sonner';
import { IslandMessage, ToastBadge, TOAST_TICK } from '@/components/ui-custom/ToastParts';
import { createPageUrl } from '../utils';
import { useAppUser } from '@/lib/AppUserContext';
import AuthPricingModal from '@/components/auth/AuthPricingModal';
import AppLoader from '@/components/ui-custom/AppLoader';
import { accountDeletionDestination } from '@/components/profile/AccountDeletionForm';
import { completeAuthNavigation } from '@/lib/authNavigation';
import { noteSignInWelcome } from '@/lib/signInWelcome';
import { googleSignInAvailable, startGoogleSignIn } from '@/lib/googleSignIn';
import { COMPLETE_KEY, hasMobileGoogleCompletion } from '@/lib/mobileOAuth';
import { SELLIO_SITE, SELLIO_WEB_ORIGINS, accountErrorMessage, emailResendWait, isClosedLoginError, isEmail, isExpiredLinkError, isStaffLoginEmail, nextStepFor, phoneCountryFor, startPageWithoutShop } from '@/lib/accountFlow';
import { exploreChosenOnAccount, forgetThisVisit, landingAfterChoices } from '@/lib/startChoice';
import { FieldError, FormError, fieldBorder, fieldProps, focusFirst } from '@/components/ui-custom/FieldError';
import { visitorCountry } from '@/lib/countries';
import { homeFor, isStaffAccount } from '@/lib/staffAccess';
import { callPhoneAuth } from '@/lib/phoneAuth';
import { callClosedAccount, closedAccountMessage } from '@/lib/closedAccount';
import ClosedAccount from '@/components/auth/ClosedAccount';
import TermsLine from '@/components/auth/TermsLine';
import AppLanguageSwitch from '@/components/ui-custom/AppLanguageSwitch';
import JoinStall from '@/components/auth/JoinStall';
import CodeBoxes from '@/components/auth/CodeBoxes';
import { emailCodeTokenHash } from '@/lib/sha224';
import Join from './Join';
import { useBackToClose } from '@/lib/useBackToClose';
import { isCapacitorApp, outsideLinkProps, sellsPlans, PLANS_ON_WEBSITE } from '@/lib/nativeApp';
import { noteSignInForOffer, useBiometricSignIn } from '@/lib/biometricSignIn';
import { BiometricButton } from '@/components/auth/BiometricSignIn';
import { useAppText, N_, appT } from '@/lib/appText';

const BYPASS_EMAILS = ['alvin.leeyq@gmail.com', 'alvin_y_q_lee@ite.edu.sg'];

// Signed in without a finished shop: a business plan waiting goes on to its setup; an account
// that picked Explore and buy (on any phone or computer) goes on to Explore; anyone else is asked
// what they'd like to do (the account page's three choices, lib/startChoice.js). A staff login
// goes to its shop's Dashboard.
async function landingWithoutShop(supabase, appUserRow) {
  if (isStaffAccount(appUserRow)) return '/Dashboard';
  forgetThisVisit();
  try {
    const [{ data, error }, onAccount] = await Promise.all([
      supabase.rpc('my_account_status'),
      exploreChosenOnAccount(supabase, appUserRow?.email),
    ]);
    return landingAfterChoices(startPageWithoutShop(data, error), data?.email || appUserRow?.email, onAccount);
  } catch {
    return '/Onboarding'; // the setup page checks again and sends them on
  }
}

// Signed in to an existing account: "Welcome back!" on the page the sign-in opens
// (components/auth/SignInWelcome.jsx). Not on the account-deletion page they came to
// sign in for, nor on Join, which still asks for the account's details.
function welcomeBackOn(destination) {
  if (destination === '/delete-account' || destination === '/Join') return;
  noteSignInWelcome(appT('Welcome back!'));
  noteSignInForOffer(); // the app may offer the phone's fingerprint or Face ID for next time
}

// Same rules as PHONE_COUNTRIES in src/lib/accountFlow.js (Indonesia: 12 Nov 2026).
const COUNTRY_CODES = [
  { code: '+65', flag: '🇸🇬', name: 'SG', placeholder: '91234567', validate: (p) => /^[89]\d{7}$/.test(p), hint: N_('8 digits, starting with 8 or 9') },
  { code: '+60', flag: '🇲🇾', name: 'MY', placeholder: '112345678', validate: (p) => /^1\d{8,9}$/.test(p), hint: N_('9–10 digits, starting with 1') },
  { code: '+62', flag: '🇮🇩', name: 'ID', placeholder: '81234567890', validate: (p) => /^8[1-9]\d{7,10}$/.test(p), hint: N_('9–12 digits, starting with 8') },
];
// The code to start with: the visitor's country's, when their phone or computer says it.
const startCountryCode = () => COUNTRY_CODES.find((c) => c.code === phoneCountryFor(visitorCountry()).code) || COUNTRY_CODES[0];

// Same rule as appBaseUrl in src/lib/accountFlow.js: back to the Sellio address the
// person started on (sellio.sg or sellio.apptelier.sg). In Sellio's app: sellio.sg, whose
// /Auth and /Join links open in the app.
const getBaseUrl = () => {
  if (isCapacitorApp()) return SELLIO_SITE;
  const host = window.location.hostname;
  if (host === 'localhost' || SELLIO_WEB_ORIGINS.includes(window.location.origin)) {
    return window.location.origin;
  }
  return 'https://sellio.sg';
};

// "1 minute" / "15 minutes", for the phone sign-in and reset limits.
const waitText = (minutes) => {
  const n = Math.max(1, Math.round(Number(minutes) || 1));
  return n === 1 ? appT('1 minute') : appT('{count} minutes', { count: n });
};

// What to show when phone sign-in (the phone-auth server function) says no.
const phoneSignInMessage = (result) => {
  switch (result?.code) {
    case 'invalid': return appT('Phone number or password is incorrect.');
    case 'locked': return appT('Too many wrong passwords for this number. Try again in {wait}, or reset your password.', { wait: waitText(result.retry_after_minutes) });
    case 'too_many': return appT('Too many sign-in attempts from this network. Try again in {wait}.', { wait: waitText(result.retry_after_minutes) });
    case 'busy': return appT('Sign-in is busy right now. Please try again in a minute.');
    default: return appT('Could not sign in right now. Please try again.');
  }
};

// A refused phone sign-in, on the form (UX state 9): a wrong number or password marks both
// fields with the message under the password (Sellio can't say which one is wrong); the rest
// (locked, too many tries, busy) is the form's, above the Login button.
const signInProblem = (result) => {
  const message = phoneSignInMessage(result);
  return Object.assign(new Error(message), { fields: result?.code === 'invalid' ? { phone: true, password: message } : null });
};

// Log in with an email code (Alvin, 17 Nov 2026): "Email me a code" has Supabase email a 6-digit
// code to an account's address (no new accounts here), and typing it in signs them in. This
// redirect picks the Magic Link email's code version (scripts/email-templates.py,
// LOGIN_REDIRECT), whichever Sellio address the login page is on; no link is followed.
const LOGIN_CODE_REDIRECT = `${SELLIO_SITE}/Auth`;
const CODE_LENGTH = 6; // Supabase's Email OTP Length (Authentication → Sign In / Providers → Email)
const RESEND_SECONDS = 60;
const resendTime = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const BUTTON_STYLE = { background: 'linear-gradient(to bottom, #ffaa6e, #fe7824, #e86a1a)' };

export default function Auth() {
  const { t } = useAppText();
  const { setAppUser } = useAppUser();
  const [mobileGoogleCompleted] = useState(() => hasMobileGoogleCompletion());
  // Read token from URL on mount
  const urlToken = new URLSearchParams(window.location.search).get('token');

  const [isLogin, setIsLogin] = useState(!urlToken); // default to signup tab if token present
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  // A sign-in saved on this phone behind its fingerprint or Face ID (the apps only): its icon
  // sits beside the button, whichever way of logging in is chosen.
  const biometric = useBiometricSignIn();
  const [checkingToken, setCheckingToken] = useState(false);
  const [googleGateError, setGoogleGateError] = useState('');
  const [googleSignupError, setGoogleSignupError] = useState('');

  // Auth check — true while we verify whether the user is already logged in
  const [authChecking, setAuthChecking] = useState(true);

  // Signup gate state
  const [signupMode, setSignupMode] = useState(null); // null | 'allowed' | 'pricing_wall' | 'invalid_token'
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');

  const [showPricingModal, setShowPricingModal] = useState(false);

  const [forgotMode, setForgotMode] = useState(false);
  const [forgotStep, setForgotStep] = useState(1); // 1=phone, 2=otp, 3=new password, 4=email sent
  const [forgotPhone, setForgotPhone] = useState('');
  const [forgotCountry, setForgotCountry] = useState(startCountryCode);
  const [forgotStaffEmail, setForgotStaffEmail] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  // Phone / browser Back in forgot password returns to sign-in, like its back arrow. Not
  // on the new-password screen, which is opened from the reset email.
  const leaveForgotPassword = () => { setForgotMode(false); setForgotStep(1); setForgotPhone(''); setForgotStaffEmail(''); setForgotNewPassword(''); setForgotConfirmPassword(''); setForgotErrors({}); };
  useBackToClose(forgotMode && forgotStep !== 3, leaveForgotPassword);
  // A closed account that signed in: { proof, closed } (phone, or Google in the app) or
  // { web: true } (Google on the website). See components/auth/ClosedAccount.
  const [closedAccount, setClosedAccount] = useState(null);
  useBackToClose(Boolean(closedAccount), () => setClosedAccount(null));
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotMaskedEmail, setForgotMaskedEmail] = useState('');
  const [forgotUserTenantId, setForgotUserTenantId] = useState('');
  const [forgotPlan, setForgotPlan] = useState('');
  const [forgotFullPhone, setForgotFullPhone] = useState('');
  const [showForgotCountryDropdown, setShowForgotCountryDropdown] = useState(false);

  const [showCountryDropdown, setShowCountryDropdown] = useState(false);
  const [selectedCountry, setSelectedCountry] = useState(startCountryCode);
  const [formData, setFormData] = useState({ full_name: '', email: '', phone: '', password: '' });
  // What's wrong, on the form itself rather than in a pop-up (UX state 9, 16 Nov 2026):
  // { full_name, phone, email, password } each a message (or true: marked beside another
  // field's message), and form for what isn't one field's. Editing a field takes its mark off
  // (in Login, both: a wrong number or password marks the two together).
  const [errors, setErrors] = useState({});
  const [forgotErrors, setForgotErrors] = useState({});
  const fixField = (name) => setErrors((e) => {
    if (!e[name]) return e;
    return isLogin ? { form: e.form } : { ...e, [name]: undefined };
  });
  const fixForgotField = (name) => setForgotErrors((e) => (e[name] ? { ...e, [name]: undefined } : e));

  // The Login tab: a mobile number and password, or an email code (method). The code goes to
  // codeSentTo; until then the email is asked for.
  const [method, setMethod] = useState('phone');
  const [loginEmail, setLoginEmail] = useState('');
  const [codeSentTo, setCodeSentTo] = useState('');
  const [code, setCode] = useState('');
  const [codeCooldown, setCodeCooldown] = useState(0);
  const [codeNotice, setCodeNotice] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  // Sign Up from the login's "Create a free account": the sign-up starts with that email.
  const [signUpEmail, setSignUpEmail] = useState('');
  const codeStage = isLogin && method === 'email' && Boolean(codeSentTo);
  const chooseMethod = (next) => { setMethod(next); setErrors({}); };
  const goSignUp = (address = '') => { setSignUpEmail(address); setIsLogin(false); setErrors({}); };
  const differentEmail = () => {
    setCodeSentTo(''); setCode(''); setCodeNotice(''); setErrors({});
    setTimeout(() => document.getElementById('auth-login-email')?.focus(), 0);
  };
  // Phone / browser Back from the code returns to the email, like "Use a different email". Once
  // the code has signed them in, its Back step goes before the next page opens (leavingCode), so
  // Back from that page doesn't land on this one again.
  const [leavingCode, setLeavingCode] = useState(false);
  useBackToClose(codeStage && !leavingCode, () => { setCodeSentTo(''); setCode(''); setCodeNotice(''); setErrors({}); });
  useEffect(() => {
    if (codeCooldown <= 0) return undefined;
    const timer = setTimeout(() => setCodeCooldown((left) => left - 1), 1000);
    return () => clearTimeout(timer);
  }, [codeCooldown]);
  // The code's boxes take the focus when they appear (the phone's keyboard opens on them).
  useEffect(() => {
    if (codeStage) document.getElementById('auth-code')?.focus();
  }, [codeStage]);

  // On mount: check if user is already authenticated and has completed onboarding.
  // If so, redirect immediately — do NOT run invite-token validation at all.
  useEffect(() => {
    const checkAuth = async () => {
      if (mobileGoogleCompleted) {
        setAuthChecking(false);
        return; // The Google callback below keeps existing onboarding/invite handling.
      }
      try {
        const supabase = await getSupabase();
        // If this is a password recovery redirect, skip auto-redirect entirely
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('type') === 'recovery') {
          setAuthChecking(false);
          return;
        }

        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          const { data: rows } = await supabase
            .from('app_users')
            .select('id, email, full_name, role, phone, onboarding_completed, tenant_id')
            .eq('email', session.user.email)
            .limit(1);
          const appUserRow = rows?.[0];
          if (appUserRow?.onboarding_completed === true && appUserRow?.tenant_id) {
            // Auto-restore session for ANY active tenant member — owner or staff —
            // as long as their Supabase session is still valid. Previously only
            // owners were auto-redirected here; staff were forced to log in with
            // phone+password every time the app was reopened, even with a fully
            // valid session underneath. Staying logged in until explicit logout
            // should apply to every role, not just owners.
            const { data: tuRows } = await supabase
              .from('tenant_users')
              .select('is_owner')
              .eq('tenant_id', appUserRow.tenant_id)
              .eq('user_email', session.user.email)
              .eq('status', 'active')
              .limit(1);
            const isActiveMember = !!tuRows?.[0];
            console.log('[Auth] session recovery for', session.user.email, '→ activeMember:', isActiveMember);
            if (isActiveMember) {
              setAppUser(appUserRow);
              completeAuthNavigation(accountDeletionDestination(homeFor(appUserRow))); // Explore; staff: their shop
              return;
            }
          }
          // Signed in and back from a Stripe checkout (?token=…): the account page
          // checks the payment belongs to this account and finishes the setup.
          if (urlToken) {
            completeAuthNavigation(`/Account?token=${encodeURIComponent(urlToken)}`);
            return;
          }
        }
      } catch {
        // silently fall through to normal auth flow
      }
      setAuthChecking(false);
    };
    checkAuth();
  }, []);

  // On mount: if token in URL, auto-evaluate signup access (pre-fills email too)
  useEffect(() => {
    if (authChecking) return; // wait until auth check completes
    if (urlToken) {
      evaluateSignupAccess();
    }
  }, [authChecking]);

  // When switching to signup tab, evaluate gate
  useEffect(() => {
    if (authChecking) return;
    if (isLogin) return; // login is always allowed — no check needed
    // Avoid double-run on mount when token is present (already called above)
    if (urlToken && signupMode !== null) return;
    evaluateSignupAccess();
  }, [isLogin, authChecking]);

  const evaluateSignupAccess = async () => {
    if (urlToken) {
      setCheckingToken(true);
      let invite = null;
      let attempts = 0;
      const maxAttempts = 5;

      while (!invite && attempts < maxAttempts) {
        attempts++;
        try {
          const supabase = await getSupabase();
          const { data, error: fetchError } = await supabase
            .rpc('get_invite_by_token', { p_token: urlToken })
            .maybeSingle();

          console.log(`[invite lookup attempt ${attempts}]`, { data, fetchError });

          if (data && data.status === 'pending' && (!data.expires_at || new Date(data.expires_at) > new Date())) {
            invite = data;
          } else if (attempts < maxAttempts) {
            console.log(`Invite not found or not ready, retrying (${attempts}/${maxAttempts})...`);
            await new Promise(resolve => setTimeout(resolve, 2000));
          }
        } catch {
          if (attempts < maxAttempts) {
            await new Promise(resolve => setTimeout(resolve, 2000));
          }
        }
      }

      if (invite) {
        setInviteEmail(invite.email || '');
        setInviteName(invite.full_name || '');
        setFormData(prev => ({
          ...prev,
          email: invite.email || '',
          full_name: invite.full_name || '',
        }));
        // Phone pre-fill
        if (invite.phone) {
          let phoneNumber = invite.phone;
          let detectedCountry = COUNTRY_CODES[0];
          const fromInvite = COUNTRY_CODES.find(c => invite.phone.startsWith(c.code));
          if (fromInvite) {
            detectedCountry = fromInvite;
            phoneNumber = invite.phone.replace(fromInvite.code, '');
          }
          setSelectedCountry(detectedCountry);
          setFormData(prev => ({ ...prev, phone: phoneNumber }));
        }
        setSignupMode('allowed');
      } else {
        setSignupMode('invalid_token');
      }
      setCheckingToken(false);
    } else {
      setSignupMode('pricing_wall');
    }
  };

  // Google OAuth callback
  useEffect(() => {
    const hash = window.location.hash;

    // Don't process hash as Google OAuth if this is a password recovery redirect
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('type') === 'recovery') return;

    if (hash.includes('error=')) {
      const params = new URLSearchParams(hash.substring(1));
      window.history.replaceState(window.history.state, '', window.location.pathname);
      // Supabase refused a locked login: a closed account (its deletion is pending).
      if (params.get('error_code') === 'user_banned') {
        setClosedAccount({ web: true });
        return;
      }
      toast.error(params.get('error_description') || t('Google Sign-In failed'));
      return;
    }
    if (!hash.includes('access_token') && !mobileGoogleCompleted) return;
    if (mobileGoogleCompleted) window.sessionStorage.removeItem(COMPLETE_KEY);

    setGoogleLoading(true);
    const processSession = async () => {
      try {
        const supabase = await getSupabase();
        const { data: { session }, error } = await supabase.auth.getSession();
        if (error || !session) throw error || new Error(t('No session found'));

        const user = session.user;
        if (mobileGoogleCompleted && !user.identities?.some(identity => identity.provider === 'google')) {
          throw new Error(t('Google did not return a valid sign-in. Please try again.'));
        }
        const now = new Date(Date.now() + 8 * 3600 * 1000).toISOString().replace('Z', '').replace('T', ' ').substring(0, 23);

        // Token gate: check if this is a brand-new Supabase auth user
        const createdAt = user.created_at ? new Date(user.created_at) : null;
        const isNewAuthUser = createdAt && (Date.now() - createdAt.getTime()) < 60 * 1000;
        const tokenInUrl = new URLSearchParams(window.location.search).get('token');
        const isBypass = BYPASS_EMAILS.includes((user.email || '').toLowerCase());
        // From the free sign-up (/Join, or the Sign Up tab): a new account is welcome
        // without a plan; Join then asks for name and mobile number (and a password, but not
        // after Google).
        const joinInUrl = new URLSearchParams(window.location.search).get('join') === '1';

        if (isNewAuthUser && !tokenInUrl && !isBypass && !joinInUrl) {
          // Reject the session. Do not expose a public admin deletion endpoint merely
          // to clean up an unapproved OAuth identity.
          await supabase.auth.signOut({ scope: 'local' }); // this device only
          setGoogleLoading(false);
          window.history.replaceState(window.history.state, '', window.location.pathname);
          setGoogleGateError('true');
          return;
        }

        // Token-gated Google signup: verify the Google email matches the invite email
        if (isNewAuthUser && tokenInUrl && !isBypass) {
          const { data: inviteRow } = await supabase
            .rpc('get_invite_by_token', { p_token: tokenInUrl })
            .maybeSingle();
          const invite = inviteRow?.status === 'pending' ? inviteRow : null;
          const inviteEmailForCheck = invite?.email?.toLowerCase();
          if (inviteEmailForCheck && user.email?.toLowerCase() !== inviteEmailForCheck) {
            await supabase.auth.signOut({ scope: 'local' }); // this device only
            setGoogleLoading(false);
            window.history.replaceState(window.history.state, '', `${window.location.pathname}?token=${tokenInUrl}`);
            setGoogleSignupError(t('Please sign up with the email address used during payment ({email})', { email: invite.email }));
            return;
          }
        }

        const { data: existingAppUser } = await supabase
          .from('app_users')
          .select('id, created_date, onboarding_completed, tenant_id, role, phone')
          .eq('email', user.email)
          .limit(1);

        let existingRow = existingAppUser?.[0] || null;
        let appUsersRowId = existingRow?.id;
        const returningAccount = Boolean(existingRow);

        if (existingRow) {
          await supabase.from('app_users').update({ last_login_at: now }).eq('id', appUsersRowId);
        } else {
          const { error: insertError } = await supabase.from('app_users').insert({
            email: user.email,
            full_name: user.user_metadata?.full_name || user.user_metadata?.name || user.email,
            auth_provider: 'google',
            role: 'admin',
            is_active: true,
            onboarding_completed: false,
            last_login_at: now,
          });
          if (insertError) throw insertError;

          // Sync phone from merchant_invites if available
          if (tokenInUrl) {
            const { data: inviteData } = await supabase
              .rpc('get_invite_by_token', { p_token: tokenInUrl })
              .maybeSingle();

            if (inviteData?.phone) {
              await supabase
                .from('app_users')
                .update({ phone: inviteData.phone })
                .eq('email', user.email);
              console.log('✓ Phone synced from merchant_invites:', inviteData.phone);
            }
          }

          const { data: fetchedUser, error: fetchError } = await supabase
            .from('app_users')
            .select('id, created_date, onboarding_completed, tenant_id, role, phone')
            .eq('email', user.email)
            .single();
          if (fetchError) throw fetchError;
          existingRow = fetchedUser;
          appUsersRowId = fetchedUser?.id;
        }

        if (!appUsersRowId) throw new Error(t('Failed to create or find user record.'));

        const appUser = {
          id: appUsersRowId,
          email: user.email,
          full_name: user.user_metadata?.full_name || user.user_metadata?.name || user.email,
          avatar_url: user.user_metadata?.avatar_url,
          provider: 'google',
          role: existingRow?.role || 'admin',
          onboarding_completed: existingRow?.onboarding_completed || false,
          tenant_id: existingRow?.tenant_id || null,
          phone: existingRow?.phone || null,
          created_date: existingRow?.created_date || now,
          last_login_at: now,
        };
        setAppUser(appUser);

        // Mark merchant invite as registered
        if (tokenInUrl) {
          await supabase
            .from('merchant_invites')
            .update({ status: 'registered', updated_date: new Date().toISOString() })
            .eq('token', tokenInUrl)
            .eq('status', 'pending');
        }

        const destination = accountDeletionDestination(appUser.onboarding_completed ? homeFor(appUser) : (joinInUrl ? '/Join' : await landingWithoutShop(supabase, appUser)));
        // An account that was already there is welcomed back on the page this opens; a new
        // one isn't (Join still asks for its details).
        if (returningAccount) welcomeBackOn(destination);
        completeAuthNavigation(destination);
      } catch (err) {
        toast.error(err.message || t('Google Sign-In failed'));
        setGoogleLoading(false);
        window.history.replaceState(window.history.state, '', window.location.pathname);
      }
    };

    processSession();
  }, []);

  // Google in the Android app on a closed account: Supabase refused the locked login, so
  // Sellio's server checks Google's ID token itself and says what happens to the account.
  const openGoogleClosedAccount = async (err) => {
    const proof = { googleIdToken: err.idToken, nonce: err.nonce };
    const reply = await callClosedAccount({ action: 'status', ...proof });
    setGoogleLoading(false);
    if (reply?.ok && reply.closed) setClosedAccount({ proof, closed: reply.closed });
    else toast.error(closedAccountMessage(reply));
  };

  const handleGoogleSignIn = async () => {
    setGoogleGateError('');
    setGoogleLoading(true);
    try {
      // Sign Up tab: creating a free account with Google is allowed (join=1).
      const started = await startGoogleSignIn({
        redirectTo: isLogin ? `${getBaseUrl()}/Auth` : `${getBaseUrl()}/Auth?join=1`,
      });
      if (started?.cancelled) setGoogleLoading(false); // Google's picker closed in the app
    } catch (err) {
      if (err?.name === 'GoogleAccountClosed') {
        await openGoogleClosedAccount(err);
        return;
      }
      // Google refusing the account says what to do instead, in the page's language.
      toast.error(err?.name === 'GoogleSignInRefused' ? t(err.message) : err.message || t('Google Sign-In failed. Please try again.'));
      setGoogleLoading(false);
    }
  };

  const handleForgotStart = async () => {
    if (!forgotPhone.trim()) return;
    setForgotErrors({});
    setForgotLoading(true);
    try {
      const cleanPhone = forgotPhone.replace(/^0+/, '');
      const fullPhone = forgotCountry.code + cleanPhone;
      setForgotFullPhone(fullPhone);

      // Sellio's server (phone-auth) finds the account and sends the reset email in the
      // background, so the account's email address never reaches the browser: only a
      // masked one (al•••@gmail.com) comes back to show.
      const result = await callPhoneAuth({ action: 'reset', phone: fullPhone, redirect_to: `${getBaseUrl()}/Auth?type=recovery` });
      if (!result) throw new Error(t('Something went wrong. Please try again.'));

      if (!result.ok) {
        if (result.code === 'not_found') {
          setForgotErrors({ phone: t('No account found for this phone number.') });
          focusFirst({ phone: true }, ['phone'], () => 'forgot-phone');
        } else {
          setForgotErrors({ form: t('Too many reset requests. Please try again in {waitText}.', { waitText: waitText(result.retry_after_minutes) }) });
        }
        return;
      }

      setForgotPlan(result.priority_support ? 'pro' : '');

      if (result.kind === 'staff') {
        // Staff logins have no email of their own: the shop owner resets their password.
        setForgotErrors({ form: t('Staff passwords are reset by the shop owner. Please ask your owner to reset yours.') });
        return;
      }

      setForgotMaskedEmail(result.masked_email || '');
      setForgotStep(4);
    } catch (err) {
      setForgotErrors({ form: err.message || t('Something went wrong. Please try again.') });
    } finally {
      setForgotLoading(false);
    }
  };

  const handleForgotCollectEmail = async () => {
    // Placeholder-email accounts cannot safely prove ownership with only a phone
    // number and a newly supplied email. Keep the account locked instead of exposing
    // an account-takeover path; an owner-assisted reset flow will replace this.
    setForgotErrors({ form: t('This staff account needs an owner-assisted password reset. Please contact your Sellio account owner.') });
  };

  const handleForgotSetPassword = async () => {
    const found = {};
    if (!forgotNewPassword || forgotNewPassword.length < 6) found.password = t('Please choose a password of at least 6 characters.');
    else if (forgotNewPassword !== forgotConfirmPassword) found.confirm = t('The passwords don’t match.');
    if (found.password || found.confirm) {
      setForgotErrors(found);
      focusFirst(found, ['password', 'confirm'], (name) => `forgot-${name}`);
      return;
    }
    setForgotErrors({});
    setForgotLoading(true);
    try {
      // Reached here via the Supabase recovery email link — a session already exists.
      // This applies to both owners and staff now, since staff also go through the
      // same resetPasswordForEmail flow after providing a valid email.
      const supabase = await getSupabase();
      const { error } = await supabase.auth.updateUser({ password: forgotNewPassword });
      if (error) throw error;
      // Supabase Auth is the only password authority. Never duplicate password
      // material in the public application profile.
      // After a password change, sign out on every device (deliberately not 'local').
      await supabase.auth.signOut();

      toast.success(t('Password updated successfully!'));
      setTimeout(() => { window.location.replace(`${getBaseUrl()}/Auth`); }, 800);
    } catch (err) {
      const message = accountErrorMessage(err) || t('Failed to update password.');
      setForgotErrors(/password/i.test(String(err?.message || '')) ? { password: message } : { form: message });
    } finally {
      setForgotLoading(false);
    }
  };

  const handleGoogleSignUp = async () => {
    setGoogleSignupError('');
    setGoogleLoading(true);
    try {
      const redirectTo = urlToken
        ? `${getBaseUrl()}/Auth?token=${encodeURIComponent(urlToken)}`
        : `${getBaseUrl()}/Auth`;
      const started = await startGoogleSignIn({
        redirectTo,
        ...(inviteEmail ? { queryParams: { login_hint: inviteEmail } } : {}),
      });
      if (started?.cancelled) setGoogleLoading(false); // Google's picker closed in the app
    } catch (err) {
      if (err?.name === 'GoogleAccountClosed') {
        await openGoogleClosedAccount(err);
        return;
      }
      toast.error(err.message || t('Google Sign-Up failed. Please try again.'));
      setGoogleLoading(false);
    }
  };

  const showSuccess = (message) => {
    toast.custom(() => (
      <IslandMessage icon={<ToastBadge kind="success">{TOAST_TICK}</ToastBadge>} title={message} note={t('You\'re all set. Redirecting now...')} />
    ));
  };

  // A business sign-up the server refused, on its field when it's about one.
  const signUpProblem = (error) => {
    const text = `${error?.message || ''} ${error?.details || ''} ${error?.code || ''}`;
    if (error?.code === '23505' && /phone/i.test(text)) return { phone: accountErrorMessage(error) };
    if (/already (been )?registered|user_already_exists|email_exists/i.test(text)) {
      return formData.email.trim()
        ? { email: t('This email already has a Sellio account. Log in instead.') }
        : { phone: accountErrorMessage({ hint: 'phone_taken' }) };
    }
    if (/password should be at least|weak password|weak_password/i.test(text)) return { password: accountErrorMessage(error) };
    return null;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanPhone = formData.phone.replace(/^0+/, '');
    // What's missing or wrong, on the fields, before anything is sent.
    const found = {};
    if (isLogin) {
      if (!formData.phone.trim()) found.phone = t('Please enter your mobile number.');
      if (!formData.password) found.password = t('Please enter your password.');
    } else {
      if (!formData.full_name.trim()) found.full_name = t('Please enter your name.');
      if (!selectedCountry.validate(cleanPhone)) found.phone = t('Please enter a valid {name} mobile number ({hint}).', { name: selectedCountry.name, hint: t(selectedCountry.hint) });
      if (formData.email.trim() && !isEmail(formData.email)) found.email = t('Please enter a valid email address.');
      if (formData.password.length < 6) found.password = t('Please choose a password of at least 6 characters.');
    }
    if (Object.keys(found).length) {
      setErrors(found);
      focusFirst(found, ['full_name', 'phone', 'email', 'password'], (name) => `auth-${name}`);
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      const supabase = await getSupabase();
      const fullPhone = selectedCountry.code + cleanPhone;

      if (isLogin) {
        // Sellio's server (phone-auth) checks the phone number and password and hands back
        // this browser's session, so the account's email address never reaches the browser.
        // Supabase Auth still validates the password. app_users is profile data only.
        const result = await callPhoneAuth({ action: 'sign_in', phone: fullPhone, password: formData.password });
        if (!result) throw new Error(t('Could not sign in right now. Please try again.'));
        // A closed account (its deletion is pending) and the right password: when it will be
        // deleted, and the choice to keep it or start again (components/auth/ClosedAccount).
        if (result.code === 'closed' && result.closed) {
          setClosedAccount({ proof: { phone: fullPhone, password: formData.password }, closed: result.closed });
          return;
        }
        if (!result.ok || !result.session?.access_token || !result.session?.refresh_token) {
          throw signInProblem(result);
        }
        const { error } = await supabase.auth.setSession({
          access_token: result.session.access_token,
          refresh_token: result.session.refresh_token,
        });
        if (error) throw error;

        // Signed in: the user can now read their own profile row (and only that row).
        const { data: rows, error: profileError } = await supabase
          .from('app_users')
          .select('id, email, full_name, role, onboarding_completed, tenant_id, phone')
          .eq('phone', fullPhone)
          .limit(1);
        if (profileError) throw profileError;
        const appUserRow = rows?.[0];
        if (!appUserRow) throw new Error(t('Account profile not found. Please contact support.'));

        // If tenant_id is missing from app_users, look it up from tenant_users
        let tenantId = appUserRow.tenant_id;
        if (!tenantId) {
          const { data: tuRows } = await supabase
            .from('tenant_users')
            .select('tenant_id')
            .eq('user_email', appUserRow.email)
            .eq('status', 'active')
            .limit(1);
          tenantId = tuRows?.[0]?.tenant_id || null;
        }

        const userForCookie = { ...appUserRow, tenant_id: tenantId };
        setAppUser(userForCookie);
        // Straight on to the app (it loads its first page in full), no extra pause. That load
        // would wipe a message shown here, so the page it opens says "Welcome back!".
        const destination = accountDeletionDestination(appUserRow.onboarding_completed ? homeFor(appUserRow) : await landingWithoutShop(supabase, appUserRow));
        welcomeBackOn(destination);
        completeAuthNavigation(destination);

      } else {
        // SIGNUP: check bypass list
        const emailToUse = formData.email.trim();
        const isBypass = BYPASS_EMAILS.includes(emailToUse.toLowerCase());

        if (!isBypass && signupMode !== 'allowed') {
          setErrors({ form: t('Please purchase a plan to register.') });
          setLoading(false);
          return;
        }

        const authEmail = emailToUse || `${fullPhone.replace('+', '')}@sellio.app`;

        const { error: signUpError } = await supabase.auth.signUp({ email: authEmail, password: formData.password });
        if (signUpError) throw signUpError;

        const { error: insertError } = await supabase.from('app_users').insert({
          email: authEmail,
          full_name: formData.full_name,
          phone: fullPhone,
          auth_provider: 'phone',
          onboarding_completed: false,
          is_active: true,
          role: 'admin',
        });
        if (insertError) throw insertError;

        const { data: rows } = await supabase
          .from('app_users')
          .select('id, email, full_name, role, onboarding_completed, tenant_id, phone')
          .eq('phone', fullPhone)
          .limit(1);

        const appUserRow = rows?.[0];
        setAppUser(appUserRow || { email: authEmail, full_name: formData.full_name, role: 'admin', onboarding_completed: false });

        // Mark merchant invite as registered
        if (urlToken) {
          await supabase
            .from('merchant_invites')
            .update({ status: 'registered', updated_date: new Date().toISOString() })
            .eq('token', urlToken)
            .eq('status', 'pending');
        }

        showSuccess(t('Account created!'));
        setTimeout(() => { completeAuthNavigation(createPageUrl('Onboarding')); }, 500);
      }
    } catch (error) {
      const fields = error?.fields || (!isLogin && signUpProblem(error));
      if (fields) {
        setErrors(fields);
        // A wrong number or password: the password is the one to type again.
        focusFirst(fields, isLogin ? ['password', 'phone'] : ['full_name', 'phone', 'email', 'password'], (name) => `auth-${name}`);
      } else {
        setErrors({ form: error.message || t('An unexpected error occurred') });
      }
    } finally {
      setLoading(false);
    }
  };

  // Signed in with an email code: the account's profile for this device, then where it belongs,
  // as after a phone sign-in. An account that hasn't finished signing up goes on to finish it
  // (Join).
  const finishEmailSignIn = async (supabase, address) => {
    const { data: rows } = await supabase
      .from('app_users')
      .select('id, email, full_name, role, onboarding_completed, tenant_id, phone')
      .eq('email', address)
      .limit(1);
    const appUserRow = rows?.[0] || null;
    if (appUserRow) {
      let tenantId = appUserRow.tenant_id;
      if (!tenantId) {
        const { data: tuRows } = await supabase
          .from('tenant_users')
          .select('tenant_id')
          .eq('user_email', appUserRow.email)
          .eq('status', 'active')
          .limit(1);
        tenantId = tuRows?.[0]?.tenant_id || null;
      }
      setAppUser({ ...appUserRow, tenant_id: tenantId });
    }
    let destination;
    if (appUserRow?.onboarding_completed) {
      destination = homeFor(appUserRow);
    } else {
      const { data: status } = await supabase.rpc('my_account_status');
      destination = !appUserRow || nextStepFor(status) === 'finish' ? '/Join' : await landingWithoutShop(supabase, appUserRow);
    }
    destination = accountDeletionDestination(destination);
    welcomeBackOn(destination);
    completeAuthNavigation(destination);
  };

  // "Email me a code", and Resend: Supabase emails a code to an account's address (no new
  // accounts from the login page).
  const sendLoginCode = async (e, again = false) => {
    e?.preventDefault?.();
    const address = (again ? codeSentTo : loginEmail).trim().toLowerCase();
    const problem = !isEmail(address) ? t('Please enter a valid email address.')
      : isStaffLoginEmail(address) ? t('That’s a staff login. Staff log in with their mobile number and password.') : '';
    if (problem) {
      setErrors({ loginEmail: problem });
      focusFirst({ loginEmail: true }, ['loginEmail'], () => 'auth-login-email');
      return;
    }
    setErrors({});
    setCodeNotice('');
    setEmailBusy(true);
    try {
      const supabase = await getSupabase();
      const { error } = await supabase.auth.signInWithOtp({
        email: address,
        options: { shouldCreateUser: false, emailRedirectTo: LOGIN_CODE_REDIRECT },
      });
      if (error) throw error;
      setLoginEmail(address);
      setCodeSentTo(address);
      setCode('');
      setCodeCooldown(RESEND_SECONDS);
    } catch (err) {
      // This address was emailed less than a minute ago: that email's code is the one that works.
      const wait = emailResendWait(err);
      if (wait !== null) {
        setLoginEmail(address);
        setCodeSentTo(address);
        setCodeCooldown(Math.max(1, wait));
        setCodeNotice(t('No new code was sent: one went to this address less than a minute ago. Use the code in the newest email from Sellio.'));
        return;
      }
      // No Sellio account has this address (Supabase: "Signups not allowed for otp").
      if (err?.code === 'otp_disabled' || /signups not allowed/i.test(String(err?.message || ''))) {
        setCodeSentTo('');
        setErrors({ loginEmail: t('There’s no Sellio account with this email.'), noAccount: true });
        focusFirst({ loginEmail: true }, ['loginEmail'], () => 'auth-login-email');
        return;
      }
      setErrors({ form: accountErrorMessage(err) });
    } finally {
      setEmailBusy(false);
    }
  };

  // A closed account (its deletion is pending): Supabase refused the code without using it up.
  // The code's token_hash is what the email's link would carry, so the closed-account server
  // finds the account by it, as for Join's link (closed_account_by_email_link).
  const openCodeClosedAccount = async (address, token) => {
    const proof = { emailTokenHash: emailCodeTokenHash(address, token), emailLinkType: 'magiclink' };
    const reply = await callClosedAccount({ action: 'status', ...proof });
    if (reply?.ok && reply.closed) {
      setClosedAccount({ proof, closed: reply.closed, email: typeof reply.email === 'string' && reply.email ? reply.email : address });
      return;
    }
    if (reply?.code === 'link_invalid' || reply?.code === 'invalid') {
      setCode('');
      setErrors({ code: t('That code isn’t right, or it has expired. Check the newest email from Sellio, or send a new code.') });
      return;
    }
    setErrors({ form: reply ? closedAccountMessage(reply) : t('Can’t reach Sellio. Check your connection and try again.') });
  };

  const checkLoginCode = async (e, typed) => {
    e?.preventDefault?.();
    if (emailBusy) return;
    const token = String(typed ?? code).replace(/\D/g, '');
    if (token.length !== CODE_LENGTH) {
      setErrors({ code: t('Please enter the 6-digit code from the email.') });
      document.getElementById('auth-code')?.focus();
      return;
    }
    setErrors({});
    setEmailBusy(true);
    let leaving = false;
    try {
      const supabase = await getSupabase();
      const { data, error } = await supabase.auth.verifyOtp({ email: codeSentTo, token, type: 'email' });
      if (isClosedLoginError(error)) {
        await openCodeClosedAccount(codeSentTo, token);
        return;
      }
      if (isExpiredLinkError(error)) {
        setCode('');
        setErrors({ code: t('That code isn’t right, or it has expired. Check the newest email from Sellio, or send a new code.') });
        setTimeout(() => document.getElementById('auth-code')?.focus(), 0);
        return;
      }
      if (error?.status === 429 || error?.code === 'over_request_rate_limit') {
        setErrors({ form: t('Too many tries. Please wait a few minutes and try again.') });
        return;
      }
      if (error) throw error;
      leaving = true;
      setLeavingCode(true);
      await new Promise((resolve) => setTimeout(resolve, 120)); // the Back step goes first
      await finishEmailSignIn(supabase, data?.session?.user?.email || data?.user?.email || codeSentTo);
    } catch (err) {
      leaving = false;
      setLeavingCode(false);
      setErrors({ form: accountErrorMessage(err) });
    } finally {
      if (!leaving) setEmailBusy(false);
    }
  };

  // The six boxes: the last digit checks the code straight away.
  const typeCode = (next) => {
    setCode(next);
    if (errors.code || errors.form) setErrors({});
    if (next.length === CODE_LENGTH && !emailBusy) checkLoginCode(null, next);
  };

  // The icon beside the button (lib/biometricSignIn.js): the phone checks the fingerprint or face,
  // Sellio's server answers with a one-time token for this phone's account, and that signs them in.
  const [biometricLeaving, setBiometricLeaving] = useState(false);
  const logInWithBiometric = async () => {
    setErrors({});
    const result = await biometric.logIn();
    if (!result) return; // cancelled
    if (!result.tokenHash) { setErrors({ form: result.message }); return; }
    setBiometricLeaving(true);
    try {
      const supabase = await getSupabase();
      const { data, error } = await supabase.auth.verifyOtp({ token_hash: result.tokenHash, type: 'magiclink' });
      if (error) throw error;
      await finishEmailSignIn(supabase, data?.session?.user?.email || data?.user?.email);
    } catch (err) {
      setBiometricLeaving(false);
      setErrors({ form: accountErrorMessage(err) });
    }
  };
  const biometricBusy = biometric.busy === 'login' || biometricLeaving;

  // Keep my account is done (a code's closed account): the account is open again, and the same
  // code (Supabase didn't use it up while the account was closed) now signs them in.
  const continueAfterCodeRestore = async () => {
    const proof = closedAccount?.proof;
    setClosedAccount(null);
    setEmailBusy(true);
    try {
      const supabase = await getSupabase();
      const { data, error } = await supabase.auth.verifyOtp({ token_hash: proof?.emailTokenHash, type: proof?.emailLinkType || 'magiclink' });
      if (error) {
        setCodeSentTo('');
        setCode('');
        setErrors({ form: t('Your account is open again. Send a new code to log in.') });
        setEmailBusy(false);
        return;
      }
      await finishEmailSignIn(supabase, data?.session?.user?.email || data?.user?.email || codeSentTo);
    } catch (err) {
      setErrors({ form: accountErrorMessage(err) });
      setEmailBusy(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('type') === 'recovery') {
      setForgotMode(true);
      setForgotStep(3);
      // Reset emails that link straight here carry a token_hash: exchange it for the
      // reset session (links that go through Supabase first arrive with the session).
      const tokenHash = params.get('token_hash');
      if (tokenHash) {
        setForgotLoading(true);
        getSupabase()
          .then((supabase) => supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' }))
          .then(({ error }) => {
            if (error) throw error;
            window.history.replaceState(window.history.state, '', `${window.location.pathname}?type=recovery`);
          })
          .catch(async (error) => {
            window.history.replaceState(window.history.state, '', window.location.pathname);
            // A closed account (its deletion is pending): Supabase refused the link without
            // using it up, so the same link opens the closed-account screen (Alvin, 5 Nov 2026).
            if (isClosedLoginError(error)) {
              const proof = { emailTokenHash: tokenHash, emailLinkType: 'recovery' };
              const reply = await callClosedAccount({ action: 'status', ...proof });
              if (reply?.ok && reply.closed) {
                setForgotMode(false);
                setClosedAccount({ proof, closed: reply.closed, email: typeof reply.email === 'string' ? reply.email : '' });
                return;
              }
            }
            toast.error(t('This reset link has expired or was already used. Please request a new one.'));
            setForgotStep(1);
          })
          .finally(() => setForgotLoading(false));
      }
    }
  }, []);

  // Sellio's apps don't sell plans (sellsPlans) and the iPhone app has no Google sign-in yet.
  const plansSold = sellsPlans();
  const googleOffered = googleSignInAvailable();
  const showInvalidToken = !isLogin && signupMode === 'invalid_token';
  // Show the form if: login tab, OR (signup tab AND allowed), OR (signup tab AND bypass email typed)
  const showForm = isLogin || signupMode === 'allowed' || (signupMode === 'pricing_wall' && BYPASS_EMAILS.includes(formData.email.trim().toLowerCase()));

  // Also while it finishes the app's Google sign-in (the launch splash stays over it).
  if (authChecking || (mobileGoogleCompleted && googleLoading)) {
    return <AppLoader visible={true} />;
  }

  // Sign Up (no paid invite in the link): the free sign-up's first step straight away, its email
  // and Google (Alvin, 17 Nov 2026). It is Join's own first screen, with Login / Sign Up on it, so
  // the email it sends, Check your email and the rest work as on /Join.
  if (!isLogin && !urlToken && !closedAccount && !forgotMode) {
    return <Join embedded initialEmail={signUpEmail} onLogin={() => { setIsLogin(true); setErrors({}); }} />;
  }

  // A closed account found by an email code: Continue signs in with the same code's link.
  const codeClosedAccount = Boolean(closedAccount?.proof?.emailTokenHash);

  return (
    <>
      <style>{`
        .orange-scroll::-webkit-scrollbar { width: 4px; }
        .orange-scroll::-webkit-scrollbar-track { background: transparent; }
        .orange-scroll::-webkit-scrollbar-thumb { background: #fe7824; border-radius: 4px; }
      `}</style>
      <div
        className="min-h-[100dvh] w-full flex flex-col items-center justify-center p-4"
        style={{ background: 'radial-gradient(ellipse at top left, #faeee6 0%, #fdf6f2 30%, #ffffff 60%, #fdf4f0 100%)' }}
        onClick={() => setShowCountryDropdown(false)}
      >
        <div className="w-full max-w-sm sm:max-w-md">
          {/* The sign-up's card (Alvin, 17 Nov 2026): the awning on its top edge and, on Login,
              the stall with the swinging Sellio sign (components/auth/JoinStall.jsx), without
              the sign-up's stickers, and "Welcome back!". Its counter changes every 4 seconds,
              as Sign Up's does (rotate; Alvin, 20 Nov 2026). */}
          <div className="auth-card relative bg-white rounded-2xl shadow-xl p-8 pt-0 overflow-hidden" data-testid="auth-card">
            {closedAccount || forgotMode ? (
              <div className="join-stall-awning -mx-8 mb-6" aria-hidden="true" />
            ) : (
              <JoinStall stickers={false} rotate>
                <div className="join-stall-welcome px-8">
                  <h1>{isLogin ? t('Welcome back!') : t('Welcome!')}</h1>
                  <p>{isLogin ? t('Log in to your Sellio account.') : t('Let\'s get you started')}</p>
                </div>
              </JoinStall>
            )}
            {closedAccount ? (
              <ClosedAccount
                {...closedAccount}
                onBack={() => setClosedAccount(null)}
                {...(codeClosedAccount ? {
                  onRestored: continueAfterCodeRestore,
                  onStartOver: () => { const address = closedAccount.email || codeSentTo; setClosedAccount(null); goSignUp(address); },
                } : {})}
              />
            ) : forgotMode ? (
              <div>
                {/* Back button + title */}
                <div className="flex items-center gap-3 mb-6">
                  <button
                    type="button"
                    onClick={leaveForgotPassword}
                    className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 transition-colors border-none cursor-pointer"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>
                  </button>
                  <div>
                    <p className="text-base font-semibold text-slate-800">
                      {forgotStep === 1 && t('Reset Password')}
                      {forgotStep === 2 && t('Confirm Your Email')}
                      {forgotStep === 3 && t('New Password')}
                      {forgotStep === 4 && t('Check Your Email')}
                    </p>
                    <p className="text-xs text-slate-400">
                      {forgotStep === 1 && t('Enter your registered phone number')}
                      {forgotStep === 2 && t('We need a valid email to send your reset link')}
                      {forgotStep === 3 && t('Choose a new password')}
                      {forgotStep === 4 && t('Reset link sent')}
                    </p>
                  </div>
                </div>

                {/* Step 1 — Phone entry */}
                {forgotStep === 1 && (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">{t('Phone Number')}</label>
                      <div className="flex gap-2">
                        <div className="relative" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => setShowForgotCountryDropdown(!showForgotCountryDropdown)}
                            className="flex items-center gap-1.5 px-3 py-2.5 border border-slate-200 rounded-xl text-sm bg-white hover:bg-slate-50 transition-colors whitespace-nowrap"
                          >
                            <span>{forgotCountry.flag}</span>
                            <span className="text-slate-700">{forgotCountry.code}</span>
                            <ChevronDown className="w-3 h-3 text-slate-400" />
                          </button>
                          {showForgotCountryDropdown && (
                            <div className="orange-scroll absolute top-full left-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-50 max-h-48 overflow-y-auto min-w-[130px]">
                              {COUNTRY_CODES.map((c) => (
                                <button
                                  key={c.code}
                                  type="button"
                                  onClick={() => { setForgotCountry(c); setShowForgotCountryDropdown(false); fixForgotField('phone'); }}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50 transition-colors text-left"
                                >
                                  <span>{c.flag}</span>
                                  <span className="text-slate-600">{c.name}</span>
                                  <span className="text-slate-400 ml-auto">{c.code}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="relative flex-1">
                          <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                          <input
                            id="forgot-phone"
                            type="tel"
                            placeholder={forgotCountry.placeholder}
                            value={forgotPhone}
                            onChange={(e) => { setForgotPhone(e.target.value); fixForgotField('phone'); }}
                            className={`w-full pl-9 pr-4 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 ${fieldBorder(forgotErrors.phone)}`}
                            {...fieldProps('forgot-phone', forgotErrors.phone)}
                          />
                        </div>
                      </div>
                      <FieldError id="forgot-phone-error">{forgotErrors.phone}</FieldError>
                    </div>
                    <FormError>{forgotErrors.form}</FormError>
                    <button
                      type="button"
                      onClick={handleForgotStart}
                      disabled={forgotLoading || !forgotPhone.trim()}
                      className="w-full py-3 rounded-xl text-white font-semibold text-sm transition-opacity disabled:opacity-70"
                      style={{ background: 'linear-gradient(to bottom, #ffaa6e, #fe7824, #e86a1a)' }}
                    >
                      {forgotLoading ? t('Please wait...') : t('Continue')}
                    </button>
                  </div>
                )}

                {/* Step 2 — Collect a real email for accounts still on the placeholder address */}
                {forgotStep === 2 && (
                  <div className="space-y-4">
                    <div className="flex items-start gap-3 p-3 bg-amber-50 border border-amber-200 rounded-xl">
                      <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                      <p className="text-xs text-amber-800">{t('We don\'t have a valid email on file for this account yet. Enter one below to receive your password reset link.')}</p>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">{t('Email Address')}</label>
                      <div className="relative">
                        <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input
                          type="email"
                          placeholder="you@example.com"
                          value={forgotStaffEmail}
                          onChange={(e) => setForgotStaffEmail(e.target.value)}
                          className="w-full pl-9 pr-4 py-2.5 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-orange-300 focus:border-orange-400"
                        />
                      </div>
                    </div>
                    <FormError>{forgotErrors.form}</FormError>
                    <button
                      type="button"
                      onClick={handleForgotCollectEmail}
                      disabled={forgotLoading || !forgotStaffEmail.trim()}
                      className="w-full py-3 rounded-xl text-white font-semibold text-sm transition-opacity disabled:opacity-70"
                      style={{ background: 'linear-gradient(to bottom, #ffaa6e, #fe7824, #e86a1a)' }}
                    >
                      {forgotLoading ? t('Sending...') : t('Send Reset Link')}
                    </button>
                  </div>
                )}

                {/* Step 3 — New password */}
                {forgotStep === 3 && (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">{t('New Password')}</label>
                      <div className="relative">
                        <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input
                          id="forgot-password"
                          type="password"
                          placeholder={t('Min. 6 characters')}
                          value={forgotNewPassword}
                          onChange={(e) => { setForgotNewPassword(e.target.value); fixForgotField('password'); }}
                          className={`w-full pl-9 pr-4 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 ${fieldBorder(forgotErrors.password)}`}
                          {...fieldProps('forgot-password', forgotErrors.password)}
                        />
                      </div>
                      <FieldError id="forgot-password-error">{forgotErrors.password}</FieldError>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">{t('Confirm Password')}</label>
                      <div className="relative">
                        <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input
                          id="forgot-confirm"
                          type="password"
                          placeholder={t('Re-enter password')}
                          value={forgotConfirmPassword}
                          onChange={(e) => { setForgotConfirmPassword(e.target.value); fixForgotField('confirm'); }}
                          className={`w-full pl-9 pr-4 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 ${fieldBorder(forgotErrors.confirm)}`}
                          {...fieldProps('forgot-confirm', forgotErrors.confirm)}
                        />
                      </div>
                      <FieldError id="forgot-confirm-error">{forgotErrors.confirm}</FieldError>
                    </div>
                    <FormError>{forgotErrors.form}</FormError>
                    <button
                      type="button"
                      onClick={handleForgotSetPassword}
                      disabled={forgotLoading || !forgotNewPassword || !forgotConfirmPassword}
                      className="w-full py-3 rounded-xl text-white font-semibold text-sm transition-opacity disabled:opacity-70"
                      style={{ background: 'linear-gradient(to bottom, #ffaa6e, #fe7824, #e86a1a)' }}
                    >
                      {forgotLoading ? t('Saving...') : t('Set New Password')}
                    </button>
                  </div>
                )}

                {/* Step 4 — Email sent confirmation */}
                {forgotStep === 4 && (
                  <div className="space-y-4">
                    <div className="flex flex-col items-center py-4 gap-3">
                      <div className="w-14 h-14 rounded-full bg-green-50 flex items-center justify-center">
                        <Check className="w-7 h-7 text-green-500" />
                      </div>
                      <p className="text-sm font-semibold text-slate-800 text-center">{t('Reset link sent!')}</p>
                      <p className="text-xs text-slate-500 text-center leading-relaxed">
                        {forgotMaskedEmail ? <>{t('We sent it to {forgotMaskedEmail}.', { forgotMaskedEmail: <span className="font-semibold text-slate-700">{forgotMaskedEmail}</span> })}{' '}</> : null}
                        {t('Check your email inbox and click the reset link. It may take a minute to arrive.')}
                      </p>
                    </div>
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                      <p className="text-xs font-semibold text-slate-600 mb-2">{t('Need further help?')}</p>
                      <a
                        href="mailto:hello@sellio.sg"
                        className="flex items-center gap-2 text-xs text-slate-600 hover:text-orange-500 transition-colors mb-2"
                      >
                        <Mail className="w-3.5 h-3.5 flex-shrink-0" />
                        hello@sellio.sg
                      </a>
                      {forgotPlan === 'pro' && (
                        <a
                          {...outsideLinkProps(`https://wa.me/6589627927?text=Hi%2C%20I%20need%20help%20resetting%20my%20Sellio%20password.%20My%20registered%20phone%20is%3A%20${encodeURIComponent(forgotFullPhone)}`)}
                          className="flex items-center gap-2 text-xs font-medium text-green-700 hover:text-green-800 transition-colors"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" className="flex-shrink-0"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.373 0 0 5.373 0 12c0 2.136.564 4.14 1.548 5.874L0 24l6.336-1.524A11.952 11.952 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.818 9.818 0 01-5.006-1.371l-.36-.214-3.732.898.934-3.617-.235-.372A9.818 9.818 0 1112 21.818z"/></svg>
                          {t('WhatsApp Priority Support')}
                        </a>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => { setForgotMode(false); setForgotStep(1); setForgotErrors({}); }}
                      className="w-full py-2.5 rounded-xl text-sm font-medium text-slate-600 border border-slate-200 bg-white hover:bg-slate-50 transition-colors"
                    >
                      {t('Back to Login')}
                    </button>
                  </div>
                )}
              </div>
            ) : (
            <>
            {/* Login / Sign Up (Sign Up is the free sign-up's first step, above, unless a paid
                invite's link brought them here), in the middle, and the language at the row's far
                right (Alvin, 19 Nov 2026; index.css .auth-tabs-row). Reset password and the closed
                account have none: they come after Login, where the language was picked. */}
            <div className="auth-tabs-row mb-4">
              <div className="auth-tabs">
                <button type="button" aria-pressed={isLogin} onClick={() => { setIsLogin(true); setErrors({}); }}>{t('Login')}</button>
                <button type="button" aria-pressed={!isLogin} onClick={() => goSignUp()}>{t('Sign Up')}</button>
              </div>
              <AppLanguageSwitch className="auth-tabs-language" />
            </div>

            {/* Login: a mobile number and password, or a code emailed to them (Alvin, 17 Nov 2026);
                no pills, the one in use underlined (18 Nov) */}
            {isLogin && (
              <div className="auth-how mb-4" role="group" aria-label={t('Log in with')}>
                <button type="button" aria-pressed={method === 'phone'} onClick={() => chooseMethod('phone')}>
                  <Phone aria-hidden="true" /><span className="auth-how-label">{t('Mobile No.')}</span>
                </button>
                <button type="button" aria-pressed={method === 'email'} onClick={() => chooseMethod('email')}>
                  <Mail aria-hidden="true" /><span className="auth-how-label">{t('Email')}</span>
                </button>
              </div>
            )}

            {/* Invalid token message */}
            {showInvalidToken && (
              <div className="mb-4">
                <div className="flex items-start gap-3 p-4 bg-red-50 border border-red-200 rounded-xl mb-4">
                  <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-red-700">
                    {t('This invite link is invalid or has expired.')}{plansSold ? ' ' + t('Please purchase a plan to get started.') : ''}
                  </p>
                </div>
                {plansSold ? (
                  <button
                    onClick={() => { setSignupMode('pricing_wall'); setShowPricingModal(true); }}
                    className="w-full py-2.5 rounded-xl text-white text-sm font-semibold"
                    style={{ background: 'linear-gradient(to bottom, #ffaa6e, #fe7824, #e86a1a)' }}
                  >
                    {t('View Plans')}
                  </button>
                ) : (
                  <p className="text-center text-sm text-slate-500">{t(PLANS_ON_WEBSITE)}</p>
                )}
              </div>
            )}

            {/* Token checking — matches the bouncing-dots style used everywhere else */}
            {checkingToken && (
              <div className="flex flex-col items-center justify-center py-8 gap-3">
                <style>{`
                  @keyframes sellio-bounce-inline { 0%, 60%, 100% { transform: translateY(0); } 30% { transform: translateY(-8px); } }
                  .sellio-dot-inline-1 { animation: sellio-bounce-inline 1.2s ease-in-out infinite 0ms; background: #fb923c; }
                  .sellio-dot-inline-2 { animation: sellio-bounce-inline 1.2s ease-in-out infinite 200ms; background: #e0449a; }
                  .sellio-dot-inline-3 { animation: sellio-bounce-inline 1.2s ease-in-out infinite 400ms; background: #8b2fc9; }
                `}</style>
                <div style={{ display: 'flex', gap: 7 }}>
                  <span className="sellio-dot-inline-1" style={{ width: 8, height: 8, borderRadius: '50%', display: 'inline-block' }} />
                  <span className="sellio-dot-inline-2" style={{ width: 8, height: 8, borderRadius: '50%', display: 'inline-block' }} />
                  <span className="sellio-dot-inline-3" style={{ width: 8, height: 8, borderRadius: '50%', display: 'inline-block' }} />
                </div>
                <p className="text-sm text-slate-500">{t('Verifying your payment...')}</p>
              </div>
            )}

            {/* The mobile number and password (Login), or a paid invite's sign-up */}
            {showForm && !checkingToken && (!isLogin || method === 'phone') && (
              <form onSubmit={handleSubmit} className="auth-fields space-y-4" noValidate>
                {!isLogin && (
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">{t('Name *')}</label>
                    <div className="relative">
                      <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input
                        id="auth-full_name"
                        type="text"
                        placeholder={t('John Doe')}
                        value={formData.full_name}
                        onChange={(e) => { setFormData({ ...formData, full_name: e.target.value }); fixField('full_name'); }}
                        readOnly={signupMode === 'allowed' && !!inviteName}
                        required
                        className={`w-full pl-9 pr-4 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 ${fieldBorder(errors.full_name)} ${signupMode === 'allowed' && !!inviteName ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                        {...fieldProps('auth-full_name', errors.full_name)}
                      />
                    </div>
                    <FieldError id="auth-full_name-error">{errors.full_name}</FieldError>
                    {signupMode === 'allowed' && !!inviteName && (
                      <p className="text-xs text-slate-400 mt-1">{t('Name pre-filled from your registration.')}</p>
                    )}
                  </div>
                )}

                <div>
                  <label htmlFor="auth-phone" className="block text-sm font-medium text-slate-700 mb-1">{isLogin ? t('Mobile number') : t('Phone Number *')}</label>
                  <div className="flex gap-2">
                    <div className="relative" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        aria-label={t('Country code')}
                        onClick={() => setShowCountryDropdown(!showCountryDropdown)}
                        className="flex items-center gap-1.5 px-3 py-2.5 border border-slate-200 rounded-xl text-sm bg-white hover:bg-slate-50 transition-colors whitespace-nowrap"
                      >
                        <span>{selectedCountry.flag}</span>
                        <span className="text-slate-700">{selectedCountry.code}</span>
                        <ChevronDown className="w-3 h-3 text-slate-400" />
                      </button>
                      {showCountryDropdown && (
                        <div className="orange-scroll absolute top-full left-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-50 max-h-48 overflow-y-auto min-w-[130px]">
                          {COUNTRY_CODES.map((c) => (
                            <button
                              key={c.code}
                              type="button"
                              onClick={() => { setSelectedCountry(c); setShowCountryDropdown(false); fixField('phone'); }}
                              className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50 transition-colors text-left"
                            >
                              <span>{c.flag}</span>
                              <span className="text-slate-600">{c.name}</span>
                              <span className="text-slate-400 ml-auto">{c.code}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="relative flex-1">
                      <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input
                        id="auth-phone"
                        type="tel"
                        placeholder={selectedCountry.placeholder}
                        value={formData.phone}
                        onChange={(e) => { setFormData({ ...formData, phone: e.target.value }); fixField('phone'); }}
                        required
                        className={`w-full pl-9 pr-4 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 ${fieldBorder(errors.phone)}`}
                        {...fieldProps('auth-phone', errors.phone)}
                      />
                    </div>
                  </div>
                  <FieldError id="auth-phone-error">{errors.phone}</FieldError>
                </div>

                {!isLogin && (
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      Email {signupMode === 'allowed' && inviteEmail ? '' : <span className="text-slate-400 font-normal">{t('(optional)')}</span>}
                    </label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input
                        id="auth-email"
                        type="email"
                        placeholder="john@example.com"
                        value={formData.email}
                        onChange={(e) => { setFormData({ ...formData, email: e.target.value }); fixField('email'); }}
                        readOnly={signupMode === 'allowed' && !!inviteEmail}
                        className={`w-full pl-9 pr-4 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 ${fieldBorder(errors.email)} ${signupMode === 'allowed' && inviteEmail ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : ''}`}
                        {...fieldProps('auth-email', errors.email)}
                      />
                    </div>
                    <FieldError id="auth-email-error">{errors.email}</FieldError>
                    {signupMode === 'allowed' && inviteEmail && (
                      <p className="text-xs text-slate-400 mt-1">{t('Email pre-filled from your invite.')}</p>
                    )}
                  </div>
                )}

                <div>
                  {/* "Forgot password?" sits on the label's line (saves a row) */}
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <label htmlFor="auth-password" className="block text-sm font-medium text-slate-700">{isLogin ? t('Password') : t('Password *')}</label>
                    {isLogin && (
                      <button
                        type="button"
                        onClick={() => { setForgotMode(true); setForgotStep(1); setForgotErrors({}); }}
                        className="text-xs text-orange-500 hover:text-orange-600 font-medium bg-transparent border-none cursor-pointer p-0"
                      >
                        {t('Forgot password?')}
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      id="auth-password"
                      type="password"
                      placeholder={t('Enter password')}
                      value={formData.password}
                      onChange={(e) => { setFormData({ ...formData, password: e.target.value }); fixField('password'); }}
                      required
                      className={`w-full pl-9 pr-4 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 ${fieldBorder(errors.password)}`}
                      {...fieldProps('auth-password', errors.password)}
                    />
                  </div>
                  <FieldError id="auth-password-error">{errors.password}</FieldError>
                </div>

                <FormError>{errors.form}</FormError>

                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={loading || biometricBusy}
                    className="flex-1 min-w-0 py-3 rounded-xl text-white font-semibold text-sm transition-opacity disabled:opacity-70"
                    style={BUTTON_STYLE}
                  >
                    {loading ? t('Please wait...') : isLogin ? t('Login') : t('Sign Up')}
                  </button>
                  {isLogin && biometric.saved && <BiometricButton kind={biometric.kind} busy={biometricBusy} disabled={loading} onClick={logInWithBiometric} />}
                </div>
              </form>
            )}

            {/* Login with an email: the address, then the 6-digit code from the email */}
            {isLogin && method === 'email' && !codeSentTo && (
              <form onSubmit={sendLoginCode} className="space-y-4" noValidate>
                <div>
                  <label htmlFor="auth-login-email" className="block text-sm font-medium text-slate-700 mb-1">{t('Email')}</label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" aria-hidden="true" />
                    <input
                      id="auth-login-email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={loginEmail}
                      onChange={(e) => { setLoginEmail(e.target.value); setErrors({}); }}
                      className={`w-full pl-9 pr-4 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 ${fieldBorder(errors.loginEmail)}`}
                      aria-invalid={errors.loginEmail ? 'true' : undefined}
                      aria-describedby={errors.loginEmail ? 'auth-login-email-error auth-login-email-hint' : 'auth-login-email-hint'}
                    />
                  </div>
                  <FieldError id="auth-login-email-error">{errors.loginEmail}</FieldError>
                  {errors.noAccount && (
                    <button type="button" onClick={() => goSignUp(loginEmail.trim().toLowerCase())}
                      className="mt-1.5 text-xs font-semibold text-orange-600 underline underline-offset-2 hover:text-orange-700">
                      {t('Create a free account')}
                    </button>
                  )}
                  <p id="auth-login-email-hint" className="mt-1.5 text-xs text-slate-400">{t('We’ll email you a 6-digit code. No password needed.')}</p>
                </div>
                <FormError>{errors.form}</FormError>
                <div className="flex gap-2">
                  <button type="submit" disabled={emailBusy || biometricBusy || !loginEmail.trim()}
                    className="flex-1 min-w-0 py-3 rounded-xl text-white font-semibold text-sm transition-opacity disabled:opacity-70" style={BUTTON_STYLE}>
                    <span className="inline-flex items-center justify-center gap-2">
                      {emailBusy ? t('Sending…') : t('Email me a code')}{!emailBusy && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
                    </span>
                  </button>
                  {biometric.saved && <BiometricButton kind={biometric.kind} busy={biometricBusy} disabled={emailBusy} onClick={logInWithBiometric} />}
                </div>
              </form>
            )}
            {codeStage && (
              <form onSubmit={checkLoginCode} className="space-y-3" noValidate data-testid="login-code-form">
                <p className="mx-auto flex w-fit max-w-full items-center justify-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700" data-testid="login-code-sent">
                  <BadgeCheck className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{t('Code sent to {email}', { email: codeSentTo })}</span>
                </p>
                {codeNotice && (
                  <p role="status" className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs leading-relaxed text-amber-800">{codeNotice}</p>
                )}
                <div>
                  <label htmlFor="auth-code" className="block text-center text-sm font-medium text-slate-700">{t('Enter the 6-digit code')}</label>
                  <CodeBoxes id="auth-code" value={code} onChange={typeCode} error={errors.code} busy={emailBusy} />
                  <div className="flex justify-center"><FieldError id="auth-code-error">{errors.code}</FieldError></div>
                  <p className="mt-2 text-center text-xs text-slate-400">{t('Not there? Check your spam folder.')}</p>
                </div>
                <FormError>{errors.form}</FormError>
                <button type="submit" disabled={emailBusy}
                  className="w-full py-3 rounded-xl text-white font-semibold text-sm transition-opacity disabled:opacity-70" style={BUTTON_STYLE}>
                  {emailBusy ? t('Please wait...') : t('Log in')}
                </button>
                <button type="button" onClick={(e) => sendLoginCode(e, true)} disabled={emailBusy || codeCooldown > 0}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 transition-colors disabled:text-slate-400 disabled:hover:bg-white">
                  <Clock className="w-4 h-4" aria-hidden="true" />
                  {codeCooldown > 0 ? t('Resend code in {time}', { time: resendTime(codeCooldown) }) : t('Resend code')}
                </button>
                <button type="button" onClick={differentEmail}
                  className="block mx-auto pt-1 text-xs font-semibold text-orange-500 hover:text-orange-600">
                  {t('Use a different email')}
                </button>
              </form>
            )}

            {/* Google signup option — shown on signup tab when token is valid */}
            {!isLogin && signupMode === 'allowed' && !checkingToken && googleOffered && (
              <>
                <div className="my-4 flex items-center gap-3">
                  <div className="flex-1 h-px bg-slate-200" />
                  <span className="text-xs text-slate-400 font-medium">{t('or sign up with')}</span>
                  <div className="flex-1 h-px bg-slate-200" />
                </div>
                <button
                  type="button"
                  onClick={handleGoogleSignUp}
                  disabled={googleLoading}
                  className="w-full flex items-center justify-center gap-3 py-2.5 border border-slate-200 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-70"
                >
                  {googleLoading ? (
                    <div className="w-4 h-4 border-2 border-slate-300 border-t-slate-600 rounded-full animate-spin" />
                  ) : (
                    <svg className="w-4 h-4" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/>
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                    </svg>
                  )}
                  {googleLoading ? t('Redirecting...') : t('Sign up with Google')}
                </button>
                {googleSignupError && (
                  <div className="mt-3 flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-xl">
                    <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
                    <p className="text-xs text-red-700">{googleSignupError}</p>
                  </div>
                )}
              </>
            )}

            {/* Divider + Google — on Login (not while typing an emailed code) */}
            {!checkingToken && googleOffered && isLogin && !codeStage && (
              <>
                <div className="my-4 flex items-center gap-3">
                  <div className="flex-1 h-px bg-slate-200" />
                  <span className="text-xs text-slate-400 font-medium">{t('or continue with')}</span>
                  <div className="flex-1 h-px bg-slate-200" />
                </div>

                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={googleLoading}
                  className="w-full flex items-center justify-center gap-3 py-2.5 border border-slate-200 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-70"
                >
                  {googleLoading ? (
                    <div className="w-4 h-4 border-2 border-slate-300 border-t-slate-600 rounded-full animate-spin" />
                  ) : (
                    <svg className="w-4 h-4" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/>
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                    </svg>
                  )}
                  {googleLoading ? t('Redirecting...') : t('Sign in with Google')}
                </button>

                {googleGateError && (
                  <div className="mt-3 flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-xl">
                    <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                    <p className="text-xs text-amber-800">
                      {t('There’s no Sellio account for this Google email yet.')}{' '}
                      <button type="button" onClick={() => goSignUp()} style={{ fontWeight: 600, color: '#d97706', textDecoration: 'underline' }}>{t('Create a free account')}</button>
                      {plansSold && (
                        <>
                          {' '}{t('or')}{' '}
                          <span onClick={() => setShowPricingModal(true)} style={{ fontWeight: 600, color: '#d97706', textDecoration: 'underline', cursor: 'pointer' }}>{t('see business plans')}</span>
                        </>
                      )}.
                    </p>
                  </div>
                )}
              </>
            )}

            {!checkingToken && (
              <p className="mt-5 text-center text-[11px] leading-relaxed text-slate-400">
                <TermsLine />
              </p>
            )}
            </>
            )}
          </div>
        </div>

      </div>

      {showPricingModal && <AuthPricingModal onClose={() => setShowPricingModal(false)} />}
    </>
  );
}


