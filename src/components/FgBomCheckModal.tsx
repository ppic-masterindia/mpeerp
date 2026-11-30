import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Layers,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  BomConsumptionLine,
  BomItem,
  ProductionOrder,
  RawMaterial,
  ShiftCode,
  UnitType,
} from '../types/inventory';
import { isFinishedGood } from '../utils/locations';
import { formatNumber } from '../utils/storage';
import { MaterialSearchSelect } from './MaterialSearchSelect';

interface EditableBomRow {
  rowId: string;
  materialId: string;
  qtyPerUnit: number;
  requiredQtyStr: string;
}

export interface FgBomDraft {
  prodOrder: ProductionOrder;
  yieldQty: number;
  scrapQty: number;
  entryDate: string;
  shift: ShiftCode;
  batchOrLot: string;
  remarks: string;
}

interface FgBomCheckModalProps {
  draft: FgBomDraft | null;
  materials: RawMaterial[];
  bomItems: BomItem[];
  canSyncMasterBom: boolean;
  onConfirmPost: (payload: {
    bomLines: BomConsumptionLine[];
    syncMasterBom: boolean;
  }) => { ok: boolean; error?: string };
  onClose: () => void;
}

export const FgBomCheckModal: React.FC<FgBomCheckModalProps> = ({
  draft,
  materials,
  bomItems,
  canSyncMasterBom,
  onConfirmPost,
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

  const totalProdQty = draft ? Number((draft.yieldQty + draft.scrapQty).toFixed(4)) : 0;

  const matchingMasterBom = useMemo(() => {
    if (!draft) return [];
    const fgMat = materials.find(
      (m) =>
        m.id === draft.prodOrder.materialId ||
        m.sku.toUpperCase() === draft.prodOrder.sku.toUpperCase()
    );
    return bomItems.filter(
      (b) =>
        b.fgMaterialId === (fgMat?.id || draft.prodOrder.materialId) ||
        b.fgCode.toUpperCase() === draft.prodOrder.sku.toUpperCase()
    );
  }, [draft, materials, bomItems]);

  const hasOrderCustomBom = Array.isArray(draft?.prodOrder.customBom);

  const buildInitialRows = (): EditableBomRow[] => {
    if (!draft) return [];
    const sourceList: Array<{ rmMaterialId: string; rmCode: string; qtyPerUnit: number }> =
      Array.isArray(draft.prodOrder.customBom)
        ? draft.prodOrder.customBom
        : matchingMasterBom;
    return sourceList.map((item, idx) => {
      const mat =
        materialById.get(item.rmMaterialId) ||
        materials.find((m) => m.sku.toUpperCase() === item.rmCode.toUpperCase());
      const reqQty = Number((item.qtyPerUnit * totalProdQty).toFixed(4));
      return {
        rowId: `bom-chk-${idx}-${Date.now()}`,
        materialId: mat?.id || '',
        qtyPerUnit: item.qtyPerUnit,
        requiredQtyStr: String(reqQty),
      };
    });
  };

  const [rows, setRows] = useState<EditableBomRow[]>([]);
  const [syncMasterBom, setSyncMasterBom] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!draft) return;
    setRows(buildInitialRows());
    setSyncMasterBom(false);
    setSubmitError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  if (!draft) return null;

  // Aggregate required qty per materialId to catch duplicate RM rows exceeding MPKP stock
  const totalRequiredByMatId = new Map<string, number>();
  rows.forEach((r) => {
    if (!r.materialId) return;
    const val = Number(r.requiredQtyStr);
    if (Number.isFinite(val) && val > 0) {
      totalRequiredByMatId.set(
        r.materialId,
        Number(((totalRequiredByMatId.get(r.materialId) || 0) + val).toFixed(4))
      );
    }
  });

  let negativeLineCount = 0;
  let invalidLineCount = 0;

  const evaluatedRows = rows.map((row) => {
    const mat = row.materialId ? materialById.get(row.materialId) : undefined;
    const reqQty = Number(row.requiredQtyStr);
    const qtyInvalid = !Number.isFinite(reqQty) || reqQty <= 0;
    const matInvalid = !mat;
    const mpkpAvailable = mat ? Number((mat.mpkpUnrestrictedQty || 0).toFixed(4)) : 0;
    const aggregatedReq = mat ? totalRequiredByMatId.get(mat.id) || reqQty : reqQty;
    const balanceAfter = mat ? Number((mpkpAvailable - aggregatedReq).toFixed(4)) : 0;
    const isNegative = Boolean(mat && !qtyInvalid && balanceAfter < -0.0001);

    if (matInvalid || qtyInvalid) invalidLineCount += 1;
    if (isNegative) negativeLineCount += 1;

    return {
      row,
      mat,
      reqQty,
      qtyInvalid,
      matInvalid,
      mpkpAvailable,
      balanceAfter,
      isNegative,
    };
  });

  const hasBlocker = negativeLineCount > 0 || invalidLineCount > 0;

  const handleAddRow = () => {
    setRows((prev) => [
      ...prev,
      {
        rowId: `bom-add-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        materialId: '',
        qtyPerUnit: 0,
        requiredQtyStr: '',
      },
    ]);
    setSubmitError(null);
  };

  const handleDeleteRow = (rowId: string) => {
    setRows((prev) => prev.filter((r) => r.rowId !== rowId));
    setSubmitError(null);
  };

  const handleChangeRowMaterial = (rowId: string, materialId: string) => {
    setRows((prev) =>
      prev.map((r) => (r.rowId === rowId ? { ...r, materialId } : r))
    );
    setSubmitError(null);
  };

  const handleChangeRowQty = (rowId: string, val: string) => {
    setRows((prev) =>
      prev.map((r) => (r.rowId === rowId ? { ...r, requiredQtyStr: val } : r))
    );
    setSubmitError(null);
  };

  const handleConfirm = () => {
    setSubmitError(null);
    if (hasBlocker) {
      setSubmitError(
        negativeLineCount > 0
          ? `Negative MPKP stock detected on ${negativeLineCount} line(s). Transfer stock (SAP 261) or adjust physical RM quantity.`
          : 'Select valid Raw Materials and enter positive Required Qty values.'
      );
      return;
    }

    // Merge duplicate RM rows cleanly when submitting
    const mergedMap = new Map<string, BomConsumptionLine>();
    for (const ev of evaluatedRows) {
      if (!ev.mat) continue;
      const prev = mergedMap.get(ev.mat.id);
      if (prev) {
        prev.requiredQty = Number((prev.requiredQty + ev.reqQty).toFixed(4));
      } else {
        mergedMap.set(ev.mat.id, {
          materialId: ev.mat.id,
          sku: ev.mat.sku,
          materialName: ev.mat.name,
          requiredQty: Number(ev.reqQty.toFixed(4)),
          unit: ev.mat.unit as UnitType,
        });
      }
    }

    const res = onConfirmPost({
      bomLines: Array.from(mergedMap.values()),
      syncMasterBom: !hasOrderCustomBom && canSyncMasterBom && syncMasterBom,
    });
    if (!res.ok) {
      setSubmitError(res.error || 'Unable to post FG Confirmation.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fg-bom-check-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-5xl w-full shadow-2xl my-4 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Layers className="w-4 h-4 text-amber-400 shrink-0" />
              <h2 id="fg-bom-check-title" className="text-sm sm:text-base font-semibold truncate">
                Bill of Materials Check · MPKP Consumption (263) &amp; CO11N Receipt (131)
              </h2>
              {hasOrderCustomBom && (
                <span className="px-2 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-wide bg-amber-500/20 text-amber-200 border border-amber-400/30 rounded">
                  Custom Production Order BOM
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300 font-mono">
              <span>PRD: {draft.prodOrder.prodOrderNumber}</span>
              <span>
                FG: {draft.prodOrder.sku} · {draft.prodOrder.materialName}
              </span>
              <span className="text-emerald-300">
                Good: {formatNumber(draft.yieldQty)} {draft.prodOrder.unit}
              </span>
              {draft.scrapQty > 0 && (
                <span className="text-amber-300">
                  Scrap: {formatNumber(draft.scrapQty)} {draft.prodOrder.unit}
                </span>
              )}
              <span className="text-white font-semibold">
                BOM Run Qty: {formatNumber(totalProdQty)} {draft.prodOrder.unit}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-md hover:bg-slate-800 shrink-0"
            aria-label="Close BOM Check"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status / Blocker Bar */}
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          {negativeLineCount > 0 ? (
            <div className="flex items-center gap-2 text-xs text-red-800 font-medium">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>
                <strong>Negative MPKP Stock ({negativeLineCount} RM line{negativeLineCount > 1 ? 's' : ''}):</strong>{' '}
                FG Entry is blocked. Issue RM from MPKS → MPKP (SAP 261) or adjust physical RM qty below.
              </span>
            </div>
          ) : evaluatedRows.length === 0 ? (
            <div className="flex items-center gap-2 text-xs text-amber-800 font-medium">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                No BOM RM lines attached for {draft.prodOrder.sku}. Click &ldquo;+ Add RM&rdquo; to enter physical raw materials consumed, or proceed if none.
              </span>
            </div>
          ) : invalidLineCount > 0 ? (
            <div className="flex items-center gap-2 text-xs text-amber-800 font-medium">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Complete all RM selections and Required Qty inputs before posting.</span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs text-emerald-800 font-medium">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                All {evaluatedRows.length} {hasOrderCustomBom ? 'Order-Specific ' : ''}BOM RM component(s) have sufficient MPKP / UNRESTRICTED stock. Ready to consume (263) &amp; post CO11N (131).
              </span>
            </div>
          )}

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setRows(buildInitialRows());
                setSubmitError(null);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 whitespace-nowrap"
              title={hasOrderCustomBom ? 'Reset to Production Order BOM' : 'Reset to Master BOM formula'}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{hasOrderCustomBom ? 'Reset Order BOM' : 'Reset BOM'}</span>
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
        </div>

        {/* BOM Check Table */}
        <div className="flex-1 overflow-y-auto p-4">
          {submitError && (
            <div className="mb-3 px-3 py-2 bg-red-50 border border-red-200 rounded text-xs text-red-800">
              {submitError}
            </div>
          )}

          <div className="border border-slate-200 rounded-md overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-800 text-white text-[11px] font-semibold uppercase tracking-wider">
                  <th className="py-2 px-2.5 w-9 text-center">#</th>
                  <th className="py-2 px-2.5 min-w-[140px]">RM_Code</th>
                  <th className="py-2 px-2.5 min-w-[200px]">RM_Description</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">Per Unit</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap min-w-[115px]">
                    Required Qty <span className="text-red-400">*</span>
                  </th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">MPKP Stock</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">Balance After</th>
                  <th className="py-2 px-2.5 whitespace-nowrap">UOM</th>
                  <th className="py-2 px-2.5 text-center whitespace-nowrap">Del</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {evaluatedRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 px-4 text-center text-slate-500">
                      No raw material lines listed. Click <strong>+ Add RM</strong> to add physical components.
                    </td>
                  </tr>
                ) : (
                  evaluatedRows.map((ev, idx) => (
                    <tr
                      key={ev.row.rowId}
                      className={
                        ev.isNegative
                          ? 'bg-red-50/70'
                          : ev.matInvalid || ev.qtyInvalid
                            ? 'bg-amber-50/50'
                            : 'hover:bg-slate-50/80'
                      }
                    >
                      <td className="py-2 px-2.5 text-center font-mono text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="py-2 px-2.5">
                        <MaterialSearchSelect
                          materials={rmMaterials}
                          value={ev.row.materialId}
                          onChange={(id) => handleChangeRowMaterial(ev.row.rowId, id)}
                          field="sku"
                          compact
                          placeholder="RM_Code..."
                        />
                      </td>
                      <td className="py-2 px-2.5">
                        <MaterialSearchSelect
                          materials={rmMaterials}
                          value={ev.row.materialId}
                          onChange={(id) => handleChangeRowMaterial(ev.row.rowId, id)}
                          field="name"
                          compact
                          placeholder="RM_Description..."
                        />
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {totalProdQty > 0 && !ev.qtyInvalid
                          ? Number((ev.reqQty / totalProdQty).toFixed(4))
                          : ev.row.qtyPerUnit || '—'}
                      </td>
                      <td className="py-2 px-2.5">
                        <input
                          type="number"
                          step="0.0001"
                          min="0.0001"
                          value={ev.row.requiredQtyStr}
                          onChange={(e) => handleChangeRowQty(ev.row.rowId, e.target.value)}
                          className={`w-full px-2 py-1 text-xs font-mono text-right tabular-nums border rounded focus:outline-none focus:border-red-600 ${
                            ev.isNegative
                              ? 'border-red-400 bg-white text-red-900 font-semibold'
                              : 'border-slate-300 bg-white'
                          }`}
                        />
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                        {ev.mat ? formatNumber(ev.mpkpAvailable) : '—'}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                        {ev.mat && !ev.qtyInvalid ? (
                          <span
                            className={
                              ev.isNegative ? 'text-red-700 font-bold' : 'text-emerald-700'
                            }
                          >
                            {ev.balanceAfter < 0
                              ? formatNumber(ev.balanceAfter)
                              : `+${formatNumber(ev.balanceAfter)}`}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 font-mono text-slate-600 whitespace-nowrap">
                        {ev.mat?.unit || '—'}
                      </td>
                      <td className="py-2 px-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(ev.row.rowId)}
                          title="Delete RM line from physical run"
                          className="p-1 text-slate-500 hover:text-red-700 hover:bg-red-100/70 rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            {hasOrderCustomBom ? (
              <span className="text-[11px] text-amber-900 font-medium">
                Order-specific BOM active: posting consumes RM via{' '}
                <strong className="font-mono">Mvt 263</strong> &amp; posts FG via{' '}
                <strong className="font-mono">Mvt 131</strong> (Master BOM unchanged).
              </span>
            ) : canSyncMasterBom ? (
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={syncMasterBom}
                  onChange={(e) => setSyncMasterBom(e.target.checked)}
                  className="rounded border-slate-300 text-slate-900 focus:ring-0"
                />
                <span>Update Master BOM &amp; Materials List with physical per-unit changes</span>
              </label>
            ) : (
              <span className="text-[11px] text-slate-500 font-mono">
                Posting consumes RM from MPKP / UNRESTRICTED (Mvt 263) &amp; credits FG to MPKP / QUAL INS (Mvt 131)
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={hasBlocker}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-red-300 disabled:text-red-950/60 disabled:cursor-not-allowed rounded-md whitespace-nowrap transition-colors"
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>
                {negativeLineCount > 0
                  ? 'Blocked (Negative MPKP Stock)'
                  : 'Confirm & Post (131 / 263)'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
