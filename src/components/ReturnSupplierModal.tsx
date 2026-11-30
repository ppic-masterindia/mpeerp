import React, { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, Undo2, X } from 'lucide-react';
import { APPROVED_SUPPLIERS } from '../data/publicSeedData';
import { RawMaterial } from '../types/inventory';
import { formatCurrencyINR, formatNumber } from '../utils/storage';

interface ReturnSupplierModalProps {
  material: RawMaterial | null;
  onConfirmReturn: (payload: {
    materialId: string;
    quantity: number;
    supplier: string;
    reference: string;
    batchOrLot: string;
    remarks: string;
  }) => void;
  onClose: () => void;
}

export const ReturnSupplierModal: React.FC<ReturnSupplierModalProps> = ({
  material,
  onConfirmReturn,
  onClose,
}) => {
  const [qty, setQty] = useState('');
  const [supplier, setSupplier] = useState(APPROVED_SUPPLIERS[0]);
  const [reference, setReference] = useState('');
  const [batchOrLot, setBatchOrLot] = useState('');
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (material) {
      setQty(material.blocLocQty > 0 ? String(material.blocLocQty) : '');
    } else {
      setQty('');
    }
    setSupplier(APPROVED_SUPPLIERS[0]);
    setReference('');
    setBatchOrLot('');
    setRemarks('');
    setError(null);
  }, [material]);

  if (!material) return null;

  const availableBlocQty = material.blocLocQty || 0;
  const parsedQty = Number(qty);
  const hasValidQty = !Number.isNaN(parsedQty) && parsedQty > 0;
  const exceedsBloc = hasValidQty && parsedQty > availableBlocQty;
  const returnValue = hasValidQty ? parsedQty * material.unitPrice : 0;
  const remainingBloc = hasValidQty && !exceedsBloc ? availableBlocQty - parsedQty : availableBlocQty;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (availableBlocQty <= 0) {
      setError('No rejected quantity is currently held in Bloc Loc for this material.');
      return;
    }
    if (!hasValidQty) {
      setError('Enter a return quantity greater than zero.');
      return;
    }
    if (exceedsBloc) {
      setError(
        `Return quantity cannot exceed Bloc Loc rejected balance (${formatNumber(
          availableBlocQty
        )} ${material.unit}).`
      );
      return;
    }
    if (!reference.trim()) {
      setError('Return Challan or Debit Note number is required.');
      return;
    }
    if (!supplier.trim()) {
      setError('Supplier Name is required for outward return.');
      return;
    }

    onConfirmReturn({
      materialId: material.id,
      quantity: parsedQty,
      supplier: supplier.trim(),
      reference: reference.trim(),
      batchOrLot: batchOrLot.trim() || 'RTV-BLOC-LOC',
      remarks: remarks.trim() || 'Rejected material returned to supplier from Bloc Loc',
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="return-supplier-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2
              id="return-supplier-modal-title"
              className="text-base font-semibold text-slate-900"
            >
              Return Rejected Qty to Supplier (Outward)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono">
              Mvt 122 (Return Delivery to Vendor) · {material.sku} · {material.name}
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

          <div className="grid grid-cols-3 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-md text-xs">
            <div>
              <div className="text-slate-500">Bloc Loc (Rejected)</div>
              <div className="font-mono font-semibold text-red-700 mt-0.5 tabular-nums">
                {formatNumber(availableBlocQty)} {material.unit}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Bloc Loc Value</div>
              <div className="font-mono font-semibold text-red-700 mt-0.5 tabular-nums">
                {formatCurrencyINR(availableBlocQty * material.unitPrice)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Good Stock (Unchanged)</div>
              <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                {formatNumber(material.currentStock)} {material.unit}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Return Qty to Supplier ({material.unit})
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max={availableBlocQty}
                value={qty}
                onChange={(e) => {
                  setQty(e.target.value);
                  setError(null);
                }}
                placeholder="0.00"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-rose-600"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Return Challan / Debit Note No.
              </label>
              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="e.g., RTV-2026-014"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-rose-600"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Supplier Name
              </label>
              <input
                type="text"
                list="return-suppliers-list"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="Enter or select supplier"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-rose-600"
                required
              />
              <datalist id="return-suppliers-list">
                {APPROVED_SUPPLIERS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Rejected Batch / Lot Ref
              </label>
              <input
                type="text"
                value={batchOrLot}
                onChange={(e) => setBatchOrLot(e.target.value)}
                placeholder="e.g., LOT-REJ-NOV26"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-rose-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Return Remarks / Debit Note Summary
            </label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="e.g., Dispatched back to vendor against QC rejection note"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-rose-600"
            />
          </div>

          {hasValidQty && !exceedsBloc && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-md flex items-start gap-2 text-xs text-rose-900">
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              <span>
                Bloc Loc balance will reduce to{' '}
                <strong className="font-mono tabular-nums">
                  {formatNumber(remainingBloc)} {material.unit}
                </strong>{' '}
                (Return Value:{' '}
                <strong className="font-mono tabular-nums">
                  {formatCurrencyINR(returnValue)}
                </strong>
                ).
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
              disabled={availableBlocQty <= 0 || exceedsBloc}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-rose-700 hover:bg-rose-800 rounded-md transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Undo2 className="w-4 h-4" />
              <span>Dispatch Return to Supplier</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
