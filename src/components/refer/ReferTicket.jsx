import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, Gift, Info, Loader2, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { BRAND_GRADIENT } from '@/components/explore/shared';
import TornTicket from '@/components/refer/TornTicket';
import { isNativeApp, openOutside, outsideLinkProps } from '@/lib/nativeApp';
import { getSupabase } from '@/lib/supabaseClient';
import { whatsAppLink } from '@/lib/referral';

// Refer & earn's top (Alvin, 3 Dec 2026): the stub torn off Me's pass, the size of "A" in the
// mockups with the QR in the middle as in "B" and the code under it. Tearing the stub on Me opens
// this page (it used to open a share sheet), and the stub lands here (landing). The row is the
// stub's own: the gift, Refer & earn, Invite another seller; then the code's QR to show owners in
// person, the code and its link, and WhatsApp, Copy (the link) and Save QR.
// While the code can't be shared (a home shop's used, or paused by Sellio) the code is dimmed,
// with no QR and no buttons, as before.
// Save QR: a browser saves the picture from the page. Sellio's app puts it online first (it only
// holds the public invite link) and opens it in the phone's browser, which downloads it; only when
// asked (a tap), not on every visit.

export const referralQrName = (code) => `sellio-invite-${code || 'code'}.png`;

// The QR of the invite link, as a picture (a data: address): '' until it's ready.
export function useReferralQr(link) {
  const [qr, setQr] = useState({ link: null, url: '' });
  useEffect(() => {
    if (!link) return undefined;
    let cancelled = false;
    QRCode.toDataURL(link, { width: 480, margin: 2, color: { dark: '#0f172a', light: '#ffffff' } })
      .then((url) => { if (!cancelled) setQr({ link, url }); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [link]);
  return qr.link === link ? qr.url : '';
}

async function qrOnline(qr, tenantId, fileName) {
  const blob = await (await fetch(qr)).blob();
  const supabase = await getSupabase();
  const path = `${tenantId}/share/${fileName}`;
  const { error } = await supabase.storage.from('product-images')
    .upload(path, blob, { upsert: true, contentType: 'image/png', cacheControl: '300' });
  if (error) throw error;
  return supabase.storage.from('product-images').getPublicUrl(path, { download: fileName }).data.publicUrl;
}

// overview: referral_overview's answer; message: the invite for WhatsApp; onInfo: the "i" (a
// business's); landing: torn off on Me just now.
export default function ReferTicket({ t, overview, message, tenantId, canShare, usedUp, onInfo = null, landing = false }) {
  const link = overview.link;
  const short = String(link || '').replace(/^https?:\/\//, '');
  const qr = useReferralQr(canShare ? link : null);
  const fileName = referralQrName(overview.code);
  const inApp = isNativeApp();
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const copyTimer = useRef(0);
  useEffect(() => () => clearTimeout(copyTimer.current), []);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t('Could not copy. Press and hold the link to copy it.'));
    }
  };
  const saveInApp = async () => {
    if (!qr || saving) return;
    setSaving(true);
    try {
      openOutside(await qrOnline(qr, tenantId, fileName));
    } catch {
      toast.error(t('Couldn’t get the QR code ready to save. Take a screenshot of it instead.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <TornTicket className={landing ? 'sellio-ticket-land' : ''} aria-label={t('Your referral code')} data-testid="refer-code-card" data-landing={landing ? '' : undefined}>
      <div className="flex items-center gap-3">
        <span className="sellio-pass-gift"><Gift className="w-5 h-5" aria-hidden="true" /></span>
        <span className="flex-1 min-w-0">
          <span className="sellio-pass-stub-title">{t('Refer & earn')}</span>
          <span className="sellio-pass-stub-line">{t('Invite another seller')}</span>
        </span>
        {onInfo && (
          <button type="button" onClick={onInfo} aria-label={t('How Refer & earn works')} className="w-11 h-11 -my-1 -mr-1.5 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center flex-shrink-0" data-testid="refer-info">
            <Info className="w-5 h-5" />
          </button>
        )}
      </div>
      <div className="sellio-ticket-perf" aria-hidden="true" />
      {canShare && (
        <span className="sellio-ticket-qr">
          {qr
            ? <img src={qr} alt={t('QR code for {link}', { link: short })} data-testid="refer-qr" />
            : <span className="sellio-ticket-qr-wait" aria-hidden="true" />}
        </span>
      )}
      <p className="sellio-ticket-code" data-paused={canShare ? undefined : ''} data-testid="refer-code">{overview.code}</p>
      <p className="sellio-ticket-link">{short}</p>
      {overview.uses && (
        <p className="sellio-ticket-note" data-testid={usedUp ? 'refer-code-used' : 'refer-code-once'}>
          {usedUp
            ? t('Your code has earned its coins. Thank you for bringing someone to Sellio!')
            : t('A home shop’s code earns once: for the first shop that joins with it.')}
        </p>
      )}
      {canShare && (
        <div className="sellio-ticket-actions">
          <a {...outsideLinkProps(whatsAppLink(message))} className="sellio-ticket-button sellio-ticket-main" style={{ background: BRAND_GRADIENT }} data-testid="refer-card-whatsapp">
            <MessageCircle aria-hidden="true" />WhatsApp
          </a>
          <button type="button" onClick={copyLink} className="sellio-ticket-button sellio-ticket-tint" data-testid="refer-copy">
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied ? t('Copied') : t('Copy')}
          </button>
          {inApp ? (
            <button type="button" onClick={saveInApp} disabled={!qr || saving} aria-busy={saving || undefined} className="sellio-ticket-button sellio-ticket-tint" data-testid="refer-save-qr">
              {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}{t('Save QR')}
            </button>
          ) : (
            <a href={qr || undefined} download={fileName} aria-disabled={qr ? undefined : 'true'} className="sellio-ticket-button sellio-ticket-tint" data-testid="refer-save-qr">
              <Download aria-hidden="true" />{t('Save QR')}
            </a>
          )}
        </div>
      )}
      {/* What Copy did, for screen readers (the button's words change too) */}
      <span role="status" className="sr-only">{copied ? t('Copied') : ''}</span>
    </TornTicket>
  );
}
