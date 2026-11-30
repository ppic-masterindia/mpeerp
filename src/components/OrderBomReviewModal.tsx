import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Layers,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  BomItem,
  OrderBomItem,
  RawMaterial,
  UnitType,
} from '../types/inventory';
import { isFinishedGood } from '../utils/locations';
import { formatNumber } from '../utils/storage';
import { MaterialSearchSelect } from './MaterialSearchSelect';

interface EditableOrderBomRow {
  rowId: string;
  materialId: string;
  qtyPerUnitStr: string;
  totalQtyStr: string;
}

export interface OrderBomReviewModalProps {
  isOpen: boolean;
  title: string;
  contextLabel?: string;
  fgMaterial: {
    id: string;
    sku: string;
    name: string;
    unit: UnitType;
  } | null;
  orderQty: number;
  materials: RawMaterial[];
  masterBomItems: BomItem[];
  initialCustomBom?: OrderBomItem[];
  readOnly?: boolean;
  onSave: (customBom: OrderBomItem[] | undefined) => void;
  onClose: () => void;
}

function areBomListsEqual(
  candidate: OrderBomItem[],
  master: Array<{ rmMaterialId: string; rmCode: string; qtyPerUnit: number }>
): boolean {
  if (candidate.length !== master.length) return false;
  const masterMap = new Map<string, number>();
  master.forEach((m) => {
    const key = m.rmMaterialId || m.rmCode.toUpperCase();
    masterMap.set(key, Number(((masterMap.get(key) || 0) + m.qtyPerUnit).toFixed(4)));
  });
  const candMap = new Map<string, number>();
  candidate.forEach((c) => {
    const key = c.rmMaterialId || c.rmCode.toUpperCase();
    candMap.set(key, Number(((candMap.get(key) || 0) + c.qtyPerUnit).toFixed(4)));
  });
  if (masterMap.size !== candMap.size) return false;
  for (const [k, v] of masterMap.entries()) {
    const cv = candMap.get(k);
    if (cv === undefined || Math.abs(cv - v) > 0.0001) return false;
  }
  return true;
}

