import React, { useState } from 'react';
import { Lock, Check } from 'lucide-react';
import { useTenant } from '../tenant/TenantContext';
import { getSupabase } from '@/lib/supabaseClient';
import { RUPIAH_NOTE, plansFor, rupiahAmount, shopCheckoutLink, outletLine } from '@/lib/plans';
import { usePlanRegion } from '@/lib/usePlanRegion';
import PlanFootnotes from './PlanFootnotes';
import PlansOnWebsite from './PlansOnWebsite';
import { sellsPlans, openOutside } from '@/lib/nativeApp';
import { useAppText, N_ } from '@/lib/appText';
import { useOutlets } from '@/lib/outlets';
import OutletPlanNote, { outletPlanCase } from '@/components/outlets/OutletPlanNote';

// Presentation only: prices, Stripe links and features come from lib/plans.js (an Indonesian
// shop gets Indonesia's, with about what they come to in rupiah).
const PLAN_STYLE = {
  starter: { description: N_('Perfect for small businesses just getting started'), color: 'blue' },
  growth: { description: N_('For growing businesses with higher demands'), color: 'purple', badge: N_('Most Popular') },
  pro: { description: N_('Enterprise-grade solution for maximum scalability'), color: 'gold' },
};

// Sellio platform screen: same palette for every tenant, never the tenant theme.
// The plan the merchant had is highlighted with the Sellio pink-purple gradient, other plans
// use Sellio's own blue-purple (the sign-up orange is for signing in and up only: Alvin,
// 30 Nov 2026).
const SELLIO_PINK_PURPLE = 'linear-gradient(90deg, #e0449a, #8b2fc9)';
const THEME_BUTTON = 'linear-gradient(135deg, #3b82f6 0%, #9333ea 100%)';
const PLAN_RANK = { starter: 0, growth: 1, pro: 2 };

