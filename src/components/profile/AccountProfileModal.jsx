import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { getSupabase } from '@/lib/supabaseClient';
import AccountDeletionRequest from './AccountDeletionRequest';
import { useTenant } from '@/components/tenant/TenantContext';
import { useSubscription } from '@/hooks/useSubscription';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from '@/components/ui/alert-dialog';
import { ChevronRight, X, Loader2, Eye, EyeOff, Lock, CreditCard, ExternalLink, LogOut } from 'lucide-react';
import { toast } from 'sonner';
import { showError } from '@/lib/plainError';
import { createPageUrl } from '@/utils';
import { openBillingPortal, formatBillingAmount } from '@/lib/billing';
import { sellsPlans, PLANS_ON_WEBSITE, outsideLinkProps } from '@/lib/nativeApp';
import { alertsKind, loadAlerts } from '@/lib/pushAlerts';
import { canOpenAppSettings, openAppSettings } from '@/lib/appSettings';
import { useBackToClose } from '@/lib/useBackToClose';
import { ORDER_ALERTS_EVENT } from '@/lib/useOrderAlerts';
import { ProfilePhotoEditor } from './ProfilePhoto';
import { AppLanguageRow } from '@/components/ui-custom/AppLanguageSwitch';
import { useAppText } from '@/lib/appText';
import { formatAppDate } from '@/lib/appDates';
import { useAppUser } from '@/lib/AppUserContext';
import { myOffers, setMyOffers } from '@/lib/announcements';

// Whether this phone (the Android app, src/lib/pushNotifications.js) or this browser (the
// website, src/lib/webPush.js) gets alerts, with Turn on while Sellio can still ask. The phone's
// settings for Sellio, or the browser's for the site, turn them off, or back on once they've
// been told no: in Sellio's app, Open Settings goes straight there (UX state 7, 14 Nov 2026).
// Checked again when Sellio comes back from them.
function DeviceAlertsRow({ kind }) {
  const { t } = useAppText();
  const [status, setStatus] = useState(null); // 'on' | 'off' | 'blocked' | 'unavailable'
  const [asking, setAsking] = useState(false);
  const push = useRef(null);
  const refresh = useCallback(async () => {
    try {
      push.current = push.current || await loadAlerts(kind);
      setStatus(await push.current.pushStatus());
    } catch {
      setStatus('unavailable');
    }
  }, [kind]);
  useEffect(() => {
    refresh();
    const again = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener('sellio:push-changed', refresh);
    document.addEventListener('visibilitychange', again);
    return () => {
      window.removeEventListener('sellio:push-changed', refresh);
      document.removeEventListener('visibilitychange', again);
    };
  }, [refresh]);

  if (!status || status === 'unavailable') return null;
  const web = kind === 'web';
  // Straight from the click: a browser only asks while the click is still going on.
  const turnOn = async () => {
    setAsking(true);
    const allowed = await push.current.ask().catch(() => false);
    setAsking(false);
    if (allowed) toast.success(web ? t('Alerts are on for this browser') : t('Alerts are on for this phone'));
    refresh();
  };
  const detail = (web ? {
    on: t("On for this browser. Change them in your browser's settings for this site."),
    off: t('Off in this browser'),
    blocked: t("Off. Allow notifications for this site in your browser's settings."),
  } : {
    on: t("On for this phone. Change them in your phone's settings for Sellio."),
    off: t('Off on this phone'),
    blocked: canOpenAppSettings()
      ? t('Off for Sellio on this phone, so new orders won’t ring here.')
      : t("Off. Turn them on in your phone's Settings: Apps → Sellio → Notifications."),
  })[status];
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm text-slate-700">{web ? t('Browser alerts') : t('Phone alerts')}</p>
        <p className="text-[11px] text-slate-400">{detail}</p>
      </div>
      {status === 'off' && (
        <Button size="sm" variant="outline" className="shrink-0" disabled={asking} onClick={turnOn}>
          {asking ? <Loader2 className="w-4 h-4 animate-spin" /> : t('Turn on')}
        </Button>
      )}
      {status === 'blocked' && !web && canOpenAppSettings() && (
        <Button size="sm" variant="outline" className="shrink-0" data-testid="alerts-open-settings" onClick={() => openAppSettings()}>
          {t('Open Settings')}
        </Button>
      )}
    </div>
  );
}

