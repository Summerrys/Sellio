import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useTenant } from '@/components/tenant/TenantContext';
import { needsBusinessSetup } from '@/lib/businessSetup';
import { createPageUrl } from '@/utils';
import { useAppText } from '@/lib/appText';

// Dashboard card for a home shop that moved to a business plan and hasn't finished the rest of
// a business's setup (pages/BusinessSetup.jsx): its owner sees it until the setup is done.
export default function BusinessSetupCard() {
  const { t } = useAppText();
  const navigate = useNavigate();
  const { tenant, isOwner } = useTenant();
  if (!isOwner || !needsBusinessSetup(tenant)) return null;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="business-setup-card">
      <p className="text-sm font-semibold text-slate-900">{t('Finish setting up your business')}</p>
      <p className="text-xs text-slate-500 mt-0.5 mb-3">{t('Pick your industry type and add your branch, operating hours and tables.')}</p>
      <button
        type="button"
        onClick={() => navigate(createPageUrl('BusinessSetup'))}
        className="w-full h-10 rounded-lg text-sm font-semibold text-white flex items-center justify-center gap-1"
        style={{ background: 'var(--color-primary-gradient, rgb(var(--color-primary)))' }}
        data-testid="business-setup-continue"
      >
        {t('Continue setup')}{' '}<ChevronRight className="w-4 h-4" />
      </button>
    </div>
  );
}
