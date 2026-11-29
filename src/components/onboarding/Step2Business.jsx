import React, { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ArrowRight, ArrowLeft, MapPin, Clock, Percent } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { countryNamed } from '@/lib/countries';
import { generateThemeVariables } from '../theme/themeUtils';
import { DEFAULT_COLORS, getThemeCSSColors } from '@/lib/themeConstants';
import TimePicker from './TimePicker';
import AddressMap from '@/components/ui-custom/AddressMap';
import { useAppText, N_ } from '@/lib/appText';



const schema = z.object({
  branchName: z.string().min(1, N_('Branch name is required')).max(100),
  address: z.string().min(1, N_('Address is required')).max(500),
});
// A home shop that moved to a business plan (pages/BusinessSetup.jsx): its address is up to it,
// as one run from home may not want it on the store page.
const existingShopSchema = schema.extend({ address: z.string().max(500) });

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];



// existingShop: a home shop that moved to a business plan finishing its setup. The step opens
// with its branch, address and opening hours, the address can stay empty, and the shop's tax
// (as Settings › Tax Settings has it) is here too: what it has now, never a rate it didn't choose.
export default function Step2Business({ formData, updateFormData, nextStep, prevStep, existingShop = null }) {
  const { t } = useAppText();
  const [taxRate, setTaxRate] = React.useState(String(formData.taxRate ?? 0));
  const [taxInclusive, setTaxInclusive] = React.useState(!!formData.taxInclusive);
  const taxCountry = countryNamed(formData.country);
  // Apply theme from Step 1
  useEffect(() => {
    if (formData.customPrimary && formData.customSecondary) {
      const variables = generateThemeVariables(formData.customPrimary, formData.customSecondary);
      const root = document.documentElement;
      Object.entries(variables).forEach(([key, value]) => {
        root.style.setProperty(key, value);
      });
    } else {
      // Apply default theme
      const variables = generateThemeVariables(DEFAULT_COLORS.primary, DEFAULT_COLORS.secondary);
      const root = document.documentElement;
      Object.entries(variables).forEach(([key, value]) => {
        root.style.setProperty(key, value);
      });
    }
  }, [formData.customPrimary, formData.customSecondary]);

  const { primary: primaryColor, secondary: secondaryColor } = getThemeCSSColors(formData);
  const chosenColor = formData?.theme ? (formData?.themeColors?.dark || formData?.customPrimary) : null;
  const themeColor = chosenColor || 'linear-gradient(to right, #3b82f6, #9333ea)';

  const { register, handleSubmit, formState: { errors }, setValue, watch } = useForm({
    resolver: zodResolver(existingShop ? existingShopSchema : schema),
    defaultValues: {
      branchName: formData.branchName || '',
      address: formData.address || '',
    },
  });

  const [operatingHours, setOperatingHours] = React.useState(formData.operatingHours || {
    Monday: { start: '09:00', end: '22:00', enabled: true },
    Tuesday: { start: '09:00', end: '22:00', enabled: true },
    Wednesday: { start: '09:00', end: '22:00', enabled: true },
    Thursday: { start: '09:00', end: '22:00', enabled: true },
    Friday: { start: '09:00', end: '22:00', enabled: true },
    Saturday: { start: '09:00', end: '22:00', enabled: false },
    Sunday: { start: '09:00', end: '22:00', enabled: false },
  });

  const [quickApplyStart, setQuickApplyStart] = React.useState('09:00');
  const [quickApplyEnd, setQuickApplyEnd] = React.useState('22:00');

  const applyToAllDays = (start, end) => {
    const updated = {};
    days.forEach(day => {
      updated[day] = { ...operatingHours[day], start, end };
    });
    setOperatingHours(updated);
  };

  const onSubmit = (data) => {
    updateFormData({
      ...data,
      operatingHours,
      ...(existingShop ? { taxRate: Math.min(Math.max(Number(taxRate) || 0, 0), 100), taxInclusive } : {}),
    });
    nextStep();
  };

  return (
    <Card className="p-3 sm:p-5 bg-white border-0 shadow-lg max-h-screen overflow-y-auto">
      {/* Header */}
      <div className="text-center mb-6 sm:mb-8">
        <div className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4" style={{ background: themeColor }}>
          <MapPin className="w-8 h-8 text-white" />
        </div>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900 mb-1 sm:mb-2">{t('Set up your first branch')}</h2>
        <p className="text-sm sm:text-base text-slate-600">{t('Configure your main location and operating hours')}</p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 sm:space-y-6">
        {/* Branch Name */}
        <div>
          <Label className="text-xs sm:text-sm font-medium text-slate-700 flex items-center gap-2 mb-2">
            <MapPin className="w-4 h-4 text-green-500" />
            {t('Branch Name')}{' '}<span className="text-red-500">*</span>
          </Label>
          <Input
            {...register('branchName')}
            placeholder={t('eg. City Centre Outlet')}
            className="h-10 sm:h-11 text-sm"
          />
          {errors.branchName && (
            <p className="text-xs text-red-500 mt-1">{t(errors.branchName.message)}</p>
          )}
        </div>

        {/* Address */}
        <div>
          <Label className="text-xs sm:text-sm font-medium text-slate-700 flex items-center gap-2 mb-2">
            <MapPin className="w-4 h-4 text-blue-500" />
            {existingShop ? t('Address (optional)') : t('Address')}
          </Label>
          <Textarea
            {...register('address')}
            placeholder={t('Street, building, unit, postcode')}
            rows={2}
            className="resize-none text-sm"
          />
          {existingShop && <p className="text-xs text-slate-400 mt-1">{t('Leave it empty if you sell from home.')}</p>}
          {errors.address && (
            <p className="text-xs text-red-500 mt-1">{t(errors.address.message)}</p>
          )}
        </div>
        {/* The address on Google's map as it's typed, as in Settings and a home seller's collection
            address (Alvin, 20 Nov 2026). It becomes the store page's address (complete-onboarding
            saves it as the shop's address); the country picked in step 1 is added when the
            address doesn't say it. */}
        <AddressMap
          address={watch('address')}
          country={formData.country}
          title={t('Map of your store address')}
          hint={t('Shown on your store page. Check the pin; wrong spot? Add the postal code.')}
          testId="branch-address-map"
        />

        {/* Operating Hours */}
        <div className="rounded-lg sm:rounded-xl p-3 sm:p-5" style={{ background: `linear-gradient(white, white) padding-box, ${themeColor} border-box`, border: '1px solid transparent' }}>
          <h3 className="text-xs sm:text-sm font-semibold text-slate-900 flex items-center gap-2 mb-4">
            <Clock className="w-4 h-4 text-slate-700" />
            {t('Operating Hours')}
          </h3>

          {/* Quick Apply */}
          <div className="mb-4 p-3 bg-white border border-slate-200 rounded-lg">
            <p className="text-xs font-medium text-slate-700 mb-2">{t('Apply to all days')}</p>
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1 w-full">
                <TimePicker
                  value={quickApplyStart}
                  onChange={setQuickApplyStart}
                  formData={formData}
                />
                <span className="text-slate-400 text-xs flex-shrink-0">-</span>
                <TimePicker
                  value={quickApplyEnd}
                  onChange={setQuickApplyEnd}
                  formData={formData}
                />
              </div>
              <button
                type="button"
                onClick={() => applyToAllDays(quickApplyStart, quickApplyEnd)}
                className="w-full px-3 py-1.5 text-white rounded-lg text-xs font-medium"
                style={{ background: themeColor, cursor: 'pointer' }}
              >
                {t('Apply to All')}
              </button>
            </div>
          </div>

          {/* Days List */}
          <div className="space-y-2.5 overflow-y-auto max-h-56 sm:max-h-none pointer-events-auto">
            {days.map((day) => (
              <div key={day} className="flex flex-col sm:flex-row sm:items-center gap-2 p-2 bg-white rounded-lg border border-slate-200">
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={operatingHours[day].enabled}
                    onChange={(e) => setOperatingHours({
                      ...operatingHours,
                      [day]: { ...operatingHours[day], enabled: e.target.checked }
                    })}
                    className="w-4 h-4 rounded cursor-pointer flex-shrink-0"
                    style={{ accentColor: primaryColor }}
                  />
                  <span className="text-xs sm:text-sm font-medium text-slate-700 flex-shrink-0 w-24">{day}</span>
                </div>
                {operatingHours[day].enabled && (
                  <div className="flex items-center gap-1 w-full sm:w-auto sm:flex-1">
                    <TimePicker
                      value={operatingHours[day].start}
                      onChange={(value) => setOperatingHours({
                        ...operatingHours,
                        [day]: { ...operatingHours[day], start: value }
                      })}
                      formData={formData}
                    />
                    <span className="text-slate-400 text-xs flex-shrink-0">-</span>
                    <TimePicker
                      value={operatingHours[day].end}
                      onChange={(value) => setOperatingHours({
                        ...operatingHours,
                        [day]: { ...operatingHours[day], end: value }
                      })}
                      formData={formData}
                    />
                  </div>
                )}
                {!operatingHours[day].enabled && (
                  <span className="text-xs text-slate-400 italic sm:flex-1">{t('Closed')}</span>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Tax, for a shop finishing its business setup: what it has now (Settings › Tax Settings) */}
        {existingShop && (
          <div className="rounded-lg sm:rounded-xl border border-slate-200 p-3 sm:p-5 space-y-4" data-testid="setup-tax">
            <h3 className="text-xs sm:text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Percent className="w-4 h-4 text-slate-700" />
              {t('Tax Settings')}
            </h3>
            <div>
              <Label className="text-xs text-slate-600 mb-1 block">{t('Tax Rate (%)')}</Label>
              <Input className="h-10" type="number" min="0" max="100" step="0.1" value={taxRate} onChange={(e) => setTaxRate(e.target.value)}
                placeholder={t('e.g. {rate}', { rate: taxCountry?.tax.rate || 0 })} data-testid="setup-tax-rate" />
              {(taxCountry?.taxPresets.length || 0) > 0 && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {taxCountry.taxPresets.map((p) => (
                    <button key={p.label} type="button" onClick={() => setTaxRate(String(p.rate))}
                      className={`h-8 px-3 rounded-full border text-xs font-semibold ${String(p.rate) === String(taxRate) ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700'}`}>
                      {p.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1">
                <p className="text-sm font-medium text-slate-700">{t('Prices include tax')}</p>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">{t('When enabled, product prices shown to customers already include tax. When disabled, tax will be added on top at checkout.')}</p>
              </div>
              <Switch checked={taxInclusive} onCheckedChange={setTaxInclusive} />
            </div>
          </div>
        )}

        {/* Navigation */}
        <div className="flex justify-between gap-2 sm:gap-3 pt-3 sm:pt-4">
          <Button
            type="button"
            onClick={prevStep}
            variant="outline"
            className="h-10 sm:h-11 px-4 sm:px-6 gap-1 sm:gap-2 text-sm"
          >
            <ArrowLeft className="w-3 h-3 sm:w-4 sm:h-4" /> <span className="hidden sm:inline">{t('Back')}</span>
          </Button>
          <Button
            type="submit"
            className="h-10 sm:h-11 px-4 sm:px-6 text-white gap-1 sm:gap-2 text-sm"
            style={{ background: themeColor }}
          >
            {t('Next')}{' '}<ArrowRight className="w-3 h-3 sm:w-4 sm:h-4" />
          </Button>
        </div>
      </form>
    </Card>
  );
}