export const OrderBomReviewModal: React.FC<OrderBomReviewModalProps> = ({
  isOpen,
  title,
  contextLabel,
  fgMaterial,
  orderQty,
  materials,
  masterBomItems,
  initialCustomBom,
  readOnly = false,
  onSave,
  onClose,
}) => {
  const rmMaterials = useMemo(
    () => materials.filter((m) => !isFinishedGood(m)),
    [materials]
  );

  const materialById = useMemo(
    () => new Map(materials.map((m) => [m.id, m])),
    [materials]
  );

  const safeOrderQty = Number.isFinite(orderQty) && orderQty > 0 ? orderQty : 0;

  const matchingMasterBom = useMemo(() => {
    if (!fgMaterial) return [];
    return masterBomItems.filter(
      (b) =>
        b.fgMaterialId === fgMaterial.id ||
        b.fgCode.toUpperCase() === fgMaterial.sku.toUpperCase()
    );
  }, [fgMaterial, masterBomItems]);

  const masterNormalized = useMemo(
    () =>
      matchingMasterBom.map((item) => {
        const mat =
          materialById.get(item.rmMaterialId) ||
          materials.find((m) => m.sku.toUpperCase() === item.rmCode.toUpperCase());
        return {
          rmMaterialId: mat?.id || item.rmMaterialId,
          rmCode: mat?.sku || item.rmCode,
          qtyPerUnit: item.qtyPerUnit,
        };
      }),
    [matchingMasterBom, materialById, materials]
  );

  const buildRowsFromSource = (
    source: Array<{ rmMaterialId: string; rmCode: string; qtyPerUnit: number }>
  ): EditableOrderBomRow[] => {
    return source.map((item, idx) => {
      const mat =
        materialById.get(item.rmMaterialId) ||
        materials.find((m) => m.sku.toUpperCase() === item.rmCode.toUpperCase());
      const perUnit = Number(item.qtyPerUnit.toFixed(4));
      const total =
        safeOrderQty > 0 ? Number((perUnit * safeOrderQty).toFixed(4)) : 0;
      return {
        rowId: `obom-${idx}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        materialId: mat?.id || '',
        qtyPerUnitStr: String(perUnit),
        totalQtyStr: safeOrderQty > 0 ? String(total) : '',
      };
    });
  };

  const [rows, setRows] = useState<EditableOrderBomRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !fgMaterial) return;
    if (Array.isArray(initialCustomBom)) {
      setRows(buildRowsFromSource(initialCustomBom));
    } else {
      setRows(buildRowsFromSource(matchingMasterBom));
    }
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, fgMaterial?.id, initialCustomBom, safeOrderQty]);

  if (!isOpen || !fgMaterial) return null;

  const evaluatedRows = rows.map((row) => {
    const mat = row.materialId ? materialById.get(row.materialId) : undefined;
    const perUnit = Number(row.qtyPerUnitStr);
    const total =
      safeOrderQty > 0
        ? Number(row.totalQtyStr)
        : Number.isFinite(perUnit)
          ? perUnit
          : 0;
    const matInvalid = !mat;
    const qtyInvalid = !Number.isFinite(perUnit) || perUnit <= 0;
    const mpksStock = mat ? Number((mat.currentStock || 0).toFixed(4)) : 0;
    const mpkpStock = mat ? Number((mat.mpkpUnrestrictedQty || 0).toFixed(4)) : 0;
    const masterMatch = mat
      ? masterNormalized.find(
          (m) =>
            m.rmMaterialId === mat.id ||
            m.rmCode.toUpperCase() === mat.sku.toUpperCase()
        )
      : undefined;
    const isModifiedFromMaster = Boolean(
      mat &&
        (!masterMatch ||
          (!qtyInvalid && Math.abs(masterMatch.qtyPerUnit - perUnit) > 0.0001))
    );

    return {
      row,
      mat,
      perUnit,
      total,
      matInvalid,
      qtyInvalid,
      mpksStock,
      mpkpStock,
      isModifiedFromMaster,
      isAddedForOrder: Boolean(mat && !masterMatch),
    };
  });

  const invalidCount = evaluatedRows.filter(
    (ev) => ev.matInvalid || ev.qtyInvalid
  ).length;

  const candidateOrderItems: OrderBomItem[] = evaluatedRows
    .filter((ev) => ev.mat && !ev.qtyInvalid)
    .map((ev, idx) => ({
      id: `ord-bom-${idx}-${ev.mat!.id}`,
      rmMaterialId: ev.mat!.id,
      rmCode: ev.mat!.sku,
      rmDescription: ev.mat!.name,
      qtyPerUnit: Number(ev.perUnit.toFixed(4)),
      uom: ev.mat!.unit as UnitType,
    }));

  const matchesMaster =
    invalidCount === 0 && areBomListsEqual(candidateOrderItems, masterNormalized);

  const handleAddRow = () => {
    setRows((prev) => [
      ...prev,
      {
        rowId: `obom-add-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        materialId: '',
        qtyPerUnitStr: '',
        totalQtyStr: '',
      },
    ]);
    setError(null);
  };

  const handleDeleteRow = (rowId: string) => {
    setRows((prev) => prev.filter((r) => r.rowId !== rowId));
    setError(null);
  };

  const handleChangeMaterial = (rowId: string, materialId: string) => {
    setRows((prev) =>
      prev.map((r) => (r.rowId === rowId ? { ...r, materialId } : r))
    );
    setError(null);
  };

  const handleChangeQtyPerUnit = (rowId: string, val: string) => {
    const parsed = Number(val);
    const nextTotal =
      safeOrderQty > 0 && val.trim() !== '' && Number.isFinite(parsed) && parsed >= 0
        ? String(Number((parsed * safeOrderQty).toFixed(4)))
        : '';
    setRows((prev) =>
      prev.map((r) =>
        r.rowId === rowId
          ? { ...r, qtyPerUnitStr: val, totalQtyStr: nextTotal }
          : r
      )
    );
    setError(null);
  };

  const handleChangeTotalQty = (rowId: string, val: string) => {
    const parsed = Number(val);
    const nextPerUnit =
      safeOrderQty > 0 && val.trim() !== '' && Number.isFinite(parsed) && parsed >= 0
        ? String(Number((parsed / safeOrderQty).toFixed(4)))
        : '';
    setRows((prev) =>
      prev.map((r) =>
        r.rowId === rowId
          ? { ...r, totalQtyStr: val, qtyPerUnitStr: nextPerUnit }
          : r
      )
    );
    setError(null);
  };

  const handleResetToMaster = () => {
    setRows(buildRowsFromSource(matchingMasterBom));
    setError(null);
  };

  const handleSave = () => {
    setError(null);
    if (invalidCount > 0) {
      setError(
        'Select a valid Raw Material and enter a positive Qty / Unit on every row before saving.'
      );
      return;
    }

    // Merge duplicate RM selections cleanly
    const mergedMap = new Map<string, OrderBomItem>();
    for (const ev of evaluatedRows) {
      if (!ev.mat) continue;
      const existing = mergedMap.get(ev.mat.id);
      if (existing) {
        existing.qtyPerUnit = Number((existing.qtyPerUnit + ev.perUnit).toFixed(4));
      } else {
        mergedMap.set(ev.mat.id, {
          id: `ord-bom-${ev.mat.id}`,
          rmMaterialId: ev.mat.id,
          rmCode: ev.mat.sku,
          rmDescription: ev.mat.name,
          qtyPerUnit: Number(ev.perUnit.toFixed(4)),
          uom: ev.mat.unit as UnitType,
        });
      }
    }

    const finalList = Array.from(mergedMap.values());
    if (areBomListsEqual(finalList, masterNormalized)) {
      onSave(undefined);
    } else {
      onSave(finalList);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-bom-review-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-5xl w-full shadow-2xl my-4 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Layers className="w-4 h-4 text-red-400 shrink-0" />
              <h2
                id="order-bom-review-title"
                className="text-sm sm:text-base font-semibold truncate"
              >
                {title}
              </h2>
              <span className="px-2 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-wide bg-amber-500/20 text-amber-200 border border-amber-400/30 rounded">
                Order-Only · Master BOM Unchanged
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300 font-mono">
              {contextLabel && <span className="text-white font-semibold">{contextLabel}</span>}
              <span>
                FG: {fgMaterial.sku} · {fgMaterial.name}
              </span>
              {safeOrderQty > 0 && (
                <span className="text-emerald-300">
                  Order Qty: {formatNumber(safeOrderQty)} {fgMaterial.unit}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-md hover:bg-slate-800 shrink-0"
            aria-label="Close Order BOM Review"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status / Action Bar */}
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs">
            {matchesMaster ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span className="text-slate-700">
                  Matching <strong>Master BOM</strong> ({rows.length} raw material
                  {rows.length === 1 ? '' : 's'}). Edit quantities or swap/add raw materials for this order only.
                </span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
                <span className="text-amber-900 font-medium">
                  <strong>Custom Production Order BOM active</strong> ({rows.length} RM
                  {rows.length === 1 ? '' : 's'}) — applies only to this order; Master BOM remains untouched.
                </span>
              </>
            )}
          </div>

          {!readOnly && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleResetToMaster}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 whitespace-nowrap"
                title="Restore standard Master BOM lines"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset to Master BOM</span>
              </button>
              <button
                type="button"
                onClick={handleAddRow}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add RM</span>
              </button>
            </div>
          )}
        </div>

        {/* Editable BOM Table */}
        <div className="flex-1 overflow-y-auto p-4">
          {error && (
            <div className="mb-3 px-3 py-2 bg-red-50 border border-red-200 rounded text-xs text-red-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="border border-slate-200 rounded-md overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-800 text-white text-[11px] font-semibold uppercase tracking-wider">
                  <th className="py-2 px-2.5 w-9 text-center">#</th>
                  <th className="py-2 px-2.5 min-w-[145px]">RM Code</th>
                  <th className="py-2 px-2.5 min-w-[205px]">RM Description</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap min-w-[105px]">
                    Qty / {fgMaterial.unit} <span className="text-red-400">*</span>
                  </th>
                  {safeOrderQty > 0 && (
                    <th className="py-2 px-2.5 text-right whitespace-nowrap min-w-[115px]">
                      Order Req ({formatNumber(safeOrderQty)})
                    </th>
                  )}
                  <th className="py-2 px-2.5 whitespace-nowrap">UOM</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">MPKS / MPKP</th>
                  {!readOnly && (
                    <th className="py-2 px-2.5 text-center whitespace-nowrap">Del</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {evaluatedRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={safeOrderQty > 0 ? (readOnly ? 7 : 8) : readOnly ? 6 : 7}
                      className="py-8 px-4 text-center text-slate-500"
                    >
                      No raw materials listed for this FG. Click{' '}
                      <strong>+ Add RM</strong> to add order-specific components.
                    </td>
                  </tr>
                ) : (
                  evaluatedRows.map((ev, idx) => (
                    <tr
                      key={ev.row.rowId}
                      className={
                        ev.matInvalid || ev.qtyInvalid
                          ? 'bg-red-50/50'
                          : ev.isModifiedFromMaster
                            ? 'bg-amber-50/40'
                            : 'hover:bg-slate-50/80'
                      }
                    >
                      <td className="py-2 px-2.5 text-center font-mono text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="py-2 px-2.5">
                        {readOnly ? (
                          <span className="font-mono font-medium text-slate-900">
                            {ev.mat?.sku || '—'}
                          </span>
                        ) : (
                          <MaterialSearchSelect
                            materials={rmMaterials}
                            value={ev.row.materialId}
                            onChange={(id) => handleChangeMaterial(ev.row.rowId, id)}
                            field="sku"
                            compact
                            placeholder="RM Code..."
                          />
                        )}
                      </td>
                      <td className="py-2 px-2.5">
                        {readOnly ? (
                          <span className="text-slate-800">{ev.mat?.name || '—'}</span>
                        ) : (
                          <MaterialSearchSelect
                            materials={rmMaterials}
                            value={ev.row.materialId}
                            onChange={(id) => handleChangeMaterial(ev.row.rowId, id)}
                            field="name"
                            compact
                            placeholder="RM Description..."
                          />
                        )}
                        {ev.isAddedForOrder && (
                          <span className="inline-block mt-1 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-amber-800 bg-amber-100 rounded">
                            Added for Order
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2.5">
                        {readOnly ? (
                          <div className="text-right font-mono tabular-nums font-semibold">
                            {formatNumber(ev.perUnit)}
                          </div>
                        ) : (
                          <input
                            type="number"
                            step="0.0001"
                            min="0.0001"
                            value={ev.row.qtyPerUnitStr}
                            onChange={(e) =>
                              handleChangeQtyPerUnit(ev.row.rowId, e.target.value)
                            }
                            placeholder="Per unit"
                            className="w-full px-2 py-1 text-xs font-mono text-right tabular-nums border border-slate-300 rounded bg-white focus:outline-none focus:border-red-600"
                          />
                        )}
                      </td>
                      {safeOrderQty > 0 && (
                        <td className="py-2 px-2.5">
                          {readOnly ? (
                            <div className="text-right font-mono tabular-nums font-semibold text-slate-900">
                              {formatNumber(ev.total)}
                            </div>
                          ) : (
                            <input
                              type="number"
                              step="0.0001"
                              min="0.0001"
                              value={ev.row.totalQtyStr}
                              onChange={(e) =>
                                handleChangeTotalQty(ev.row.rowId, e.target.value)
                              }
                              placeholder="Total qty"
                              className="w-full px-2 py-1 text-xs font-mono text-right tabular-nums border border-slate-300 rounded bg-white focus:outline-none focus:border-red-600"
                            />
                          )}
                        </td>
                      )}
                      <td className="py-2 px-2.5 font-mono text-slate-600 whitespace-nowrap">
                        {ev.mat?.unit || '—'}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono text-[11px] tabular-nums whitespace-nowrap text-slate-600">
                        {ev.mat ? (
                          <span>
                            {formatNumber(ev.mpksStock)} /{' '}
                            <strong className="text-slate-900">
                              {formatNumber(ev.mpkpStock)}
                            </strong>
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      {!readOnly && (
                        <td className="py-2 px-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(ev.row.rowId)}
                            title="Remove RM from this Production Order BOM only"
                            className="p-1 text-slate-500 hover:text-red-700 hover:bg-red-100/70 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] text-slate-600">
            Changes apply <strong>only to this Production Order</strong> (used during CO11N{' '}
            <span className="font-mono font-semibold text-slate-800">Mvt 263</span> BOM consumption). Master BOM is never modified.
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              {readOnly ? 'Close' : 'Cancel'}
            </button>
            {!readOnly && (
              <button
                type="button"
                onClick={handleSave}
                disabled={invalidCount > 0}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:bg-slate-300 rounded-md whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Apply Order BOM</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
