import React, { useMemo, useState } from 'react';
import {
  BookmarkCheck,
  Check,
  Edit3,
  Plus,
  Undo2,
  UserCheck,
  X,
} from 'lucide-react';
import { RawMaterial, WarehouseReservation } from '../types/inventory';
import { formatNumber, formatTimestamp } from '../utils/storage';

export interface CreateMpkwReservationPayload {
  materialId: string;
  customer: string;
  qty: number;
  soNumber?: string;
  remarks?: string;
}

export interface UpdateMpkwReservationPayload {
  materialId: string;
  reservationId: string;
  customer: string;
  qty: number;
  soNumber?: string;
  remarks?: string;
}

interface MpkwReserveModalProps {
  material: RawMaterial;
  customerSuggestions: string[];
  onReserve: (payload: CreateMpkwReservationPayload) => { ok: boolean; error?: string };
  onUpdateReservation: (
    payload: UpdateMpkwReservationPayload
  ) => { ok: boolean; error?: string };
  onReleaseReservation: (
    materialId: string,
    reservationId: string
  ) => { ok: boolean; error?: string };
  onClose: () => void;
}

export const MpkwReserveModal: React.FC<MpkwReserveModalProps> = ({
  material,
  customerSuggestions,
  onReserve,
  onUpdateReservation,
  onReleaseReservation,
  onClose,
}) => {
  const unrestrictedQty = Number((material.mpkwUnrestrictedQty || 0).toFixed(2));
  const reservations = useMemo<WarehouseReservation[]>(
    () => (material.mpkwReservations || []).filter((r) => r.qty > 0),
    [material.mpkwReservations]
  );
  const reserveTotalQty = Number(
    (
      material.mpkwReserveQty ??
      reservations.reduce((sum, r) => sum + (Number(r.qty) || 0), 0)
    ).toFixed(2)
  );
  const totalGoodMpkw = Number((unrestrictedQty + reserveTotalQty).toFixed(2));

  // New reservation form state
  const [customer, setCustomer] = useState('');
  const [qty, setQty] = useState('');
  const [soNumber, setSoNumber] = useState('');
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Inline edit state for existing reservations
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCustomer, setEditCustomer] = useState('');
  const [editQty, setEditQty] = useState('');
  const [editSoNumber, setEditSoNumber] = useState('');
  const [editRemarks, setEditRemarks] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const uniqueCustomers = useMemo(() => {
    const set = new Set<string>();
    customerSuggestions.forEach((c) => {
      const trimmed = c.trim();
      if (trimmed) set.add(trimmed);
    });
    reservations.forEach((r) => {
      const trimmed = r.customer.trim();
      if (trimmed) set.add(trimmed);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [customerSuggestions, reservations]);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsedQty = Number(qty);
    if (!customer.trim()) {
      setError('Enter the Party / Customer name against which stock is reserved.');
      return;
    }
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setError('Enter a valid Reserve Qty greater than 0.');
      return;
    }
    if (parsedQty > unrestrictedQty) {
      setError(
        `Reserve qty exceeds available MPKW / UNRESTRICTED (${formatNumber(unrestrictedQty)} ${material.unit}).`
      );
      return;
    }
    const res = onReserve({
      materialId: material.id,
      customer: customer.trim(),
      qty: Number(parsedQty.toFixed(2)),
      soNumber: soNumber.trim() || undefined,
      remarks: remarks.trim() || undefined,
    });
    if (!res.ok) {
      setError(res.error || 'Unable to move stock to MPKW / RESERVE.');
      return;
    }
    setCustomer('');
    setQty('');
    setSoNumber('');
    setRemarks('');
  };

  const startEditing = (entry: WarehouseReservation) => {
    setEditingId(entry.id);
    setEditCustomer(entry.customer);
    setEditQty(String(entry.qty));
    setEditSoNumber(entry.soNumber || '');
    setEditRemarks(entry.remarks || '');
    setEditError(null);
  };

  const handleSaveEdit = (entry: WarehouseReservation) => {
    setEditError(null);
    const parsedQty = Number(editQty);
    const maxAllowed = Number((entry.qty + unrestrictedQty).toFixed(2));
    if (!editCustomer.trim()) {
      setEditError('Party / Customer name is required.');
      return;
    }
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setEditError('Qty must be greater than 0 (use Release to return all qty to Unrestricted).');
      return;
    }
    if (parsedQty > maxAllowed) {
      setEditError(
        `Max editable qty is ${formatNumber(maxAllowed)} ${material.unit} (current reserved + MPKW Unrestricted).`
      );
      return;
    }
    const res = onUpdateReservation({
      materialId: material.id,
      reservationId: entry.id,
      customer: editCustomer.trim(),
      qty: Number(parsedQty.toFixed(2)),
      soNumber: editSoNumber.trim() || undefined,
      remarks: editRemarks.trim() || undefined,
    });
    if (!res.ok) {
      setEditError(res.error || 'Unable to update reservation.');
      return;
    }
    setEditingId(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full shadow-2xl overflow-hidden my-4">
        {/* Header */}
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BookmarkCheck className="w-4 h-4 text-indigo-700 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 truncate">
                MPKW / RESERVE · Customer FG Reservation
              </h3>
              <p className="text-xs text-slate-600 truncate">
                <span className="font-mono font-semibold text-red-800">{material.sku}</span> ·{' '}
                {material.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-200"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live MPKW Stock Split Summary */}
        <div className="px-4 py-3 bg-white border-b border-slate-200 grid grid-cols-3 gap-3 text-xs">
          <div className="border border-slate-200 rounded-lg px-3 py-2 bg-slate-50/70">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              MPKW / Unrestricted
            </div>
            <div className="mt-0.5 text-base font-mono font-bold tabular-nums text-slate-900">
              {formatNumber(unrestrictedQty)}{' '}
              <span className="text-[11px] font-normal text-slate-500">{material.unit}</span>
            </div>
            <div className="text-[10px] text-slate-500">Free to reserve or dispatch</div>
          </div>

          <div className="border border-indigo-200 rounded-lg px-3 py-2 bg-indigo-50/60">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-700">
              MPKW / Reserve Area
            </div>
            <div className="mt-0.5 text-base font-mono font-bold tabular-nums text-indigo-900">
              {formatNumber(reserveTotalQty)}{' '}
              <span className="text-[11px] font-normal text-indigo-600">{material.unit}</span>
            </div>
            <div className="text-[10px] text-indigo-700">
              {reservations.length} {reservations.length === 1 ? 'party' : 'parties'} allocated
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg px-3 py-2 bg-slate-50/70">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Total Good FG (MPKW)
            </div>
            <div className="mt-0.5 text-base font-mono font-bold tabular-nums text-slate-900">
              {formatNumber(totalGoodMpkw)}{' '}
              <span className="text-[11px] font-normal text-slate-500">{material.unit}</span>
            </div>
            <div className="text-[10px] text-slate-500">Unrestricted + Reserved</div>
          </div>
        </div>

        <div className="p-4 space-y-4 max-h-[70vh] overflow-y-auto">
          {/* Move Unrestricted Qty to MPKW / RESERVE */}
          <form
            onSubmit={handleCreateSubmit}
            className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50/50"
          >
            <div className="px-3.5 py-2 bg-slate-100/80 border-b border-slate-200 text-xs font-semibold text-slate-800 flex items-center justify-between">
              <span>Move Qty to MPKW / RESERVE Area</span>
              <span className="font-mono text-[11px] font-normal text-slate-600">
                Max Available: {formatNumber(unrestrictedQty)} {material.unit}
              </span>
            </div>
            <div className="p-3.5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-6">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Reserved Against Party / Customer *
                  </label>
                  <input
                    type="text"
                    list="mpkw-reserve-customers"
                    value={customer}
                    onChange={(e) => setCustomer(e.target.value)}
                    placeholder="Type or select customer / party name..."
                    disabled={unrestrictedQty <= 0}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-indigo-600 disabled:bg-slate-100"
                  />
                  <datalist id="mpkw-reserve-customers">
                    {uniqueCustomers.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Reserve Qty ({material.unit}) *
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    max={unrestrictedQty}
                    step="any"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    placeholder={`Max ${unrestrictedQty}`}
                    disabled={unrestrictedQty <= 0}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-indigo-600 disabled:bg-slate-100"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    SO # (Optional)
                  </label>
                  <input
                    type="text"
                    value={soNumber}
                    onChange={(e) => setSoNumber(e.target.value)}
                    placeholder="e.g. SO-2026-001"
                    disabled={unrestrictedQty <= 0}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-indigo-600 disabled:bg-slate-100"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5">
                <div className="flex-1">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Hint / Remarks (Optional)
                  </label>
                  <input
                    type="text"
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="e.g. Hold for Tuesday dispatch, festival priority..."
                    disabled={unrestrictedQty <= 0}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-indigo-600 disabled:bg-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={unrestrictedQty <= 0}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-md whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Move to Reserve</span>
                </button>
              </div>

              {error && <div className="text-xs font-medium text-red-700">{error}</div>}
              {unrestrictedQty <= 0 && (
                <div className="text-[11px] text-amber-700">
                  No free stock available in MPKW / UNRESTRICTED to create a new reservation. You can
                  still edit or release existing reservations below.
                </div>
              )}
            </div>
          </form>

          {/* Party-Wise Reserved Breakdown (Editable) */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800">
                Active Party Reservations in MPKW / RESERVE ({reservations.length})
              </span>
              <span className="font-mono text-[11px] text-indigo-700 font-semibold tabular-nums">
                Total: {formatNumber(reserveTotalQty)} {material.unit}
              </span>
            </div>

            {reservations.length === 0 ? (
              <div className="py-6 px-4 text-center text-xs text-slate-500">
                No FG quantity is currently reserved in MPKW / RESERVE for {material.sku}.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {reservations.map((entry) => {
                  const isEditing = editingId === entry.id;
                  const maxEditableQty = Number((entry.qty + unrestrictedQty).toFixed(2));

                  if (isEditing) {
                    return (
                      <div key={entry.id} className="p-3.5 bg-indigo-50/40 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                          <div className="sm:col-span-5">
                            <label className="block text-[10px] font-semibold uppercase text-slate-600 mb-1">
                              Party / Customer *
                            </label>
                            <input
                              type="text"
                              list="mpkw-reserve-customers"
                              value={editCustomer}
                              onChange={(e) => setEditCustomer(e.target.value)}
                              className="w-full px-2 py-1 text-xs bg-white border border-indigo-300 rounded focus:outline-none focus:border-indigo-600"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <label className="block text-[10px] font-semibold uppercase text-slate-600 mb-1">
                              Qty (Max {formatNumber(maxEditableQty)}) *
                            </label>
                            <input
                              type="number"
                              min="0.01"
                              max={maxEditableQty}
                              step="any"
                              value={editQty}
                              onChange={(e) => setEditQty(e.target.value)}
                              className="w-full px-2 py-1 text-xs font-mono bg-white border border-indigo-300 rounded tabular-nums focus:outline-none focus:border-indigo-600"
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label className="block text-[10px] font-semibold uppercase text-slate-600 mb-1">
                              SO # (Optional)
                            </label>
                            <input
                              type="text"
                              value={editSoNumber}
                              onChange={(e) => setEditSoNumber(e.target.value)}
                              placeholder="SO #"
                              className="w-full px-2 py-1 text-xs font-mono bg-white border border-indigo-300 rounded focus:outline-none focus:border-indigo-600"
                            />
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
                          <input
                            type="text"
                            value={editRemarks}
                            onChange={(e) => setEditRemarks(e.target.value)}
                            placeholder="Hint / Remarks..."
                            className="flex-1 px-2 py-1 text-xs bg-white border border-indigo-300 rounded focus:outline-none focus:border-indigo-600"
                          />
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(entry)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Save</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setEditError(null);
                              }}
                              className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                        {editError && (
                          <div className="text-xs font-medium text-red-700">{editError}</div>
                        )}
                      </div>
                    );
                  }

                  return (
                    <div
                      key={entry.id}
                      className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/80"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <UserCheck className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                          <span className="text-xs font-semibold text-slate-900">
                            {entry.customer}
                          </span>
                          {entry.soNumber && (
                            <span className="font-mono text-[10px] font-semibold text-red-800 bg-red-50 border border-red-200 px-1.5 py-0.5 rounded">
                              {entry.soNumber}
                            </span>
                          )}
                        </div>
                        {entry.remarks && (
                          <div className="text-[11px] text-slate-600 mt-0.5">{entry.remarks}</div>
                        )}
                        <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
                          Reserved by {entry.updatedBy || entry.reservedBy} ·{' '}
                          {formatTimestamp(entry.updatedAt || entry.reservedAt)}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right font-mono tabular-nums">
                          <div className="text-sm font-bold text-indigo-800">
                            {formatNumber(entry.qty)}{' '}
                            <span className="text-[11px] font-normal text-indigo-600">
                              {material.unit}
                            </span>
                          </div>
                        </div>

                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEditing(entry)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                            title="Edit reserved party, quantity, SO #, or remarks"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onReleaseReservation(material.id, entry.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded"
                            title="Release reserved qty back to MPKW / UNRESTRICTED"
                          >
                            <Undo2 className="w-3 h-3" />
                            <span>Release</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
