import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useTenant } from '@/components/tenant/TenantContext';
import Step1Combined from '@/components/onboarding/Step1Combined';
import Step2Business from '@/components/onboarding/Step2Business';
import Step4TablesQR from '@/components/onboarding/Step4TablesQR';
import Step5Confirmation from '@/components/onboarding/Step5Confirmation';
import OnboardingProgress from '@/components/onboarding/OnboardingProgress';
import AppLoader from '@/components/ui-custom/AppLoader';
import { isFnBIndustry } from '@/lib/industry';
import { createPageUrl } from '@/utils';
import { useBackToClose, handOverBackStep, removeBackStep } from '@/lib/useBackToClose';
import { finishBusinessSetup, loadSetupForm, needsBusinessSetup } from '@/lib/businessSetup';
import { placeToSave } from '@/lib/branchPlace';
import { savePlaceOf } from '@/lib/shopPlace';
import { useShopPlacesOpen } from '@/lib/worldAccess';
import { showError } from '@/lib/plainError';
import { useAppText } from '@/lib/appText';

// A home shop that moved to a business plan finishing what a new business sets up
// (lib/businessSetup.js; Alvin, 29 Nov 2026): the business onboarding's own steps and look, filled
// in from the shop. Business Theme and Branch Setup open with what it has; Menu Setup shows done
// when it has items (its menu is on Products) and Tables & QR when it has tables, and both are
// passed; the review's Finish saves it all. "I'll finish this later" goes to the Dashboard, whose
// card leads back here until the setup is done.
export default function BusinessSetup() {
  const { t, textKey } = useAppText();
  const navigate = useNavigate();
  const { tenant, isOwner, isLoading, subscription } = useTenant();
  const [formData, setFormData] = useState(null);
  const [current, setCurrent] = useState(1);
  const [visited, setVisited] = useState([]);
  const singleQrId = useRef(null);
  const placesOpen = useShopPlacesOpen();
  const ready = !isLoading && !!tenant;
  const allowed = ready && isOwner && needsBusinessSetup(tenant);

  // Only the owner of such a shop; anyone else goes to the Dashboard.
  useEffect(() => {
    if (ready && !allowed) navigate(createPageUrl('Dashboard'), { replace: true });
  }, [ready, allowed, navigate]);

  // What the shop has, read once.
  const tenantId = tenant?.id;
  useEffect(() => {
    if (!allowed || formData) return undefined;
    let cancelled = false;
    loadSetupForm(tenant)
      .then((form) => { if (!cancelled) setFormData(form); })
      .catch((error) => {
        if (cancelled) return;
        showError(error, t('Couldn’t finish setting up your business'), { t });
        navigate(createPageUrl('Dashboard'), { replace: true });
      });
    return () => { cancelled = true; };
  }, [allowed, tenantId]); // eslint-disable-line react-hooks/exhaustive-deps

  // The steps of a new business's setup (Onboarding.jsx); those the shop has done already are
  // ticked and passed over.
  const food = isFnBIndustry(formData?.businessType);
  const steps = useMemo(() => (formData ? [
    { key: 'business', component: Step1Combined, title: t('Business Theme') },
    { key: 'branch', component: Step2Business, title: t('Branch Setup') },
    ...(formData.existingItems > 0 ? [{ key: 'menu', component: null, title: t('Menu Setup'), done: true }] : []),
    ...(food ? [{ key: 'tables', component: Step4TablesQR, title: t('Tables & QR'), done: formData.existingTables > 0 }] : []),
    { key: 'review', component: Step5Confirmation, title: t('Review & Launch') },
  ] : []), [formData?.existingItems, formData?.existingTables, food, textKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const step = (from, by) => {
    let n = from + by;
    while (n > 1 && n < steps.length && steps[n - 1]?.done) n += by;
    return Math.min(Math.max(n, 1), Math.max(steps.length, 1));
  };
  const nextStep = () => {
    setVisited((v) => (v.includes(current) ? v : [...v, current]));
    setCurrent((c) => step(c, 1));
  };
  const prevStep = () => setCurrent((c) => step(c, -1));
  // Phone / browser Back goes to the previous step, like the step's own Back button.
  useBackToClose(current > 1, () => {
    const back = step(current, -1);
    setCurrent(back);
    if (back > 1) return false; // still steps to go back through
  });

  const updateFormData = (data) => setFormData((prev) => ({ ...prev, ...data }));

  const launch = async (answers) => {
    if (answers.singleQrLabel && !singleQrId.current) singleQrId.current = crypto.randomUUID();
    // (where the pin goes, if it moved: looked up while the rest is saved, and never in its way)
    const spot = placesOpen && !answers.noPlace ? placeToSave(answers).catch(() => null) : null;
    await finishBusinessSetup({
      tenant,
      formData: { ...answers, ...(singleQrId.current ? { singleQrId: singleQrId.current } : {}) },
      tier: subscription?.tier ?? null,
      maxRoles: subscription?.max_roles ?? null,
    });
    const place = await Promise.race([spot, new Promise((go) => setTimeout(go, 3000))]);
    if (place) await savePlaceOf(tenant.id, place);
  };
  // As a new business's setup ends: a fresh Dashboard, with the shop's new details and colours,
  // that Back doesn't leave for the finished setup.
  const complete = async () => {
    try { await removeBackStep(); } catch { /* the Dashboard still opens */ }
    window.location.replace('/Dashboard');
  };

  if (!allowed || !formData || steps.length === 0) return <AppLoader visible={true} />;

  const shown = steps[Math.min(current, steps.length) - 1];
  const doneSteps = steps.map((s, i) => (s.done ? i + 1 : null)).filter(Boolean);
  const CurrentStep = shown.component;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 flex flex-col overflow-x-hidden" data-testid="business-setup">
      <div className="bg-white border-b border-slate-100 px-4 py-4" style={{ paddingTop: 'calc(1rem + env(safe-area-inset-top, 0px))' }}>
        <div style={{ maxWidth: 680, margin: '0 auto', padding: '0 1rem' }}>
          <OnboardingProgress currentStep={current} completedSteps={[...new Set([...visited, ...doneSteps])]} steps={steps} />
        </div>
      </div>

      <div className="flex-1 py-4 sm:py-6 overflow-x-hidden">
        <div style={{ maxWidth: 680, margin: '0 auto', padding: '0 1rem' }} className="w-full min-w-0">
          {/* (each step opens at its top, wherever the last one was scrolled to) */}
          <AnimatePresence mode="wait" onExitComplete={() => window.scrollTo(0, 0)}>
            <motion.div
              key={shown.key}
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              transition={{ duration: 0.3 }}
              className="w-full min-w-0 overflow-x-hidden"
            >
              <CurrentStep
                formData={formData}
                updateFormData={updateFormData}
                nextStep={nextStep}
                prevStep={prevStep}
                currentStep={current}
                existingShop={{ tenantId: tenant.id }}
                onLaunch={launch}
                onComplete={complete}
              />
            </motion.div>
          </AnimatePresence>

          <div className="text-center pt-4">
            <button
              type="button"
              onClick={() => navigate(createPageUrl('Dashboard'), { replace: handOverBackStep() })}
              className="text-sm text-slate-500 underline underline-offset-2"
              data-testid="business-setup-later"
            >
              {t('I\'ll finish this later')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
