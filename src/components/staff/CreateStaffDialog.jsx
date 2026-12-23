import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getSupabase } from '@/lib/supabaseClient';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { useTenant } from '../tenant/TenantContext';
import db from '@/lib/db';
import { shopCountry } from '@/lib/countries';
import { useAppText } from '@/lib/appText';
import { roleWords } from '@/lib/staffWords';

const SUPABASE_URL = 'https://gzktuteedbtnaxfdylyu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd6a3R1dGVlZGJ0bmF4ZmR5bHl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ5NzY2NzIsImV4cCI6MjA5MDU1MjY3Mn0.zZL0Tyizzj3U8JTggYYKZ8BFrhDOKAzwISGNPJDAFzg';

const COUNTRY_CODES = [
  { code: '+65', label: '🇸🇬 +65', placeholder: '91234567' },
  { code: '+60', label: '🇲🇾 +60', placeholder: '112345678' },
  { code: '+62', label: '🇮🇩 +62', placeholder: '81234567890' },
];

export default function CreateStaffDialog({ open, onClose, onSuccess }) {
  const { t } = useAppText();
  const { tenantId, tenant } = useTenant();
  // The shop's own country's code first (lib/countries.js).
  const homeCode = `+${shopCountry(tenant).dial}`;
  const [form, setForm] = useState({
    fullName: '',
    countryCode: homeCode,
    phone: '',
    password: '',
    confirmPassword: '',
    roleId: '',
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const { data: roles = [] } = useQuery({
    queryKey: ['roles', tenantId],
    queryFn: () => db.entities.Role.filter({ tenant_id: tenantId }),
    enabled: !!tenantId,
  });

  const set = (field) => (e) => {
    setError('');
    setForm((prev) => ({ ...prev, [field]: typeof e === 'string' ? e : e.target.value }));
  };

  const validate = () => {
    if (!form.fullName.trim()) return t('Full name is required');
    if (!form.phone.trim()) return t('Mobile number is required');
    if (!/^\d{7,12}$/.test(form.phone.trim())) return t('Enter a valid mobile number');
    if (!form.password) return t('Password is required');
    if (form.password.length < 6) return t('Password must be at least 6 characters');
    if (form.password !== form.confirmPassword) return t('Passwords do not match');
    if (!form.roleId) return t('Please select a role');
    return null;
  };

  const handleSubmit = async () => {
    const validationError = validate();
    if (validationError) { setError(validationError); return; }

    setLoading(true);
    setError('');
    try {
      // A number typed with its leading 0 (0812…) is the same number without it.
      const fullPhone = `${form.countryCode}${form.phone.trim().replace(/^0+/, '')}`;
      const supabase = await getSupabase();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        throw new Error(t('Your session has expired. Please sign in again.'));
      }

      const response = await fetch(
        `${SUPABASE_URL}/functions/v1/createStaffUser`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`,
            'apikey': SUPABASE_ANON_KEY,
          },
          body: JSON.stringify({
            tenantId,
            fullName: form.fullName.trim(),
            phone: fullPhone,
            userPhone: form.phone.trim(),
            password: form.password,
            roleId: form.roleId,
          }),
        }
      );

      const data = await response.json();
      console.log('→ createStaffUser response:', response.status, data);
      // The server answers in English: its known answers have a translation (lib/staffWords.js).
      if (!response.ok) throw new Error(data.error ? t(data.error) : t('Failed to create staff'));

      // The privileged function creates Auth, app_users and tenant_users together.
      // The caller's own session remains untouched.
      toast.success(t('Staff account created successfully'));
      setForm({ fullName: '', countryCode: homeCode, phone: '', password: '', confirmPassword: '', roleId: '' });
      onSuccess?.();
    } catch (err) {
      setError(err?.response?.data?.error || err.message || t('Something went wrong'));
    } finally {
      setLoading(false);
    }
  };

  const handleOpenChange = (open) => {
    if (!open) {
      setError('');
      setForm({ fullName: '', countryCode: homeCode, phone: '', password: '', confirmPassword: '', roleId: '' });
      onClose?.();
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('Add Staff Member')}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Full Name */}
          <div className="space-y-1.5">
            <Label>{t('Full Name')} <span className="text-red-500">*</span></Label>
            <Input
              placeholder={t('Sarah')}
              value={form.fullName}
              onChange={set('fullName')}
            />
          </div>

          {/* Mobile Number */}
          <div className="space-y-1.5">
            <Label>{t('Mobile Number')} <span className="text-red-500">*</span></Label>
            <div className="flex gap-2">
              <Select value={form.countryCode} onValueChange={set('countryCode')}>
                <SelectTrigger className="w-28 shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {COUNTRY_CODES.map((c) => (
                    <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                placeholder={COUNTRY_CODES.find((c) => c.code === form.countryCode)?.placeholder || ''}
                value={form.phone}
                onChange={set('phone')}
                inputMode="numeric"
                className="flex-1"
              />
            </div>
          </div>

          {/* Role */}
          <div className="space-y-1.5">
            <Label>{t('Role')} <span className="text-red-500">*</span></Label>
            <Select value={form.roleId} onValueChange={set('roleId')}>
              <SelectTrigger>
                <SelectValue placeholder={t('Select a role')} />
              </SelectTrigger>
              <SelectContent>
                {roles
                  .filter((role) => String(role.slug || role.name).toLowerCase() !== 'owner')
                  .map((role) => (
                    <SelectItem key={role.id} value={role.id}>{roleWords(role.name, t)}</SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          {/* Password */}
          <div className="space-y-1.5">
            <Label>{t('Password')} <span className="text-red-500">*</span></Label>
            <Input
              type="password"
              placeholder={t('Min. 6 characters')}
              value={form.password}
              onChange={set('password')}
            />
          </div>

          {/* Confirm Password */}
          <div className="space-y-1.5">
            <Label>{t('Confirm Password')} <span className="text-red-500">*</span></Label>
            <Input
              type="password"
              placeholder={t('Re-enter password')}
              value={form.confirmPassword}
              onChange={set('confirmPassword')}
            />
          </div>

          {/* Inline Error */}
          {error && (
            <p className="text-sm text-red-500 bg-red-50 border border-red-100 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </div>

        <div className="flex gap-2 pt-2">
          <Button
            onClick={handleSubmit}
            disabled={loading}
            className="flex-[2] text-white"
            style={{ background: 'var(--color-primary-gradient)' }}
          >
            {loading ? t('Creating...') : t('Create Account')}
          </Button>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={loading} className="flex-1">
            {t('Cancel')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}