export default function UpgradeWall({ currentTier: currentTierProp = null }) {
  const { t } = useAppText();
  const [annual, setAnnual] = useState(false);
  const { tenantId, subscription, user, tenant } = useTenant();
  const region = usePlanRegion(tenant);
  const PLANS = plansFor(region).map((plan) => ({ ...plan, ...PLAN_STYLE[plan.key] }));
  // Outlets: an extra outlet's plan is its main's; a main with outlets changes plan with us.
  const { data: outletInfo } = useOutlets(tenantId, !!tenant && tenant.seller_type !== 'individual');
  const outletCase = outletPlanCase(tenant, outletInfo);

  // Locked = cancelled, suspended, past due, or an expired trial. A locked
  // account has no current plan to protect: every plan is selectable, and the
  // plan it had is only used to highlight "Resubscribe".
  const subStatus = subscription?.status;
  const trialExpired = subStatus === 'trial' && subscription?.current_period_end
    && new Date(subscription.current_period_end) < new Date();
  const isLockedAccount = ['cancelled', 'suspended', 'past_due'].includes(subStatus) || !!trialExpired;
  const previousTier = subscription?.tier ?? null;
  const currentTier = isLockedAccount ? null : (currentTierProp ?? previousTier);

  // Always tied to this store: stripe-webhook uses client_reference_id to attach the new
  // subscription to the EXISTING tenant and unlock it. A returning (locked) merchant never gets a
  // second free trial. Stripe's page then says to go back to Sellio (shopCheckoutLink).
  const getLink = (plan) => shopCheckoutLink(plan.key, {
    yearly: annual,
    trial: !isLockedAccount && !tenant?.has_used_trial,
    tenantId,
    email: user?.email && !/@sellio\.app$/i.test(user.email) ? user.email : '',
    region,
  });

  const isFocus = (plan) => isLockedAccount && plan.key === previousTier;

  const getButtonLabel = (plan) => {
    if (isLockedAccount) return isFocus(plan) ? t('Resubscribe →') : t('Choose plan →');
    if (currentTier === null) return t('Get Started →');
    if (plan.key === currentTier) return t('Current Plan');
    return (PLAN_RANK[plan.key] ?? 0) > (PLAN_RANK[currentTier] ?? 0) ? t('Upgrade →') : t('Downgrade →');
  };

  const isCurrentPlan = (plan) => currentTier !== null && plan.key === currentTier;

  const heading = subStatus === 'cancelled' ? t('Your subscription has ended') : t('Your trial has ended');
  const previousPlanName = PLANS.find(p => p.key === previousTier)?.name;

  const handleSignOut = async () => {
    try {
      const supabase = await getSupabase();
      await supabase.auth.signOut({ scope: 'local' }); // this device only
    } catch (e) {
      console.warn('Sign out error:', e);
    }
    window.location.replace('/Auth');
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center px-4 py-10">
      <img
        src="/branding/sellio-logo.webp"
        alt="Sellio"
        className="h-12 sm:h-14 w-auto object-contain mb-8"
      />

      <div style={{ background: '#fff', borderRadius: 20, width: '100%', maxWidth: 820, padding: '32px 24px 28px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)' }}>
        <div className="w-14 h-14 rounded-full bg-red-50 flex items-center justify-center mx-auto mb-4">
          <Lock className="w-6 h-6 text-red-500" />
        </div>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: '#0f172a', textAlign: 'center', marginBottom: 4 }}>{heading}</h1>
        {outletCase ? (
          <OutletPlanNote shop={tenant} info={outletInfo} className="mt-3 text-center" />
        ) : !sellsPlans() ? (
          // Sellio's apps sell no plans.
          <PlansOnWebsite className="text-center" note={t('Your data is safe and comes back as soon as your plan is active again.')} />
        ) : (
        <>
        <p style={{ fontSize: 13, color: '#64748b', textAlign: 'center', marginBottom: 20, maxWidth: 460, marginLeft: 'auto', marginRight: 'auto' }}>
          {previousPlanName
            ? t('Resubscribe to {previousPlanName} or choose another plan to continue. Your data is safe and returns as soon as you subscribe.', { previousPlanName })
            : t('Choose a plan to continue using Sellio. Your data is safe and returns as soon as you subscribe.')}
        </p>

        {/* Monthly / Annual switch — same as the sign-up pricing card */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 24 }}>
          <span onClick={() => setAnnual(false)} style={{ fontSize: 13, fontWeight: 500, color: !annual ? '#0f172a' : '#94a3b8', cursor: 'pointer' }}>{t('Monthly')}</span>
          <button
            type="button"
            role="switch"
            aria-checked={annual}
            aria-label={t('Bill annually')}
            onClick={() => setAnnual(v => !v)}
            style={{ position: 'relative', width: 44, height: 24, borderRadius: 12, background: annual ? '#16a34a' : '#cbd5e1', border: 'none', cursor: 'pointer', flexShrink: 0, transition: 'background 0.2s' }}
          >
            <span style={{ position: 'absolute', top: 2, width: 20, height: 20, borderRadius: '50%', background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.2)', transition: 'left 0.2s', left: annual ? 22 : 2 }} />
          </button>
          <span onClick={() => setAnnual(true)} style={{ fontSize: 13, fontWeight: 500, color: annual ? '#0f172a' : '#94a3b8', cursor: 'pointer' }}>{t('Annual')}</span>
          {annual && <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 20, background: '#dcfce7', color: '#15803d' }}>{t('2 months free')}</span>}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 16 }}>
          {PLANS.map((plan) => {
            const focus = isFocus(plan);
            const current = isCurrentPlan(plan);
            const price = annual ? plan.yearly : plan.monthly;
            const saving = plan.monthly * 12 - plan.yearly;
            return (
              <div
                key={plan.key}
                style={{
                  position: 'relative', borderRadius: 16, display: 'flex', flexDirection: 'column', overflow: 'hidden',
                  // Focus card: pink-purple gradient border. Others: no border.
                  border: focus ? '2px solid transparent' : 'none',
                  background: focus ? `linear-gradient(#fff, #fff) padding-box, ${SELLIO_PINK_PURPLE} border-box` : '#fff',
                  boxShadow: focus ? '0 6px 24px rgba(224,68,154,0.18)' : '0 1px 4px rgba(0,0,0,0.08)',
                }}
              >
                <div style={{ padding: '20px 20px 16px', flex: 1, display: 'flex', flexDirection: 'column' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                    <span style={{ fontSize: 15, fontWeight: 700, color: '#0f172a' }}>{plan.name}</span>
                    {focus && <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 20, background: '#fce7f3', color: '#be185d', whiteSpace: 'nowrap' }}>{t('Your previous plan')}</span>}
                    {current && <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 20, background: '#dcfce7', color: '#15803d', whiteSpace: 'nowrap' }}>{t('Current plan')}</span>}
                  </div>
                  <div style={{ margin: '10px 0 2px' }}>
                    <span style={{ fontSize: 26, fontWeight: 800, color: '#0f172a' }}>SGD {price}</span>
                    <span style={{ fontSize: 12, color: '#94a3b8', marginLeft: 4 }}>/{annual ? t('year') : t('month')}</span>
                  </div>
                  {region === 'ID' && <p data-testid="plan-rupiah" style={{ fontSize: 11, color: '#475569', fontWeight: 500, marginBottom: 2 }}>{t(RUPIAH_NOTE, { amount: rupiahAmount(price) })}</p>}
                  {annual && <p style={{ fontSize: 11, color: '#16a34a', fontWeight: 500, marginBottom: 4 }}>{t('Save SGD {saving}', { saving })}</p>}
                  <p data-testid="plan-outlets" style={{ fontSize: 11, color: '#7c3aed', fontWeight: 600, marginBottom: 6 }}>{outletLine(plan, annual, t, (amount) => `SGD ${amount}`)}</p>
                  <p style={{ fontSize: 11, color: '#64748b', marginBottom: 12 }}>{t(plan.description)}</p>
                  <ul style={{ flex: 1, marginBottom: 16, listStyle: 'none', padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {plan.features.map((f) => (
                      <li key={f} style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 11, color: '#475569' }}>
                        <Check style={{ width: 13, height: 13, color: '#22c55e', marginTop: 1, flexShrink: 0 }} />
                        {t(f)}
                      </li>
                    ))}
                  </ul>
                  {current ? (
                    <div style={{ width: '100%', padding: '10px 0', borderRadius: 12, fontSize: 13, fontWeight: 600, textAlign: 'center', background: '#e2e8f0', color: '#94a3b8' }}>
                      {t('Current Plan')}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openOutside(getLink(plan))}
                      style={{
                        width: '100%', padding: '10px 0', borderRadius: 12, fontSize: 13, fontWeight: 600, color: '#fff', border: 'none', cursor: 'pointer',
                        background: focus ? SELLIO_PINK_PURPLE : THEME_BUTTON,
                      }}
                    >
                      {getButtonLabel(plan)}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <PlanFootnotes showSetup={false} region={region} />
        </>
        )}
      </div>

      <p className="mt-8 text-sm text-slate-500">
        {t('Wrong account?')}{' '}
        <button
          type="button"
          onClick={handleSignOut}
          className="font-semibold text-slate-700 hover:text-slate-900 underline underline-offset-2 bg-transparent border-none cursor-pointer p-0"
        >
          {t('Sign out')}
        </button>
      </p>
    </div>
  );
}