// Offers & news (Admin → Announcements, 17 Dec 2026): on unless turned off here or with an
// email's unsubscribe link. Off: no announcement at all (none in the app, no alert, no email).
// Shown once the account's setting has loaded (not while the database can't say).
function OffersRow() {
  const { t } = useAppText();
  const [on, setOn] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    myOffers().then((value) => { if (live) setOn(value !== false); }).catch(() => {});
    return () => { live = false; };
  }, []);
  if (on === null) return null;
  const change = async (checked) => {
    setOn(checked);
    setSaving(true);
    try {
      await setMyOffers(checked);
    } catch (err) {
      setOn(!checked);
      showError(err, t('Couldn’t save this setting'), { t });
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="flex items-center justify-between gap-3" data-testid="offers-row">
      <div>
        <p className="text-sm text-slate-700">{t('Offers & news')}</p>
        <p className="text-[11px] text-slate-400">{t('Deals, new shops and Sellio news. At most one every 3 days.')}</p>
      </div>
      <Switch checked={on} disabled={saving} onCheckedChange={change} aria-label={t('Offers & news')} />
    </div>
  );
}

function SectionHeader({ title }) {
  return (
    <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-400 px-1 mb-2 mt-6 first:mt-0">
      {title}
    </p>
  );
}

function SectionCard({ children, className = '' }) {
  return (
    <div className={`border border-slate-100 rounded-xl p-4 bg-white space-y-3 ${className}`}>
      {children}
    </div>
  );
}

