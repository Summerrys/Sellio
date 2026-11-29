import React, { useEffect, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArrowRight, ArrowLeft, QrCode, Table2, Download, Printer, Pencil, Trash2, Check, X } from 'lucide-react';

import { generateThemeVariables } from '../theme/themeUtils';
import { DEFAULT_COLORS, getThemeCSSColors } from '@/lib/themeConstants';
import QR from 'qrcode';
import { inAppFiles, saveFileInApp } from '@/lib/appFiles';
import { zipFiles } from '@/lib/xlsxWriter';
import { useBackToClose } from '@/lib/useBackToClose';
import { useAppText, appT } from '@/lib/appText';

// Inside Sellio's Android app the QR codes are saved through the phone's browser
// (lib/appFiles); all tables' codes go as one .zip there.
async function saveQrCodesInApp(codes) {
  if (codes.length === 1) return saveFileInApp(codes[0].url, codes[0].name, { publicQr: true, label: appT('QR code') });
  try {
    const files = await Promise.all(codes.map(async (c) => ({ name: c.name, data: new Uint8Array(await (await fetch(c.url)).arrayBuffer()) })));
    const zip = await zipFiles(files, new Date(), { compress: false });
    return saveFileInApp(new Blob([zip], { type: 'application/zip' }), 'table_QR_codes.zip', { publicQr: true, label: appT('QR codes') });
  } catch (e) {
    console.warn('Zipping the QR codes failed:', e);
    toast.error(appT('Couldn’t get the QR codes ready. Please try again.'));
    return false;
  }
}

