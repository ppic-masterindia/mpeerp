import React, { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, X } from 'lucide-react';
import { RawMaterial } from '../types/inventory';
import { formatCurrencyINR, formatNumber } from '../utils/storage';

interface RejectModalProps {
  material: RawMaterial | null;
  onConfirmReject: (materialId: string, qty: number, reason: string) => void;
  onClose: () => void;
}

export const RejectModal: React.FC<RejectModalProps> = ({
  material,
  onConfirmReject,
  onClose,
}) => {
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setQty('');
    setReason('');
    setError(null);
  }, [material]);

  if (!material) return null;

  const parsedQty = Number(qty);
  const hasValidQty = !Number.isNaN(parsedQty) && parsedQty > 0;
  const exceedsStock = hasValidQty && parsedQty > material.currentStock;
  const rejectedValue = hasValidQty ? parsedQty * material.unitPrice : 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!hasValidQty) {
      setError('Enter a rejected quantity greater than zero.');
      return;
    }
    if (exceedsStock) {
      setError(
        `Rejected quantity cannot exceed available stock (${formatNumber(material.currentStock)} ${material.unit}).`
      );
      return;
    }
    if (reason.trim().length < 3) {
      setError('Please enter a brief rejection reason for audit traceability.');
      return;
    }

    onConfirmReject(material.id, parsedQty, reason.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reject-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 id="reject-modal-title" className="text-base font-semibold text-slate-900">
              Move Rejected Material to Bloc Loc
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono">
              Mvt 344 (To Blocked Stock) · {material.sku} · {material.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-md text-xs">
            <div>
              <div className="text-slate-500">Available Stock</div>
              <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                {formatNumber(material.currentStock)} {material.unit}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Current Bloc Loc</div>
              <div className="font-mono font-semibold text-red-700 mt-0.5 tabular-nums">
                {formatNumber(material.blocLocQty || 0)} {material.unit}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Rejected Quantity ({material.unit})
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              max={material.currentStock}
              value={qty}
              onChange={(e) => {
                setQty(e.target.value);
                setError(null);
              }}
              placeholder="0.00"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Rejection Reason / Defect Note
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Edge burr / delamination on deep-draw sheet"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
              required
            />
          </div>

          {hasValidQty && !exceedsStock && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-xs text-red-900">
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
              <span>
                Bloc Loc Value impact:{' '}
                <strong className="font-mono tabular-nums">
                  +{formatCurrencyINR(rejectedValue)}
                </strong>{' '}
                ({formatNumber(parsedQty)} {material.unit} ×{' '}
                {formatCurrencyINR(material.unitPrice)}/{material.unit})
              </span>
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={exceedsStock}
              className="px-4 py-2 text-sm font-medium text-white bg-red-700 hover:bg-red-800 rounded-md transition-colors whitespace-nowrap disabled:opacity-50"
            >
              Move to Bloc Loc
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