export default function AccountProfileModal({ open, onClose, user, subscription: propSubscription, onOpenPricing, clearAppUser }) {
  const { t } = useAppText();
  // The signed-in account this phone keeps (lib/AppUserContext.jsx): the name Me and this panel show.
  const { updateAppUser } = useAppUser() || {};
  const { tenantId, isOwner, tenant, noStore, isLoading: shopLoading } = useTenant();
  const { subscription, tier } = useSubscription();
  const isPersonalShop = tenant?.seller_type === 'individual';
  const activeSub = subscription || propSubscription;
  // No shop on this account (none yet, or it was closed or removed, or this login's access to
  // it ended): no plan to show. Before 5 Nov 2026 this read "Starter Plan · Unknown".
  const shopless = Boolean(noStore) || (!tenantId && !shopLoading);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);

  const [emailNotifs, setEmailNotifs] = useState(true);
  const [orderAlerts, setOrderAlerts] = useState(true);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [confirmToggle, setConfirmToggle] = useState(null); // 'email' | 'orders' | null

  const [showDeleteAlert, setShowDeleteAlert] = useState(false);
  const [deletionRequested, setDeletionRequested] = useState(false);
  const [isOpeningBilling, setIsOpeningBilling] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  // Detect if user is email/password (not OAuth)
  const isEmailUser = !user?.app_metadata?.provider || user?.app_metadata?.provider === 'email';

  useEffect(() => {
    if (!open || !user) return;
    setFullName(user.full_name || '');
    setPhone(user.phone || '');
    setEmailNotifs(user.email_notifications !== false);
    setOrderAlerts(user.order_alerts !== false);

    // Fallback: cookie may be stale from before phone/preferences were tracked —
    // refetch fresh from DB so the modal always shows accurate data.
    if (user.id) {
      (async () => {
        try {
          const supabase = await getSupabase();
          const { data } = await supabase
            .from('app_users')
            .select('full_name, phone, email_notifications, order_alerts')
            .eq('id', user.id)
            .maybeSingle();
          if (data) {
            // The name as saved, which this phone may have kept from an older sign-in (or it was
            // changed on another device): shown here, and the rest of the app learns it too.
            const savedName = (data.full_name || '').trim();
            if (savedName && savedName !== (user.full_name || '')) {
              setFullName(savedName);
              updateAppUser?.({ full_name: savedName });
            }
            setPhone(data.phone || '');
            setEmailNotifs(data.email_notifications !== false);
            setOrderAlerts(data.order_alerts !== false);
          }
        } catch {}
      })();
    }
  }, [open, user]);

  // Phone / browser Back closes the account panel, like its ✕.
  useBackToClose(!!open, onClose);

  if (!open) return null;

  const initial = fullName?.charAt(0)?.toUpperCase() || user?.email?.charAt(0)?.toUpperCase() || 'U';

  // Plan name. A shop's plan comes from its subscription row; until that has loaded (or if a
  // shop has none) no plan name is guessed.
  const tierNames = { starter: t('Starter Plan'), growth: t('Growth Plan'), pro: t('Professional Plan') };
  const tierLabel = isPersonalShop
    ? t('Personal Seller (free)')
    : !activeSub
      ? (subscription === undefined && !shopless ? t('Loading plan…') : t('No plan'))
      : (tierNames[tier] ?? (tier ? t('{name} Plan', { name: tier.charAt(0).toUpperCase() + tier.slice(1) }) : t('Starter Plan')));

  // Status badge (none without a status)
  const statusConfig = (() => {
    if (isPersonalShop) return { label: t('Free'), color: 'bg-green-100 text-green-700' };
    switch (activeSub?.status) {
      case 'trial':    return { label: t('Trial'),    color: 'bg-amber-100 text-amber-700' };
      case 'active':   return { label: t('Active'),   color: 'bg-green-100 text-green-700' };
      case 'past_due': return { label: t('Past Due'), color: 'bg-red-100 text-red-700' };
      case 'suspended':return { label: t('Suspended'),color: 'bg-red-100 text-red-700' };
      case 'cancelled':return { label: t('Cancelled'),color: 'bg-slate-100 text-slate-500' };
      default:         return activeSub?.status ? { label: activeSub.status, color: 'bg-slate-100 text-slate-500' } : null;
    }
  })();

  // Billing cycle
  const billingCycle = activeSub?.billing_cycle === 'yearly' ? t('Annual') : activeSub?.billing_cycle === 'monthly' ? t('Monthly') : null;

  // Date sublabel
  const periodEnd = activeSub?.current_period_end ? new Date(activeSub.current_period_end) : null;
  const dateLabel = (() => {
    if (!periodEnd) return null;
    if (activeSub?.status === 'trial')    return t('Trial ends {date}', { date: formatAppDate(periodEnd, 'MMM d, yyyy') });
    if (activeSub?.status === 'active')   return t('Renews {date}', { date: formatAppDate(periodEnd, 'MMM d, yyyy') });
    if (activeSub?.status === 'past_due') return t('Payment overdue');
    return null;
  })();

  const showUpgrade = ['trial', 'active'].includes(activeSub?.status) && tier !== 'pro';
  const invoiceAmount = formatBillingAmount(
    activeSub?.invoice_amount_due_minor,
    activeSub?.invoice_currency || activeSub?.currency,
  );

  // Legacy planBadge for header badge (none for an account without a shop)
  const planBadge = shopless ? null : (statusConfig ? `${tierLabel} · ${statusConfig.label}` : tierLabel);

  // Saving the name (Alvin, 11 Dec 2026: "When I tried to update my profile, it was not saved"). It
  // was saved, but Me and this panel kept showing the name this phone remembered from signing in;
  // now they show the new one at once. An empty name isn't saved, and a save that changed no row
  // says so instead of "Profile saved".
  const handleSaveProfile = async () => {
    const name = fullName.trim();
    if (!name) {
      toast.error(t('Please enter your name.'));
      return;
    }
    setIsSavingProfile(true);
    try {
      const supabase = await getSupabase();
      const { data, error } = await supabase
        .from('app_users')
        .update({ full_name: name })
        .eq('id', user.id)
        .select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('No profile row was changed');
      setFullName(name);
      updateAppUser?.({ full_name: name });
      toast.success(t('Profile saved'));
    } catch (err) {
      showError(err, t('Couldn’t save your profile'), { t });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleUpdatePassword = async () => {
    if (newPassword !== confirmPassword) { toast.error(t('Passwords do not match')); return; }
    if (newPassword.length < 6) { toast.error(t('Password must be at least 6 characters')); return; }
    setIsUpdatingPassword(true);
    try {
      const supabase = await getSupabase();
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      toast.success(t('Password updated'));
      setShowPasswordForm(false);
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
    } catch (err) {
      showError(err, t('Couldn’t change your password'), { t });
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const persistPref = async (field, value) => {
    setSavingPrefs(true);
    try {
      const supabase = await getSupabase();
      const { error } = await supabase.from('app_users').update({ [field]: value }).eq('id', user.id);
      if (error) throw error;
      // An open Orders page or kitchen screen follows the change straight away.
      if (field === 'order_alerts') window.dispatchEvent(new CustomEvent(ORDER_ALERTS_EVENT, { detail: { on: value } }));
    } catch (err) {
      showError(err, t('Couldn’t save this setting'), { t });
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleEmailNotifsToggle = (checked) => {
    if (!checked) {
      setConfirmToggle('email');
      return;
    }
    setEmailNotifs(true);
    persistPref('email_notifications', true);
  };

  const handleOrderAlertsToggle = (checked) => {
    if (!checked) {
      setConfirmToggle('orders');
      return;
    }
    setOrderAlerts(true);
    persistPref('order_alerts', true);
  };

  const confirmDisable = () => {
    if (confirmToggle === 'email') {
      setEmailNotifs(false);
      persistPref('email_notifications', false);
    } else if (confirmToggle === 'orders') {
      setOrderAlerts(false);
      persistPref('order_alerts', false);
    }
    setConfirmToggle(null);
  };

  // Ends this phone's Supabase sign-in first, as Me › Sign out and the sidebar's button do. Until
  // 16 Nov 2026 this cleared only Sellio's own record (the app_session cookie), so the sign-in
  // still on the phone took the person straight back in from the sign-in page (Alvin: Me ›
  // Profile › Sign Out didn't sign Xie Lao Ma or Perfect Five out).
  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      const supabase = await getSupabase();
      await supabase.auth.signOut({ scope: 'local' }); // this device only
    } catch { /* Sellio's own record is cleared below all the same */ }
    clearAppUser?.();
    window.location.replace(createPageUrl('Auth'));
  };

  const handleManageBilling = async () => {
    setIsOpeningBilling(true);
    try {
      if (await openBillingPortal(tenantId)) setIsOpeningBilling(false); // the app stays here
    } catch (error) {
      showError(error, t('Couldn’t open billing'), { t });
      setIsOpeningBilling(false);
    }
  };

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-50 bg-black/40 lg:hidden"
        onClick={onClose}
      />

      {/* Bottom sheet / sidebar */}
      <div
        className="profile-modal-inner fixed z-50 bg-white flex flex-col"
        style={{
          bottom: 0,
          left: 0,
          top: 0,
          width: 'var(--sidebar-width, 260px)',
          borderRight: '1px solid #f1f5f9',
          boxShadow: '4px 0 24px rgba(0,0,0,0.10)',
          animation: 'slideInLeft 0.25s ease-out',
        }}
      >
        <style>{`
          @keyframes slideInLeft {
            from { transform: translateX(-100%); }
            to { transform: translateX(0); }
          }
          @media (max-width: 1023px) {
            .profile-modal-inner {
              top: auto !important;
              width: 100% !important;
              border-right: none !important;
              border-radius: 20px 20px 0 0 !important;
              max-height: 92vh !important;
              box-shadow: 0 -4px 24px rgba(0,0,0,0.12) !important;
              animation: slideUp 0.3s ease-out !important;
            }
          }
          @keyframes slideUp {
            from { transform: translateY(100%); }
            to { transform: translateY(0); }
          }
        `}</style>

        {/* Drag handle */}
        <div className="flex justify-center pt-3 pb-1 flex-shrink-0">
          <div className="w-10 h-1 rounded-full bg-slate-200" />
        </div>

        {/* Close button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center"
        >
          <X className="w-4 h-4 text-slate-500" />
        </button>

        {/* Scrollable content */}
        <div className="overflow-y-auto flex-1 px-5 pb-8" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 2rem)' }}>
          {/* Header */}
          <div className="flex flex-col items-center pt-4 pb-6">
            {/* Their photo (Google's, or one they chose): a tap changes it (Alvin, 10 Nov 2026). */}
            <div className="mb-3">
              <ProfilePhotoEditor
                email={user?.email}
                initial={initial}
                size={72}
                fallbackStyle={{ background: 'var(--color-primary-gradient, linear-gradient(135deg, #f97316, #ec4899, #8b5cf6))' }}
              />
            </div>
            <p className="text-lg font-bold text-slate-900">{fullName || user?.full_name || t('User')}</p>
            <p className="text-sm text-slate-400 mt-0.5">{user?.email}</p>
            {planBadge && (
              <span
                className="mt-2 text-xs font-semibold px-3 py-1 rounded-full text-white"
                style={{ background: 'var(--color-primary-gradient, linear-gradient(135deg, #f97316, #ec4899, #8b5cf6))' }}
              >
                {planBadge}
              </span>
            )}
          </div>

          {/* My Profile */}
          <SectionHeader title={t('My Profile')} />
          <SectionCard>
            <div>
              <Label className="text-xs text-slate-500 mb-1 block">{t('Full Name')}</Label>
              <Input className="h-10" value={fullName} onChange={e => setFullName(e.target.value)} placeholder={t('Your name')} />
            </div>
            <div>
              <Label className="text-xs text-slate-500 mb-1 block flex items-center gap-1.5">
                {t('Phone')}{' '}<Lock className="w-3 h-3 text-slate-300" />
              </Label>
              <Input className="h-10 bg-slate-50 text-slate-500 cursor-not-allowed" value={phone} disabled readOnly placeholder={t('Not set')} />
              <p className="text-[11px] text-slate-400 mt-1">{t('This is the number you use to log in and can\'t be changed here.')}</p>
            </div>
            <Button
              onClick={handleSaveProfile}
              disabled={isSavingProfile}
              className="w-full h-11 text-white gap-2"
              style={{ background: 'var(--color-primary-gradient)' }}
            >
              {isSavingProfile ? <><Loader2 className="w-4 h-4 animate-spin" />{' '}{t('Saving...')}</> : t('Save Profile')}
            </Button>
          </SectionCard>

          {/* Security — email users only */}
          {isEmailUser && (
            <>
              <SectionHeader title={t('Security')} />
              <SectionCard className="space-y-0 p-0 overflow-hidden">
                <button
                  className="w-full flex items-center justify-between px-4 py-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                  onClick={() => setShowPasswordForm(!showPasswordForm)}
                >
                  {t('Change Password')}
                  <ChevronRight className={`w-4 h-4 text-slate-400 transition-transform ${showPasswordForm ? 'rotate-90' : ''}`} />
                </button>
                {showPasswordForm && (
                  <div className="px-4 pb-4 space-y-3 border-t border-slate-100 pt-3">
                    <div>
                      <Label className="text-xs text-slate-500 mb-1 block">{t('New Password')}</Label>
                      <div className="relative">
                        <Input className="h-10 pr-10" type={showNewPw ? 'text' : 'password'} value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder={t('Min. 6 characters')} />
                        <button type="button" className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" onClick={() => setShowNewPw(!showNewPw)}>
                          {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <Label className="text-xs text-slate-500 mb-1 block">{t('Confirm Password')}</Label>
                      <Input className="h-10" type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder={t('Re-enter password')} />
                    </div>
                    <Button
                      onClick={handleUpdatePassword}
                      disabled={isUpdatingPassword || !newPassword || !confirmPassword}
                      className="w-full h-11 text-white"
                      style={{ background: 'var(--color-primary-gradient)' }}
                    >
                      {isUpdatingPassword ? <><Loader2 className="w-4 h-4 animate-spin" />{' '}{t('Updating...')}</> : t('Update Password')}
                    </Button>
                  </div>
                )}
              </SectionCard>
            </>
          )}

          {/* Subscription, or the way to a shop for an account without one */}
          {shopless ? (
            <>
              <SectionHeader title={t('Shop')} />
              <SectionCard>
                <div>
                  <p className="text-sm font-semibold text-slate-800" data-testid="profile-no-shop">{t('No shop on this account')}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{t('Open a shop to sell on Sellio.')}</p>
                </div>
                <Link
                  to="/Account"
                  onClick={onClose}
                  className="w-full h-11 rounded-lg text-white text-sm font-semibold flex items-center justify-center"
                  style={{ background: 'var(--color-primary-gradient, linear-gradient(135deg, #f97316, #ec4899, #8b5cf6))' }}
                >
                  {t('Open a shop')}
                </Link>
              </SectionCard>
            </>
          ) : (<>
          <SectionHeader title={t('Subscription')} />
          <SectionCard>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-800">{tierLabel}</p>
                {billingCycle && <p className="text-xs text-slate-400 mt-0.5">{billingCycle}</p>}
                {dateLabel && <p className="text-xs text-slate-400 mt-0.5">{dateLabel}</p>}
              </div>
              {statusConfig && (
                <span className={`text-xs font-semibold px-2.5 py-1 rounded-full flex-shrink-0 ${statusConfig.color}`}>
                  {statusConfig.label}
                </span>
              )}
            </div>
            {activeSub?.status === 'past_due' && (
              <div className="rounded-lg bg-red-50 border border-red-100 px-3 py-2.5">
                <p className="text-xs font-semibold text-red-800">
                  {invoiceAmount ? t('{invoiceAmount} is outstanding', { invoiceAmount }) : t('An invoice is outstanding')}
                </p>
                <p className="text-[11px] text-red-600 mt-0.5">
                  {t('Update the payment method or pay the Stripe invoice to restore active status.')}
                </p>
              </div>
            )}

            {isOwner && !sellsPlans() ? (
              // Sellio's apps sell no plans and take no plan payments.
              <p className="text-xs text-slate-500">{t(PLANS_ON_WEBSITE)}</p>
            ) : isOwner ? (
              <div className="space-y-2">
                {activeSub?.status === 'past_due' && activeSub?.invoice_hosted_url && (
                  <a
                    {...outsideLinkProps(activeSub.invoice_hosted_url)}
                    className="w-full h-11 rounded-lg bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-2"
                  >
                    {t('Pay outstanding invoice')}
                    <ExternalLink className="w-4 h-4" />
                  </a>
                )}
                {(showUpgrade || isPersonalShop) && (
                  <Button
                    className="w-full h-11 text-white font-semibold"
                    style={{ background: 'linear-gradient(135deg, #f97316, #ec4899, #8b5cf6)' }}
                    onClick={() => { onClose(); onOpenPricing?.(); }}
                  >
                    {/* A free home shop: a business plan, free for 7 days if the shop hasn't had its trial
                        (Alvin, 10 Nov 2026: "Upgrade to Business"). */}
                    {isPersonalShop ? t('Upgrade to Business') : t('Upgrade Plan')}
                  </Button>
                )}
                {activeSub?.stripe_customer_id && (
                  <Button
                    variant="outline"
                    className="w-full h-11 gap-2"
                    onClick={handleManageBilling}
                    disabled={isOpeningBilling}
                  >
                    {isOpeningBilling ? <Loader2 className="w-4 h-4 animate-spin" /> : <CreditCard className="w-4 h-4" />}
                    {t('Manage Billing')}
                  </Button>
                )}
              </div>
            ) : activeSub?.status === 'past_due' ? (
              <p className="text-xs text-amber-700">{t('Please ask the store owner to resolve billing.')}</p>
            ) : null}
          </SectionCard>
          </>)}

          {/* Preferences */}
          <SectionHeader title={t('Preferences')} />
          <SectionCard>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-700">{t('Email notifications')}</p>
                <p className="text-[11px] text-slate-400">{t('Password resets & account emails')}</p>
              </div>
              <Switch checked={emailNotifs} disabled={savingPrefs} onCheckedChange={handleEmailNotifsToggle} />
            </div>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-700">{t('Order alerts')}</p>
                <p className="text-[11px] text-slate-400">{t('Sound alert for new orders')}</p>
              </div>
              <Switch checked={orderAlerts} disabled={savingPrefs} onCheckedChange={handleOrderAlertsToggle} />
            </div>
            <OffersRow />
            {alertsKind() && <DeviceAlertsRow kind={alertsKind()} />}
            <AppLanguageRow />
          </SectionCard>

          {/* Sign out and Delete account as on Me (Alvin, 30 Nov 2026: "Keep it consistent and use
              the one that's in Me tab"), Delete account in red and underlined on both. */}
          <div className="pt-2">
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              data-testid="profile-sign-out"
              className="w-full h-12 rounded-2xl bg-white border border-slate-100 text-[15px] font-semibold text-rose-600 inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {signingOut ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}{' '}{t('Sign out')}
            </button>
            <p className="mt-2 text-center">
              <button
                type="button"
                onClick={() => setShowDeleteAlert(true)}
                data-testid="profile-delete-account"
                className="inline-block py-2 text-xs font-medium text-rose-600 underline underline-offset-2 hover:text-rose-700"
              >
                {t('Delete account')}
              </button>
            </p>
          </div>
        </div>
      </div>

      {/* Once asked, this phone is signed out: closing goes to Explore, as Continue does. */}
      <AlertDialog
        open={showDeleteAlert}
        onOpenChange={(next) => {
          if (deletionRequested) { if (!next) window.location.replace('/explore'); return; }
          setShowDeleteAlert(next);
        }}
      >
        <AlertDialogContent className="max-h-[90dvh] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Delete your Sellio account')}</AlertDialogTitle>
            <AlertDialogDescription>{deletionRequested ? t('Your request is in.') : t('What happens when you ask:')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AccountDeletionRequest email={user?.email} shopName={tenant?.name?.trim() || ''} onRequested={() => setDeletionRequested(true)} />
          {!deletionRequested && (
            <AlertDialogFooter>
              <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
            </AlertDialogFooter>
          )}
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirm disabling notifications */}
      <AlertDialog open={!!confirmToggle} onOpenChange={(v) => !v && setConfirmToggle(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmToggle === 'email' ? t('Turn off email notifications?') : t('Turn off order alerts?')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmToggle === 'email'
                ? t('If turned off, you won\'t be able to receive password reset links or other account and marketing emails in future.')
                : t('If turned off, you won\'t be notified when new orders come in — on this page, in Orders, or on the Kitchen Display.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 hover:bg-red-700 text-white" onClick={confirmDisable}>
              {t('Turn Off')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}