export default function Step4TablesQR({ formData, updateFormData, nextStep, prevStep }) {
  useAppText();
  const [setupTables, setSetupTables] = useState(formData.tables && formData.tables.length > 0);
  const [setupQr, setSetupQr] = useState(!!formData.singleQrLabel || false);
  const [localTables, setLocalTables] = useState(formData.tables || []);
  const [generateForm, setGenerateForm] = useState({ zone: '', qty: '', pax: '' });
  const [editingId, setEditingId] = useState(null);
  const [editLabel, setEditLabel] = useState('');
  const [editPax, setEditPax] = useState('2');
  const [qrCodes, setQrCodes] = useState({});
  const [selectedQR, setSelectedQR] = useState(null);
  const [qrModalOpen, setQRModalOpen] = useState(false);
  // Phone / browser Back closes the QR code window, like its ✕.
  useBackToClose(!!selectedQR && qrModalOpen, () => { setQRModalOpen(false); setSelectedQR(null); });
  const [singleQrLabel, setSingleQrLabel] = useState(formData.singleQrLabel || appT('Online Menu'));
  const [singleQrGenerated, setSingleQrGenerated] = useState(!!formData.singleQrCode);

  useEffect(() => {
    if (formData.customPrimary && formData.customSecondary) {
      const variables = generateThemeVariables(formData.customPrimary, formData.customSecondary);
      const root = document.documentElement;
      Object.entries(variables).forEach(([key, value]) => root.style.setProperty(key, value));
    } else {
      const variables = generateThemeVariables(DEFAULT_COLORS.primary, DEFAULT_COLORS.secondary);
      const root = document.documentElement;
      Object.entries(variables).forEach(([key, value]) => root.style.setProperty(key, value));
    }
  }, [formData.customPrimary, formData.customSecondary]);

  useEffect(() => {
    const generateQRCodes = async () => {
      const newQRCodes = {};
      for (const table of localTables) {
        if (!qrCodes[table.id] && setupQr && table.qr_code_url) {
          try {
            const qrData = await QR.toDataURL(table.qr_code_url, {
              width: 300,
              margin: 2,
              color: { dark: '#000000', light: '#ffffff' },
            });
            newQRCodes[table.id] = qrData;
          } catch (err) {
            console.error('QR generation failed for', table.name, err);
          }
        }
      }
      if (Object.keys(newQRCodes).length > 0) {
        setQrCodes(prev => ({ ...prev, ...newQRCodes }));
      }
    };

    if (setupQr && localTables.length > 0) generateQRCodes();
  }, [localTables, setupQr]);

  // Generate single online menu QR
  useEffect(() => {
    const generateSingleQR = async () => {
      if (setupQr && !setupTables) {
        const businessName = formData.businessName || '';
        // A shop finishing its business setup has its own link already (shopSlug).
        const tenantSlug = formData.shopSlug || businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const storeUrl = `https://sellio.sg/store/${tenantSlug}`;
        try {
          const qrData = await QR.toDataURL(storeUrl, {
            width: 300,
            margin: 2,
            color: { dark: '#000000', light: '#ffffff' },
          });
          setQrCodes(prev => ({ ...prev, single: qrData }));
          setSingleQrGenerated(true);
        } catch (err) {
          console.error('Single QR generation failed:', err);
        }
      }
    };

    generateSingleQR();
  }, [setupQr, setupTables, formData.businessName]);

  const chosenColor = formData?.theme ? (formData?.themeColors?.dark || formData?.customPrimary) : null;
  const themeColor = chosenColor || 'linear-gradient(to right, #3b82f6, #9333ea)';
  const { primary: primaryColor } = getThemeCSSColors(formData);

  const handleGenerate = () => {
    if (!generateForm.zone?.trim() || !generateForm.qty) return;

    const businessName = formData.businessName || '';
    const tenantSlug = formData.shopSlug || businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

    const existingInZone = localTables.filter(
      t => (t.zone || '').toLowerCase() === generateForm.zone.trim().toLowerCase()
    ).length;

    const newTables = Array.from({ length: parseInt(generateForm.qty) }, (_, i) => {
      const tableId = crypto.randomUUID();
      const tableNumber = existingInZone + i + 1;
      return {
        id: tableId,
        name: appT('Table {number}', { number: tableNumber }),
        capacity: parseInt(generateForm.pax) || 2,
        zone: generateForm.zone.trim(),
        status: 'available',
        qr_code_url: `https://sellio.sg/order/${tenantSlug}/${tableId}`,
      };
    });
    setLocalTables(prev => [...prev, ...newTables]);
    setGenerateForm({ zone: '', qty: '', pax: '' });
  };

  const editLocalTable = (table) => {
    setEditingId(table.id);
    setEditLabel(table.name);
    setEditPax(String(table.capacity || 2));
  };

  const saveEdit = () => {
    if (!editLabel.trim()) return;
    setLocalTables(prev => prev.map(t => t.id === editingId ? { ...t, name: editLabel.trim(), capacity: parseInt(editPax) || 2 } : t));
    setEditingId(null);
  };

  const cancelEdit = () => setEditingId(null);

  const handleOpenQRModal = (table) => {
    setSelectedQR(table);
    setQRModalOpen(true);
  };

  const removeLocalTable = (id) => {
    setLocalTables(prev => prev.filter(t => t.id !== id));
  };

  const handleBulkDownload = async () => {
    if (inAppFiles()) {
      const codes = localTables
        .map((table, idx) => (qrCodes[table.id] ? { url: qrCodes[table.id], name: `${idx + 1}_${table.name.replace(/\s+/g, '_')}_QR.png` } : null))
        .filter(Boolean);
      if (codes.length) saveQrCodesInApp(codes);
      return;
    }
    if (typeof window !== 'undefined' && 'JSZip' in window === false) {
      const script = document.createElement('script');
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
      script.onload = () => performBulkDownload();
      document.head.appendChild(script);
    } else {
      performBulkDownload();
    }
  };

  const performBulkDownload = () => {
    localTables.forEach((table, idx) => {
      if (qrCodes[table.id]) {
        const link = document.createElement('a');
        link.href = qrCodes[table.id];
        link.download = `${idx + 1}_${table.name.replace(/\s+/g, '_')}_QR.png`;
        link.click();
      }
    });
  };

  const handleDownloadSingleQR = () => {
    const qrCode = qrCodes['single'];
    if (qrCode && inAppFiles()) {
      saveFileInApp(qrCode, `${singleQrLabel.replace(/\s+/g, '_')}_QR.png`, { publicQr: true, label: appT('QR code') });
      return;
    }
    if (qrCode) {
      const link = document.createElement('a');
      link.href = qrCode;
      link.download = `${singleQrLabel.replace(/\s+/g, '_')}_QR.png`;
      link.click();
    }
  };

  const handlePrintSingleQR = () => {
    const qrCode = qrCodes['single'];
    if (qrCode) {
      const printWindow = window.open();
      printWindow.document.write(`
        <html>
          <head><title>${singleQrLabel}</title></head>
          <body style="text-align:center;font-family:Arial">
            <h2>${singleQrLabel}</h2>
            <img src="${qrCode}" style="max-width:400px;margin:20px auto;" />
            <p>Scan to access menu</p>
          </body>
        </html>
      `);
      printWindow.document.close();
      setTimeout(() => printWindow.print(), 500);
    }
  };

  const handleSubmit = () => {
    const formUpdate = {
      ...formData,
      setupTables,
      setupQr,
      tables: setupTables ? localTables.map(t => ({
        id: t.id,
        name: t.name,
        capacity: t.capacity,
        zone: t.zone || null,
        status: 'available',
        qr_code_url: t.qr_code_url || null,
      })) : [],
      qrCodes: setupQr ? qrCodes : {},
    };
    if (setupQr && !setupTables) {
      formUpdate.singleQrLabel = singleQrLabel;
      formUpdate.singleQrCode = qrCodes['single'];
    }
    updateFormData(formUpdate);
    nextStep();
  };

  const canContinue = (setupTables && localTables.length > 0) || (setupQr && !setupTables);

  return (
    <Card className="p-3 sm:p-5 bg-white border-0 shadow-lg w-full" style={{ maxWidth: '100%', boxSizing: 'border-box' }}>
      <div className="text-center mb-4">
        <div className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4" style={{ background: themeColor }}>
          <QrCode className="w-8 h-8 text-white" />
        </div>
        <h2 className="text-lg font-bold text-slate-900 mb-0.5">{appT('Tables & QR Codes')}</h2>
        <p className="text-xs text-slate-500">{appT('Choose what you\'d like to set up.')}</p>
      </div>

      {/* Conversational branch — only shown before a choice has been made */}
      {!setupTables && !setupQr && (
        <div className="mb-4">
          <p className="text-sm font-semibold text-slate-800 text-center mb-3">{appT('Do you have physical tables where customers sit?')}</p>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => { setSetupTables(true); setSetupQr(true); }}
              className="w-full flex items-center gap-3 p-3.5 rounded-xl border-2 border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition-colors text-left"
            >
              <div className="w-10 h-10 rounded-xl bg-green-50 flex items-center justify-center flex-shrink-0">
                <Table2 className="w-5 h-5 text-green-600" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-semibold text-slate-900">{appT('Yes, we have tables')}</p>
                <p className="text-xs text-slate-500">{appT('Each table gets its own QR code for scan-to-order at their seat')}</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => { setSetupTables(false); setSetupQr(true); }}
              className="w-full flex items-center gap-3 p-3.5 rounded-xl border-2 border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition-colors text-left"
            >
              <div className="w-10 h-10 rounded-xl bg-[rgb(var(--color-primary,59_130_246)_/_0.08)] flex items-center justify-center flex-shrink-0">
                <QrCode className="w-5 h-5 text-[rgb(var(--color-primary,59_130_246))]" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-semibold text-slate-900">{appT('No, takeaway / counter only')}</p>
                <p className="text-xs text-slate-500">{appT('One QR code to print at your counter or takeaway point')}</p>
              </div>
            </button>
          </div>
          <button
            type="button"
            onClick={() => { updateFormData({ ...formData, tables: [], singleQrLabel: null, setupTables: false, setupQr: false }); nextStep(); }}
            className="w-full text-center text-xs text-slate-400 hover:text-slate-600 mt-3 bg-transparent border-none cursor-pointer py-1"
          >
            {appT('Skip — I\'ll set this up later')}
          </button>
        </div>
      )}

      {/* Once a choice is made, show a small "change answer" link above the relevant setup UI */}
      {(setupTables || setupQr) && (
        <button
          type="button"
          onClick={() => { setSetupTables(false); setSetupQr(false); setLocalTables([]); }}
          className="text-xs text-slate-400 hover:text-slate-600 mb-3 bg-transparent border-none cursor-pointer flex items-center gap-1"
        >
          <ArrowLeft className="w-3 h-3" />{' '}{appT('Change answer')}
        </button>
      )}

      {/* Tables setup */}
      {setupTables && (
        <div className="space-y-3 mb-4 pb-4 border-b border-slate-200">
          {/* Quick Generate (unified form with zone) */}
          <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200">
            <Label className="text-xs font-semibold text-slate-700 mb-2 block">{appT('Quick Generate Tables')}</Label>
            <div className="flex gap-2 mb-2">
              <Input
                value={generateForm.zone}
                onChange={e => setGenerateForm(p => ({ ...p, zone: e.target.value }))}
                placeholder={appT('Zone e.g. VIP, Indoor, Bar')}
                className="h-9 text-sm"
                style={{ flex: 2 }}
              />
              <Input
                type="number"
                inputMode="numeric"
                value={generateForm.qty || ''}
                onChange={e => setGenerateForm(p => ({ ...p, qty: parseInt(e.target.value) || '' }))}
                placeholder={appT('Qty')}
                className="h-9 text-sm w-16"
              />
              <Input
                type="number"
                inputMode="numeric"
                value={generateForm.pax || ''}
                onChange={e => setGenerateForm(p => ({ ...p, pax: parseInt(e.target.value) || '' }))}
                placeholder={appT('Pax')}
                className="h-9 text-sm w-16"
              />
            </div>
            <button
              onClick={handleGenerate}
              disabled={!generateForm.zone?.trim() || !generateForm.qty}
              className="w-full h-9 text-white rounded-lg text-sm font-medium disabled:opacity-50 hover:opacity-90"
              style={{ background: themeColor }}
            >
              {appT('Generate')}
            </button>
          </div>

          {/* Tables list grouped by zone */}
          {localTables.length > 0 && (
            <div className="bg-white rounded-lg border border-slate-200 p-2.5">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-semibold text-slate-700">{localTables.length === 1 ? appT('1 table added') : appT('{count} tables added', { count: localTables.length })}</p>
                <button onClick={() => setLocalTables([])} className="text-xs text-red-400 hover:text-red-600">{appT('Clear all')}</button>
              </div>
              <div className="max-h-56 overflow-y-auto space-y-3">
                {Object.entries(
                  localTables.reduce((groups, table) => {
                    const zone = table.zone || 'General';
                    if (!groups[zone]) groups[zone] = [];
                    groups[zone].push(table);
                    return groups;
                  }, {})
                ).map(([zone, zoneTables]) => (
                  <div key={zone}>
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">{zone}</p>
                    <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
                      {zoneTables.map(t => (
                        editingId === t.id ? (
                          <div
                            key={t.id}
                            className="bg-white rounded-lg overflow-hidden"
                            style={{ border: '1.5px solid #94a3b8', gridColumn: 'span 1' }}
                          >
                            <div className="p-2 flex flex-col gap-1.5">
                              <input
                                value={editLabel}
                                onChange={(e) => setEditLabel(e.target.value)}
                                className="w-full text-xs px-2 py-1 border border-slate-200 rounded focus:outline-none focus:border-slate-400"
                                placeholder={appT('Name')}
                                autoFocus
                                onKeyDown={(e) => e.key === 'Enter' && saveEdit()}
                              />
                              <input
                                type="number"
                                value={editPax}
                                onChange={(e) => setEditPax(e.target.value)}
                                className="w-full text-xs px-2 py-1 border border-slate-200 rounded focus:outline-none focus:border-slate-400"
                                placeholder={appT('Pax')}
                              />
                              <div className="flex gap-1">
                                <button
                                  onClick={saveEdit}
                                  className="flex-1 text-xs py-1 rounded text-white font-medium hover:opacity-90 flex items-center justify-center"
                                  style={{ background: themeColor }}
                                  aria-label={appT('Save')}
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={cancelEdit}
                                  className="flex-1 text-xs py-1 rounded bg-slate-200 text-slate-600 hover:bg-slate-300 flex items-center justify-center"
                                  aria-label={appT('Cancel')}
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div
                            key={t.id}
                            className="bg-white rounded-lg overflow-hidden cursor-pointer"
                            style={{
                              border: setupQr ? '1.5px solid' : '0.5px solid',
                              borderColor: setupQr ? primaryColor : '#e2e8f0',
                            }}
                            onClick={() => editLocalTable(t)}
                          >
                            {/* Card top — name, pax, actions */}
                            <div className="px-2 pt-1.5 pb-1">
                              <p className="text-xs font-semibold text-slate-700 truncate leading-tight mb-0.5">{t.name}</p>
                              <p className="text-xs text-slate-400">{appT('{capacity} pax', { capacity: t.capacity })}</p>
                              <div className="flex justify-end gap-0.5 mt-1">
                                <button
                                  onClick={(e) => { e.stopPropagation(); editLocalTable(t); }}
                                  className="w-5 h-5 flex items-center justify-center rounded hover:opacity-70"
                                  aria-label={appT('Edit {name}', { name: t.name })}
                                >
                                  <Pencil className="w-3 h-3" style={{ color: primaryColor }} />
                                </button>
                                <button
                                  onClick={(e) => { e.stopPropagation(); removeLocalTable(t.id); }}
                                  className="w-5 h-5 flex items-center justify-center rounded hover:opacity-70"
                                  aria-label={appT('Delete {name}', { name: t.name })}
                                >
                                  <Trash2 className="w-3 h-3 text-red-500" />
                                </button>
                              </div>
                            </div>
                            {/* QR section — only when setupQr is checked */}
                            {setupQr && (
                              <button
                                onClick={(e) => { e.stopPropagation(); handleOpenQRModal(t); }}
                                className="w-full flex items-center justify-center py-1.5 hover:bg-slate-50 transition-colors"
                                style={{ borderTop: '0.5px solid #f1f5f9' }}
                                aria-label={appT('View QR code for {name}', { name: t.name })}
                              >
                                <QrCode className="w-4 h-4" style={{ color: '#f97316' }} />
                              </button>
                            )}
                          </div>
                        )
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {localTables.length === 0 && (
            <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              {appT('⚠️ Please add at least one table to continue.')}
            </p>
          )}
        </div>
      )}





      {/* Single QR Code setup */}
      {setupQr && !setupTables && (
       <div className="space-y-3 mb-4 pb-4 border-b border-slate-200">
         <div className="bg-white rounded-lg p-3 border border-slate-200">
           <Label className="text-xs font-semibold text-slate-700 mb-2 block">{appT('Online Menu QR Code')}</Label>
            <p className="text-xs text-slate-500 mb-3">{appT('Generate a single QR code for your online ordering menu')}</p>
            
            <div className="flex gap-2 mb-4">
              <Input
                value={singleQrLabel}
                onChange={(e) => setSingleQrLabel(e.target.value)}
                placeholder={appT('e.g. Online Menu')}
                className="h-9 text-sm flex-1"
              />
            </div>

            {singleQrGenerated && qrCodes['single'] && (
              <div className="flex flex-col items-center gap-3 bg-slate-50 rounded-lg p-4">
                <img src={qrCodes['single']} alt={appT('QR Code')} className="w-32 h-32" />
                <p className="text-xs text-slate-500">{singleQrLabel}</p>
                <div className="flex gap-2 w-full">
                  <button
                    onClick={handleDownloadSingleQR}
                    className="flex-1 px-3 h-8 text-white rounded-lg text-sm font-medium hover:opacity-90 transition-colors flex items-center gap-1 justify-center"
                    style={{ background: themeColor }}
                  >
                    <Download className="w-3.5 h-3.5" />{' '}{appT('Download')}
                  </button>
                  <button
                    onClick={handlePrintSingleQR}
                    className="flex-1 px-3 h-8 text-white rounded-lg text-sm font-medium hover:opacity-90 transition-colors flex items-center gap-1 justify-center"
                    style={{ background: themeColor }}
                  >
                    <Printer className="w-3.5 h-3.5" />{' '}{appT('Print')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}



      {selectedQR && qrModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => { setQRModalOpen(false); setSelectedQR(null); }}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-slate-900 text-base">{appT('{name} — QR Code', { name: selectedQR.name })}</h3>
              <button onClick={() => { setQRModalOpen(false); setSelectedQR(null); }} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
            </div>
            <div className="flex flex-col items-center gap-3">
              <div className="p-3 bg-white rounded-lg border border-slate-200">
                {qrCodes[selectedQR.id] && <img src={qrCodes[selectedQR.id]} alt={appT('QR Code')} className="w-48 h-48" />}
              </div>
              <p className="text-sm text-slate-500">{appT('{capacity} pax', { capacity: selectedQR.capacity })}</p>
              <div className="flex gap-2 w-full">
                <button
                  onClick={() => {
                    const name = `${selectedQR.name.replace(/\s+/g, '_')}_QR.png`;
                    if (inAppFiles()) { saveFileInApp(qrCodes[selectedQR.id], name, { publicQr: true, label: appT('QR code') }); return; }
                    const link = document.createElement('a'); link.href = qrCodes[selectedQR.id]; link.download = name; link.click();
                  }}
                  className="flex-1 px-3 py-2 text-white rounded-lg text-sm font-medium hover:opacity-90 flex items-center gap-2 justify-center"
                  style={{ background: themeColor }}
                ><Download className="w-4 h-4" />{' '}{appT('Download')}</button>
                <button
                  onClick={() => { const w = window.open(); w.document.write(`<html><head><title>${selectedQR.name}</title></head><body style="text-align:center;font-family:Arial"><h2>${selectedQR.name}</h2><p>${appT('{capacity} pax', { capacity: selectedQR.capacity })}</p><img src="${qrCodes[selectedQR.id]}" /></body></html>`); w.document.close(); setTimeout(() => w.print(), 250); }}
                  className="flex-1 px-3 py-2 text-white rounded-lg text-sm font-medium hover:opacity-90 flex items-center gap-2 justify-center"
                  style={{ background: themeColor }}
                ><Printer className="w-4 h-4" />{' '}{appT('Print')}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex gap-2 sm:gap-3 pt-3 sm:pt-4">
        <Button type="button" onClick={prevStep} variant="outline" className="h-10 sm:h-11 px-4 sm:px-6 gap-1 sm:gap-2 text-sm">
          <ArrowLeft className="w-3 h-3 sm:w-4 sm:h-4" /> <span className="hidden sm:inline">{appT('Back')}</span>
        </Button>
        <Button
          type="button"
          onClick={() => { updateFormData({ ...formData, tables: [], singleQrLabel: null }); nextStep(); }}
          variant="outline"
          className="h-10 sm:h-11 px-3 sm:px-4 text-xs sm:text-sm text-slate-500"
        >
          {appT('Skip')}
        </Button>
        <Button
          type="button"
          onClick={handleSubmit}
          disabled={!canContinue}
          className="flex-1 h-10 sm:h-11 text-white gap-1 sm:gap-2 text-sm disabled:opacity-50"
          style={{ background: themeColor }}
        >
          {appT('Next')}{' '}<ArrowRight className="w-3 h-3 sm:w-4 sm:h-4" />
        </Button>
      </div>
    </Card>
  );
}