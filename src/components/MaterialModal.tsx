import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, AlertCircle, AlertTriangle, Plus, Layers } from 'lucide-react';
import { BomItem, MaterialCategory, RawMaterial, UnitType } from '../types/inventory';
import { isFinishedGood } from '../utils/locations';
import {
  normalizeItemCode,
  normalizeItemDescription,
} from '../utils/materialMismatches';

interface MaterialModalProps {
  isOpen: boolean;
  editingMaterial: RawMaterial | null;
  existingSkus: string[];
  existingMaterials?: RawMaterial[];
  bomItems?: BomItem[];
  onSave: (
    payload: {
      sku: string;
      name: string;
      grade: string;
      materialCategory: MaterialCategory;
      currentStock: number;
      unit: UnitType;
      binLocation: string;
      qualityInspectionQty: number;
      blocLocQty: number;
      unitPrice: number;
      minReorderLevel?: number;
      hsnCode?: string;
      gstRate?: number;
    },
    overrideReason?: string,
    keepOpen?: boolean,
    bomQtyEdits?: Record<string, number>
  ) => void;
  onClose: () => void;
}

const UNITS: UnitType[] = ['Kg', 'Pcs', 'Nos', 'Sets'];

export const MaterialModal: React.FC<MaterialModalProps> = ({
  isOpen,
  editingMaterial,
  existingSkus,
  existingMaterials = [],
  bomItems = [],
  onSave,
  onClose,
}) => {
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [grade, setGrade] = useState('');
  const [materialCategory, setMaterialCategory] = useState<MaterialCategory>('RM');
  const [currentStock, setCurrentStock] = useState('0');
  const [unit, setUnit] = useState<UnitType>('Kg');
  const [binLocation, setBinLocation] = useState('');
  const [qualityInspectionQty, setQualityInspectionQty] = useState('0');
  const [blocLocQty, setBlocLocQty] = useState('0');
  const [unitPrice, setUnitPrice] = useState('0');
  const [minReorderLevel, setMinReorderLevel] = useState('');
  const [hsnCode, setHsnCode] = useState('');
  const [gstRate, setGstRate] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [bomQtyInputs, setBomQtyInputs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const skuInputRef = useRef<HTMLInputElement | null>(null);

  const linkedBomLines = useMemo(() => {
    if (!editingMaterial) return [];
    const targetSku = editingMaterial.sku.toUpperCase();
    return bomItems.filter(
      (b) =>
        b.rmMaterialId === editingMaterial.id ||
        b.fgMaterialId === editingMaterial.id ||
        b.rmCode.toUpperCase() === targetSku ||
        b.fgCode.toUpperCase() === targetSku
    );
  }, [editingMaterial, bomItems]);

  const liveMismatchWarnings = useMemo(() => {
    const cleanSku = normalizeItemCode(sku);
    const cleanDescNorm = normalizeItemDescription(name);
    const warnings: string[] = [];

    if (cleanDescNorm) {
      const sameDescOtherCodes = existingMaterials.filter(
        (m) =>
          m.id !== editingMaterial?.id &&
          normalizeItemCode(m.sku) !== cleanSku &&
          normalizeItemDescription(m.name) === cleanDescNorm
      );
      if (sameDescOtherCodes.length > 0) {
        const codesList = sameDescOtherCodes.map((m) => m.sku).join(', ');
        warnings.push(
          `Same Description · Different Code: "${name.trim()}" is already used by ${codesList}. Change the description or use the existing code.`
        );
      }
    }

    if (cleanSku && cleanDescNorm) {
      const differingBomDescriptions = new Set<string>();
      bomItems.forEach((b) => {
        if (
          normalizeItemCode(b.fgCode) === cleanSku &&
          normalizeItemDescription(b.fgDescription) !== cleanDescNorm
        ) {
          differingBomDescriptions.add(`BOM FG ${b.fgCode}: "${b.fgDescription}"`);
        }
        if (
          normalizeItemCode(b.rmCode) === cleanSku &&
          normalizeItemDescription(b.rmDescription) !== cleanDescNorm
        ) {
          differingBomDescriptions.add(`BOM RM ${b.rmCode}: "${b.rmDescription}"`);
        }
      });
      if (differingBomDescriptions.size > 0) {
        warnings.push(
          `BOM Description Differs for ${cleanSku} (${Array.from(differingBomDescriptions).slice(0, 2).join('; ')}) — saving will auto-sync BOM.`
        );
      }
    }

    return warnings;
  }, [sku, name, editingMaterial, existingMaterials, bomItems]);

  useEffect(() => {
    if (!isOpen) return;
    if (editingMaterial) {
      setSku(editingMaterial.sku);
      setName(editingMaterial.name);
      setGrade(editingMaterial.grade);
      setMaterialCategory(isFinishedGood(editingMaterial) ? 'FG' : 'RM');
      setCurrentStock(String(editingMaterial.currentStock));
      setUnit(editingMaterial.unit);
      setBinLocation(editingMaterial.binLocation);
      setQualityInspectionQty(String(editingMaterial.qualityInspectionQty || 0));
      setBlocLocQty(String(editingMaterial.blocLocQty || 0));
      setUnitPrice(String(editingMaterial.unitPrice));
      setMinReorderLevel(
        typeof editingMaterial.minReorderLevel === 'number' && editingMaterial.minReorderLevel > 0
          ? String(editingMaterial.minReorderLevel)
          : ''
      );
      setHsnCode(editingMaterial.hsnCode || '');
      setGstRate(
        typeof editingMaterial.gstRate === 'number' ? String(editingMaterial.gstRate) : ''
      );
      setOverrideReason('');
      const initialBomMap: Record<string, string> = {};
      linkedBomLines.forEach((b) => {
        initialBomMap[b.id] = String(b.qtyPerUnit);
      });
      setBomQtyInputs(initialBomMap);
    } else {
      setSku('');
      setName('');
      setGrade('');
      setMaterialCategory('RM');
      setCurrentStock('0');
      setUnit('Kg');
      setBinLocation('Store Main');
      setQualityInspectionQty('0');
      setBlocLocQty('0');
      setUnitPrice('0');
      setMinReorderLevel('');
      setHsnCode('');
      setGstRate('');
      setOverrideReason('');
      setBomQtyInputs({});
    }
    setError(null);
  }, [editingMaterial, isOpen, linkedBomLines]);

  if (!isOpen) return null;

  const parsedStock = Number(currentStock);
  const stockChanged =
    editingMaterial !== null &&
    !Number.isNaN(parsedStock) &&
    parsedStock !== editingMaterial.currentStock;

  const saveCurrentForm = (keepOpen: boolean) => {
    const cleanSku = sku.trim().toUpperCase();
    const cleanName = name.trim();
    const cleanBin = binLocation.trim() || 'Store Main';
    const qiVal = Number(qualityInspectionQty);
    const blocVal = Number(blocLocQty);
    const priceVal = Number(unitPrice);

    if (!cleanSku || !cleanName) {
      setError('Material Code and Description are required.');
      return;
    }

    const skuConflict = existingSkus.some(
      (s) => s.toUpperCase() === cleanSku && (!editingMaterial || editingMaterial.sku.toUpperCase() !== cleanSku)
    );
    if (skuConflict) {
      setError(`Material Code "${cleanSku}" already exists in the master catalog.`);
      return;
    }

    if (Number.isNaN(parsedStock) || parsedStock < 0) {
      setError('Stock quantity must be zero or a positive number.');
      return;
    }
    if (Number.isNaN(qiVal) || qiVal < 0) {
      setError('Quality Inspection quantity must be zero or a positive number.');
      return;
    }
    if (Number.isNaN(blocVal) || blocVal < 0) {
      setError('Bloc Loc (rejected) quantity must be zero or a positive number.');
      return;
    }
    if (Number.isNaN(priceVal) || priceVal < 0) {
      setError('Unit price must be zero or a positive number.');
      return;
    }
    if (stockChanged && overrideReason.trim().length < 5) {
      setError('Admin stock quantity overrides require an audit reason (minimum 5 characters).');
      return;
    }

    const parsedGst = gstRate.trim() === '' ? undefined : Number(gstRate);
    if (parsedGst !== undefined && (Number.isNaN(parsedGst) || parsedGst < 0 || parsedGst > 100)) {
      setError('GST Rate must be between 0 and 100%.');
      return;
    }

    const parsedMsl = minReorderLevel.trim() === '' ? undefined : Number(minReorderLevel);
    if (parsedMsl !== undefined && (Number.isNaN(parsedMsl) || parsedMsl < 0)) {
      setError('MSL (Minimum Stock Level) must be zero or a positive number.');
      return;
    }
    const normalizedMsl =
      parsedMsl !== undefined && parsedMsl > 0 ? Number(parsedMsl.toFixed(2)) : undefined;

    const parsedBomEdits: Record<string, number> = {};
    for (const line of linkedBomLines) {
      const raw = bomQtyInputs[line.id];
      if (raw !== undefined) {
        const val = Number(raw);
        if (!Number.isFinite(val) || val <= 0) {
          setError(`BOM consumption qty for ${line.fgCode} / ${line.rmCode} must be greater than zero.`);
          return;
        }
        if (val !== line.qtyPerUnit) {
          parsedBomEdits[line.id] = Number(val.toFixed(4));
        }
      }
    }

    setError(null);
    onSave(
      {
        sku: cleanSku,
        name: cleanName,
        grade: grade.trim(),
        materialCategory,
        currentStock: parsedStock,
        unit,
        binLocation: cleanBin,
        qualityInspectionQty: qiVal,
        blocLocQty: blocVal,
        unitPrice: priceVal,
        minReorderLevel: normalizedMsl,
        hsnCode: hsnCode.trim() || undefined,
        gstRate: parsedGst,
      },
      stockChanged ? overrideReason.trim() : undefined,
      keepOpen,
      Object.keys(parsedBomEdits).length > 0 ? parsedBomEdits : undefined
    );

    if (keepOpen && !editingMaterial) {
      setSku('');
      setName('');
      setGrade('');
      setCurrentStock('0');
      setQualityInspectionQty('0');
      setBlocLocQty('0');
      setUnitPrice('0');
      setMinReorderLevel('');
      setHsnCode('');
      setGstRate('');
      setTimeout(() => skuInputRef.current?.focus(), 0);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveCurrentForm(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="material-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full p-6 shadow-xl my-8">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 id="material-modal-title" className="text-lg font-semibold text-slate-900">
              {editingMaterial ? 'Edit Master Item & Admin Stock Override' : 'Add Raw Material to Master'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {editingMaterial
                ? `Updating ${editingMaterial.sku} · Direct stock changes automatically create an OVERRIDE audit entry.`
                : 'Register a new approved cookware raw material into store control.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2.5 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Material Code</label>
              <input
                ref={skuInputRef}
                type="text"
                value={sku}
                onChange={(e) => {
                  const val = e.target.value;
                  setSku(val);
                  if (!editingMaterial && val.trim().toUpperCase().startsWith('FG')) {
                    setMaterialCategory('FG');
                  }
                }}
                placeholder="RM-ALU-3003-40 or FG-PC-5L"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Material Type</label>
              <select
                value={materialCategory}
                onChange={(e) => setMaterialCategory(e.target.value as MaterialCategory)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-red-600"
              >
                <option value="RM">RM · Raw Material (MPKS / MPKP)</option>
                <option value="FG">FG · Finished Good (MPKP / MPKW)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Aluminium Circle Extra Thick (4.0mm)"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                required
              />
            </div>
          </div>

          {liveMismatchWarnings.length > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-300 rounded-md flex items-start gap-2.5 text-xs text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                {liveMismatchWarnings.map((w, idx) => (
                  <div key={idx}>{w}</div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {editingMaterial ? 'Override Stock Qty' : 'Opening Stock Qty'}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={currentStock}
                onChange={(e) => setCurrentStock(e.target.value)}
                className={`w-full px-3 py-2 text-sm font-mono tabular-nums border rounded-md focus:outline-none focus:border-red-600 ${
                  stockChanged ? 'border-amber-500 bg-amber-50/40' : 'border-slate-300'
                }`}
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Unit of Measure</label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value as UnitType)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-red-600"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                MSL · Minimum Stock ({unit}, Optional)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={minReorderLevel}
                onChange={(e) => setMinReorderLevel(e.target.value)}
                placeholder="Optional (leave blank)"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
              />
              <div className="mt-1 text-[10px] text-slate-500">
                {materialCategory === 'FG'
                  ? 'FG MSL tracks MPKW · Warehouse stock'
                  : 'RM MSL tracks MPKS · Store stock'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Quality Inspection Qty ({unit})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={qualityInspectionQty}
                onChange={(e) => setQualityInspectionQty(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Bloc Loc (Rejected Qty · {unit})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={blocLocQty}
                onChange={(e) => setBlocLocQty(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Unit Cost Valuation (INR / {unit})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                HSN / SAC Code (Optional)
              </label>
              <input
                type="text"
                value={hsnCode}
                onChange={(e) => setHsnCode(e.target.value)}
                placeholder="e.g., 73211110"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                SKU GST Rate % (Optional)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                max="100"
                value={gstRate}
                onChange={(e) => setGstRate(e.target.value)}
                placeholder="e.g., 5, 12, 18"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
              />
            </div>
          </div>

          {editingMaterial && linkedBomLines.length > 0 && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Layers className="w-3.5 h-3.5 text-indigo-700" />
                  <span>Linked BOM Consumption ({linkedBomLines.length}) — Auto-syncs to Bill of Material</span>
                </span>
              </div>
              <div className="max-h-36 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded bg-white">
                {linkedBomLines.map((line) => {
                  const isFgTarget = line.fgMaterialId === editingMaterial.id || line.fgCode.toUpperCase() === editingMaterial.sku.toUpperCase();
                  return (
                    <div
                      key={line.id}
                      className="px-2.5 py-1.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono font-semibold text-slate-900">
                          {isFgTarget ? line.rmCode : line.fgCode}
                        </span>{' '}
                        <span className="text-slate-600">
                          {isFgTarget ? line.rmDescription : line.fgDescription}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="number"
                          step="0.0001"
                          min="0.0001"
                          value={bomQtyInputs[line.id] ?? String(line.qtyPerUnit)}
                          onChange={(e) =>
                            setBomQtyInputs((prev) => ({
                              ...prev,
                              [line.id]: e.target.value,
                            }))
                          }
                          aria-label={`BOM qty for ${line.fgCode} ${line.rmCode}`}
                          className="w-24 px-2 py-1 text-xs font-mono text-right tabular-nums border border-slate-300 rounded focus:outline-none focus:border-red-600"
                        />
                        <span className="font-mono text-[11px] text-slate-500 w-9">
                          {isFgTarget ? line.uom : unit}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {stockChanged && editingMaterial && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-md space-y-2">
              <div className="text-xs font-semibold text-amber-900">
                Stock Quantity Override Detected ({editingMaterial.currentStock} {editingMaterial.unit} →{' '}
                {Number.isNaN(parsedStock) ? 0 : parsedStock} {unit})
              </div>
              <input
                type="text"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Mandatory audit reason (e.g., Physical cycle count reconciliation)"
                className="w-full px-3 py-2 text-sm bg-white border border-amber-300 rounded-md focus:outline-none focus:border-amber-600"
                required
              />
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            {!editingMaterial && (
              <button
                type="button"
                onClick={() => saveCurrentForm(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-red-800 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Save &amp; Add Another</span>
              </button>
            )}
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-red-700 rounded-md hover:bg-red-800 transition-colors whitespace-nowrap"
            >
              {editingMaterial ? 'Save Master Changes' : 'Create Material'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
