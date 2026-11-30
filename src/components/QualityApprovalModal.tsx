import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ClipboardCheck, X } from 'lucide-react';
import { FactoryLocationCode, RawMaterial } from '../types/inventory';
import { generateCompactSlipNumber } from '../utils/orderNumbers';
import { formatCurrencyINR, formatNumber } from '../utils/storage';

export interface QualityApprovalPayload {
  materialId: string;
  location: 'MPKS' | 'MPKP';
  approvedQty: number;
  rejectedQty: number;
  reference: string;
  date: string;
  remarks: string;
}

interface QualityApprovalModalProps {
  material: RawMaterial | null;
  location?: FactoryLocationCode;
  existingReferences?: string[];
  onConfirmApproval: (payload: QualityApprovalPayload) => { ok: boolean; error?: string };
  onClose: () => void;
}

export const QualityApprovalModal: React.FC<QualityApprovalModalProps> = ({
  material,
  location = 'MPKS',
  existingReferences = [],
  onConfirmApproval,
  onClose,
}) => {
  const effectiveLocation: 'MPKS' | 'MPKP' = location === 'MPKP' ? 'MPKP' : 'MPKS';
  const [approvedQty, setApprovedQty] = useState('');
  const [rejectedQty, setRejectedQty] = useState('0');
  const [reference, setReference] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (material) {
      const qiQty =
        effectiveLocation === 'MPKP'
          ? material.mpkpQualInsQty || 0
          : material.qualityInspectionQty || 0;
      setApprovedQty(qiQty > 0 ? String(qiQty) : '0');
      setRejectedQty('0');
      setReference(generateCompactSlipNumber('QCS', existingReferences));
      setDate(new Date().toISOString().slice(0, 10));
      setRemarks('');
      setError(null);
    }
  }, [material, effectiveLocation]);

  if (!material) return null;

  const pendingQi =
    effectiveLocation === 'MPKP'
      ? material.mpkpQualInsQty || 0
      : material.qualityInspectionQty || 0;
  const currentUnrestricted =
    effectiveLocation === 'MPKP' ? material.mpkpUnrestrictedQty || 0 : material.currentStock;
  const currentBloc =
    effectiveLocation === 'MPKP' ? material.mpkpBlocLocQty || 0 : material.blocLocQty || 0;

  const parsedApproved = Number(approvedQty || '0');
  const parsedRejected = Number(rejectedQty || '0');
  const validApproved = !Number.isNaN(parsedApproved) && parsedApproved >= 0 ? parsedApproved : 0;
  const validRejected = !Number.isNaN(parsedRejected) && parsedRejected >= 0 ? parsedRejected : 0;
  const totalProcessed = Number((validApproved + validRejected).toFixed(2));
  const exceedsQi = totalProcessed > pendingQi;

  const projectedQi = Math.max(0, Number((pendingQi - totalProcessed).toFixed(2)));
  const projectedStock = Number((currentUnrestricted + validApproved).toFixed(2));
  const projectedBloc = Number((currentBloc + validRejected).toFixed(2));
  const approvedValueAdded = validApproved * material.unitPrice;
  const rejectedValueAdded = validRejected * material.unitPrice;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (Number.isNaN(parsedApproved) || parsedApproved < 0) {
      setError('Approved quantity must be zero or positive.');
      return;
    }
    if (Number.isNaN(parsedRejected) || parsedRejected < 0) {
      setError('Rejected quantity must be zero or positive.');
      return;
    }
    if (totalProcessed <= 0) {
      setError('Enter an Approved Qty (to UNRESTRICTED) or Rejected Qty (to BLOC LOC).');
      return;
    }
    if (exceedsQi) {
      setError(
        `Approved + Rejected (${formatNumber(totalProcessed)} ${material.unit}) exceeds pending ${effectiveLocation} / QUAL INS balance (${formatNumber(pendingQi)} ${material.unit}).`
      );
      return;
    }
    if (!reference.trim()) {
      setError('QC Inspection Report / Approval Slip Number is required.');
      return;
    }

    const res = onConfirmApproval({
      materialId: material.id,
      location: effectiveLocation,
      approvedQty: validApproved,
      rejectedQty: validRejected,
      reference: reference.trim(),
      date,
      remarks:
        remarks.trim() ||
        (validApproved > 0 && validRejected > 0
          ? `Partial QC clearance (${effectiveLocation}): approved released to UNRESTRICTED, rejects moved to BLOC LOC`
          : validApproved > 0
            ? `Quality inspection passed — moved ${effectiveLocation} / QUAL INS → ${effectiveLocation} / UNRESTRICTED`
            : `Failed quality inspection — moved ${effectiveLocation} / QUAL INS → ${effectiveLocation} / BLOC LOC`),
    });

    if (!res.ok) {
      setError(res.error || 'Unable to process quality approval.');
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qc-approval-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full p-6 shadow-xl my-8">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-md bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-4 h-4 text-emerald-700" />
            </div>
            <div>
              <h2 id="qc-approval-modal-title" className="text-base font-semibold text-slate-900">
                {effectiveLocation === 'MPKP'
                  ? 'FG Final Quality Approval · MPKP / QUAL INS (SAP 321 / 350)'
                  : 'Incoming Quality Approval · MPKS / QUAL INS (SAP 321 / 350)'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                <span className="font-mono font-medium text-slate-700">{material.sku}</span> ·{' '}
                {material.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Pending QI Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-amber-50/70 border border-amber-200 rounded-md text-xs">
            <div>
              <div className="text-amber-800 font-medium">
                {effectiveLocation} / QUAL INS
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-amber-950">
                {formatNumber(pendingQi)} {material.unit}
              </div>
              <div className="font-mono text-[11px] tabular-nums text-amber-700">
                {formatCurrencyINR(pendingQi * material.unitPrice)}
              </div>
            </div>
            <div>
              <div className="text-slate-600">{effectiveLocation} / UNRESTRICTED</div>
              <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                {formatNumber(currentUnrestricted)} {material.unit}
              </div>
              <div className="font-mono text-[11px] tabular-nums text-slate-500">
                {formatCurrencyINR(currentUnrestricted * material.unitPrice)}
              </div>
            </div>
            <div>
              <div className="text-slate-600">Unit Rate</div>
              <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                {formatCurrencyINR(material.unitPrice)}
              </div>
              <div className="text-[11px] text-slate-500">per {material.unit}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-emerald-800">
                  Approved Qty → {effectiveLocation} / UNRESTRICTED ({material.unit})
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setApprovedQty(String(pendingQi));
                    setRejectedQty('0');
                    setError(null);
                  }}
                  className="text-[11px] font-medium text-emerald-700 hover:underline whitespace-nowrap"
                >
                  Approve All
                </button>
              </div>
              <input
                type="number"
                step="0.01"
                min="0"
                max={pendingQi}
                value={approvedQty}
                onChange={(e) => {
                  setApprovedQty(e.target.value);
                  setError(null);
                }}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-emerald-300 rounded-md focus:outline-none focus:border-emerald-600"
              />
              <div className="mt-1 text-[11px] font-mono tabular-nums text-emerald-700">
                Moves +{formatCurrencyINR(approvedValueAdded)} to {effectiveLocation} Unrestricted
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-red-800">
                  Rejected Qty → {effectiveLocation} / BLOC LOC ({material.unit})
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const rem = Math.max(0, Number((pendingQi - validApproved).toFixed(2)));
                    setRejectedQty(String(rem));
                    setError(null);
                  }}
                  className="text-[11px] font-medium text-red-700 hover:underline whitespace-nowrap"
                >
                  Reject Balance
                </button>
              </div>
              <input
                type="number"
                step="0.01"
                min="0"
                max={pendingQi}
                value={rejectedQty}
                onChange={(e) => {
                  setRejectedQty(e.target.value);
                  setError(null);
                }}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
              />
              <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500">
                {validRejected > 0
                  ? `Moves +${formatCurrencyINR(rejectedValueAdded)} to ${effectiveLocation} Bloc Loc`
                  : 'Optional — enter only if QC failed'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                QC Inspection Report / Slip No. <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="QCS001"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Approval Date
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Quality Inspection Findings / Remarks
            </label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder={
                effectiveLocation === 'MPKP'
                  ? 'e.g., Hydrostatic pressure test, safety valve & visual FG check passed'
                  : 'e.g., Gauge thickness, visual inspection & supplier test cert verified'
              }
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
            />
          </div>

          {/* Live Projected Transitions */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs font-mono tabular-nums space-y-1 text-slate-600">
            <div className="flex items-center justify-between gap-2">
              <span>Remaining {effectiveLocation} / QUAL INS:</span>
              <strong className={exceedsQi ? 'text-red-700' : 'text-amber-800'}>
                {formatNumber(projectedQi)} {material.unit} ({formatCurrencyINR(projectedQi * material.unitPrice)})
              </strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>New {effectiveLocation} / UNRESTRICTED:</span>
              <strong className="text-emerald-800">
                {formatNumber(projectedStock)} {material.unit} ({formatCurrencyINR(projectedStock * material.unitPrice)})
              </strong>
            </div>
            {validRejected > 0 && (
              <div className="flex items-center justify-between gap-2">
                <span>New {effectiveLocation} / BLOC LOC:</span>
                <strong className="text-red-700">
                  {formatNumber(projectedBloc)} {material.unit} ({formatCurrencyINR(projectedBloc * material.unitPrice)})
                </strong>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={exceedsQi || totalProcessed <= 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Confirm Quality Approval</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
