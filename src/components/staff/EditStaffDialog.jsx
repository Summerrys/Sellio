import React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import db from '@/lib/db';
import { getSupabase } from '@/lib/supabaseClient';
import { useTenant } from '../tenant/TenantContext';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { KeyRound, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { explainError } from '@/lib/plainError';
import ErrorNote from '@/components/ui-custom/ErrorNote';
import { useAppText, N_ } from '@/lib/appText';
import { roleWords } from '@/lib/staffWords';

const schema = z.object({
  role_id: z.string().min(1, N_('Please select a role')),
  status: z.enum(['active', 'invited', 'suspended']),
});

export default function EditStaffDialog({ open, onOpenChange, staff, tenantId }) {
  const { t } = useAppText();
  const queryClient = useQueryClient();
  const { user: currentUser, hasPermission } = useTenant();
  const hasEditPerm = hasPermission('staff.edit');
  const hasDeletePerm = hasPermission('staff.delete');
  const [showDeleteDialog, setShowDeleteDialog] = React.useState(false);
  const [showResetDialog, setShowResetDialog] = React.useState(false);
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [resetError, setResetError] = React.useState('');
  const [resettingPassword, setResettingPassword] = React.useState(false);

  const { handleSubmit, formState: { errors }, setValue, watch, reset } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      role_id: staff?.role_id || '',
      status: staff?.status || 'active',
    },
  });

  const { data: roles = [] } = useQuery({
    queryKey: ['roles', tenantId],
    queryFn: () => db.entities.Role.filter({ tenant_id: tenantId }),
    enabled: !!tenantId && open,
  });

  // defaultValues are read only once, when the page first loads and nobody is
  // selected yet, so load the chosen staff member's saved role and status each
  // time the dialog opens.
  React.useEffect(() => {
    if (open && staff) reset({ role_id: staff.role_id || '', status: staff.status || 'active' });
  }, [open, staff?.id, staff?.role_id, staff?.status, reset]);

  // Older records may carry only a role name; match it to the role once roles load.
  React.useEffect(() => {
    if (!open || !staff || staff.role_id || !roles.length || !staff.role_name) return;
    const match = roles.find(r => r.name?.toLowerCase() === staff.role_name.toLowerCase());
    if (match) setValue('role_id', match.id);
  }, [open, staff, roles, setValue]);

  // Why the last save or removal didn't go through; stays above the buttons until the next try.
  const [staffNote, setStaffNote] = React.useState(null);
  React.useEffect(() => { if (open) setStaffNote(null); }, [open, staff?.id]);

  const updateMutation = useMutation({
    mutationFn: async (data) => {
      const role = roles.find(r => r.id === data.role_id);
      const supabase = await getSupabase();
      const { error } = await supabase.from('tenant_users').update({
        role_id: data.role_id,
        role_name: role?.name || staff.role_name,
        status: data.status,
      }).eq('id', staff.id).eq('tenant_id', tenantId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff', tenantId] });
      queryClient.invalidateQueries({ queryKey: ['roleUsers', tenantId] });
      toast.success(t('Staff updated successfully'));
      onOpenChange(false);
    },
    onError: (error) => {
      setStaffNote(explainError(error, { title: t('Couldn’t save the changes'), t }));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => db.entities.TenantUser.delete(staff.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['staff', tenantId] });
      toast.success(t('Staff removed from team'));
      setShowDeleteDialog(false);
      onOpenChange(false);
    },
    onError: (error) => {
      setShowDeleteDialog(false);
      setStaffNote(explainError(error, { title: t('Couldn’t remove this person'), t }));
    },
  });

  const onSubmit = (data) => {
    setStaffNote(null);
    updateMutation.mutate(data);
  };

  const closeResetDialog = () => {
    setShowResetDialog(false);
    setNewPassword('');
    setConfirmPassword('');
    setResetError('');
  };

  const handleResetPassword = async () => {
    setResetError('');
    if (newPassword.length < 8) {
      setResetError(t('Password must be at least 8 characters.'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError(t('Passwords do not match.'));
      return;
    }

    setResettingPassword(true);
    try {
      const supabase = await getSupabase();
      const { data, error } = await supabase.functions.invoke('resetStaffPassword', {
        body: {
          tenantId,
          staffId: staff.id,
          newPassword,
        },
      });

      if (error) {
        let message = error.message || 'Failed to reset password';
        try {
          const responseBody = await error.context?.json?.();
          if (responseBody?.error) message = responseBody.error;
        } catch {
          // Keep the function client's error message.
        }
        throw new Error(message);
      }
      if (data?.error) throw new Error(data.error);

      toast.success(t('Staff password reset successfully'));
      closeResetDialog();
    } catch (error) {
      // The server's known answers have a translation (lib/staffWords.js).
      setResetError(explainError(error, { title: t('Couldn’t reset the password'), t }).description);
    } finally {
      setResettingPassword(false);
    }
  };

  if (!staff) return null;

  // Prevent editing yourself or owners (business rule) — combined with the
  // staff.edit/staff.delete permission checks below (defense-in-depth; the
  // dialog should only ever be opened from already-gated entry points, but
  // this makes it safe even if that changes later).
  const canEdit = !staff.is_owner && staff.user_email !== currentUser?.email;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>{t('Edit Staff Member')}</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div>
              <Label>{t('Mobile Number')}</Label>
              <Input
                value={(() => {
                  if (staff.user_phone) return staff.user_phone;
                  // Derive from email: strip @sellio.app, then strip leading country code
                  const digits = staff.user_email?.replace(/@sellio\.app$/, '') || '';
                  // Check longest match first to avoid partial matches (e.g. 60 vs 6)
                  const countryCodes = ['63', '66', '62', '65', '60'];
                  for (const cc of countryCodes) {
                    if (digits.startsWith(cc)) return digits.slice(cc.length);
                  }
                  return digits;
                })()}
                disabled
                className="mt-1.5 bg-slate-50"
              />
            </div>

            <div>
              <Label>{t('Role')} *</Label>
              <Select
                value={watch('role_id')}
                onValueChange={(v) => setValue('role_id', v)}
                disabled={!canEdit || !hasEditPerm}
              >
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((role) => (
                    <SelectItem key={role.id} value={role.id}>
                      {roleWords(role.name, t)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.role_id && (
                <p className="text-xs text-red-500 mt-1">{t(errors.role_id.message)}</p>
              )}
            </div>

            <div>
              <Label>{t('Status')}</Label>
              <Select
                value={watch('status')}
                onValueChange={(v) => setValue('status', v)}
                disabled={!canEdit || !hasEditPerm}
              >
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">{t('Active')}</SelectItem>
                  <SelectItem value="invited">{t('Invited')}</SelectItem>
                  <SelectItem value="suspended">{t('Suspended')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {staff.is_owner && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3">
                <p className="text-xs text-amber-700">
                  {t('This user is an owner and cannot be edited or removed.')}
                </p>
              </div>
            )}

            {staff.user_email === currentUser?.email && (
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                <p className="text-xs text-blue-700">
                  {t('You cannot edit your own account.')}
                </p>
              </div>
            )}

            <ErrorNote note={staffNote} onDismiss={() => setStaffNote(null)} />

            <div className="flex flex-col gap-2 pt-2">
              <div className="flex gap-2">
                <Button
                  type="submit"
                  disabled={updateMutation.isPending || !canEdit || !hasEditPerm}
                  className="flex-1 text-white"
                  style={{ background: 'var(--color-primary-gradient)' }}
                >
                  {updateMutation.isPending ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      {t('Saving...')}
                    </>
                  ) : (
                    t('Save Changes')
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                  className="flex-1"
                >
                  {t('Cancel')}
                </Button>
              </div>
              {canEdit && hasEditPerm && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowResetDialog(true)}
                  className="w-full"
                >
                  <KeyRound className="w-4 h-4 mr-2" />
                  {t('Reset Password')}
                </Button>
              )}
              {canEdit && hasDeletePerm && (
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => setShowDeleteDialog(true)}
                  className="w-full"
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  {t('Remove')}
                </Button>
              )}
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={showResetDialog} onOpenChange={(nextOpen) => {
        if (nextOpen) setShowResetDialog(true);
        else closeResetDialog();
      }}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>{t('Reset Staff Password')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-slate-500">
              {t('Set a new password for {name}. Share it with the staff member securely.', { name: staff.user_name || staff.user_email })}
            </p>
            <div className="space-y-1.5">
              <Label>{t('New Password')}</Label>
              <Input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => {
                  setNewPassword(event.target.value);
                  setResetError('');
                }}
                placeholder={t('Minimum 8 characters')}
              />
            </div>
            <div className="space-y-1.5">
              <Label>{t('Confirm New Password')}</Label>
              <Input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => {
                  setConfirmPassword(event.target.value);
                  setResetError('');
                }}
                placeholder={t('Re-enter the new password')}
              />
            </div>
            {resetError && (
              <p className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">
                {resetError}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeResetDialog} disabled={resettingPassword}>
              {t('Cancel')}
            </Button>
            <Button
              type="button"
              onClick={handleResetPassword}
              disabled={resettingPassword}
              className="text-white"
              style={{ background: 'var(--color-primary-gradient)' }}
            >
              {resettingPassword ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  {t('Resetting...')}
                </>
              ) : (
                t('Reset Password')
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Remove Staff Member?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('Are you sure you want to remove {person} from your team? They will lose access to this business immediately.', { person: <strong>{staff.user_email}</strong> })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteMutation.mutate()}
              className="bg-red-600 hover:bg-red-700"
            >
              {deleteMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  {t('Removing...')}
                </>
              ) : (
                t('Remove Staff')
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}