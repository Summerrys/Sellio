import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, X } from 'lucide-react';
import QrScanner from '@/components/handover/QrScanner';
import { handOverBackStep, useBackToClose } from '@/lib/useBackToClose';
import { sellioPath } from '@/lib/sellioLinks';
import { referralCode } from '@/lib/referral';
import { useAppText } from '@/lib/appText';

// Sellio's own QR scanner (Alvin, 3 Dec 2026: an icon inside Explore's search bar, choice 1 of
// the mockups). It reads any of Sellio's QRs (an invite from Refer & earn, a shop's, a table's,
// an item's) and opens it here in Sellio (lib/sellioLinks.js). A QR that isn't Sellio's is shown,
// never opened. The box under the camera opens a referral code someone sent by message. The same
// sheet and camera as Hand over (components/handover); mounted only while open, so the camera is
// on only then. Back (the phone's) closes it.
export default function ScanSheet({ onClose }) {
  const { t } = useAppText('explore');
  const navigate = useNavigate();
  const [other, setOther] = useState('');
  const [code, setCode] = useState('');
  const [codeWrong, setCodeWrong] = useState(false);
  useBackToClose(true, onClose);

  // The sheet's Back step becomes the page's, so Back from it comes back here (to Explore).
  const open = (path) => {
    const replace = handOverBackStep();
    onClose();
    navigate(path, { replace });
  };
  const onScan = (text) => {
    const path = sellioPath(text);
    if (path) open(path);
    else setOther(String(text).slice(0, 200));
  };
  const openCode = (event) => {
    event.preventDefault();
    const found = referralCode(code);
    if (found) open(`/r/${found}`);
    else setCodeWrong(true);
  };

  // On the page itself, not inside the header that opened it (a sticky header can hold it in).
  return createPortal(
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 520, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', background: 'rgba(0,0,0,0.6)' }}
      onClick={onClose}
      data-pull-refresh-block
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Scan a QR code')}
        className="bg-white w-full max-w-lg mx-auto flex flex-col"
        style={{ borderRadius: '20px 20px 0 0', maxHeight: '94vh', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        onClick={(e) => e.stopPropagation()}
        data-testid="scan-sheet"
      >
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100 flex-shrink-0">
          <p className="text-[15px] font-bold text-slate-900">{t('Scan a QR code')}</p>
          <button type="button" onClick={onClose} aria-label={t('Close')} className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {other && (
            <div role="status" className="rounded-xl px-3 py-2.5 text-sm flex gap-2 bg-amber-50 text-amber-900" data-testid="scan-other">
              <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
              <span>{t('That QR isn’t one of Sellio’s, so it wasn’t opened. It says: {text}', { text: <b className="break-all">{other}</b> })}</span>
            </div>
          )}
          <QrScanner onResult={onScan} words="any" />
          <p className="text-xs text-slate-500 text-center">{t('Point the camera at a Sellio QR code: an invite, a shop or a table.')}</p>
          <form className="space-y-2" onSubmit={openCode} data-testid="scan-code-form">
            <label htmlFor="scan-referral-code" className="block text-xs font-semibold text-slate-600">{t('Or type a referral code')}</label>
            <div className="flex gap-2">
              <input
                id="scan-referral-code"
                value={code}
                onChange={(e) => { setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 9)); setCodeWrong(false); }}
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                placeholder="K7PWDZ"
                aria-invalid={codeWrong || undefined}
                aria-describedby={codeWrong ? 'scan-referral-code-wrong' : undefined}
                className={`flex-1 min-w-0 h-11 rounded-xl border px-3 text-lg tracking-[0.3em] font-semibold text-slate-900 placeholder:text-slate-300 ${codeWrong ? 'border-rose-400' : 'border-slate-200'}`}
                data-testid="scan-code"
              />
              <button type="submit" disabled={!code} className="h-11 px-4 flex-shrink-0 rounded-xl bg-slate-900 text-white text-sm font-semibold disabled:opacity-40">
                {t('Open')}
              </button>
            </div>
            {codeWrong && (
              <p id="scan-referral-code-wrong" role="alert" className="text-xs text-rose-700" data-testid="scan-code-wrong">
                {t('That isn’t a referral code. Check it and try again.')}
              </p>
            )}
          </form>
        </div>
      </div>
    </div>,
    document.body,
  );
}
