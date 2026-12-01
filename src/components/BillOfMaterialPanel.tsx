import React, { useDeferredValue, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  Layers,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { BomItem, MaterialCategory, RawMaterial, Role, UnitType } from '../types/inventory';
import { hasRoleOrAdmin, resolveRoles } from '../utils/accessControl';
import { isFinishedGood } from '../utils/locations';
import {
  ImportMismatchSummary,
  detectExcelImportMismatches,
} from '../utils/materialMismatches';
import { exportBomExcel, formatNumber } from '../utils/storage';
import { MaterialMismatchBanner } from './MaterialMismatchBanner';
import { MaterialSearchSelect } from './MaterialSearchSelect';
import { PaginationBar } from './PaginationBar';

export interface SaveBomItemPayload {
  id?: string;
  fgMaterialId?: string;
  fgCode: string;
  fgDescription: string;
  rmMaterialId?: string;
  rmCode: string;
  rmDescription: string;
  qtyPerUnit: number;
  uom: UnitType;
}

export interface ImportedBomRowInput {
  fgCode: string;
  fgDescription: string;
  rmCode: string;
  rmDescription: string;
  qtyPerUnit: number;
  uom: UnitType;
}

export interface UpdateBomDescriptionPayload {
  targetType: 'FG' | 'RM';
  code: string;
  materialId?: string;
  newDescription: string;
}

interface BillOfMaterialPanelProps {
  role: Role;
  roles?: Role[];
  materials: RawMaterial[];
  bomItems: BomItem[];
  onSaveBomItem: (payload: SaveBomItemPayload) => { ok: boolean; error?: string };
  onUpdateBomDescription?: (payload: UpdateBomDescriptionPayload) => {
    ok: boolean;
    error?: string;
  };
  onDeleteBomItem: (bomId: string) => void;
  onBulkImportBom: (
    rows: ImportedBomRowInput[],
    file: File
  ) => Promise<{ ok: boolean; error?: string; added?: number; updated?: number; materialsSynced?: number }>;
  onEditMaterial?: (material: RawMaterial) => void;
  onSyncMasterDescToBom?: (code: string) => void;
}

const VALID_UNITS: UnitType[] = ['Kg', 'Pcs', 'Nos', 'Sets'];

function normalizeHeaderKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normalizeUnitValue(raw: unknown): UnitType {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'kg' || s === 'kgs' || s === 'kilogram') return 'Kg';
  if (s === 'nos' || s === 'no' || s === 'number') return 'Nos';
  if (s === 'set' || s === 'sets') return 'Sets';
  return 'Pcs';
}

export const BillOfMaterialPanel: React.FC<BillOfMaterialPanelProps> = ({
  role,
  roles,
  materials,
  bomItems,
  onSaveBomItem,
  onUpdateBomDescription,
  onDeleteBomItem,
  onBulkImportBom,
  onEditMaterial,
  onSyncMasterDescToBom,
}) => {
  const userRoles = resolveRoles(role, roles);
  const isAdmin = userRoles.includes('admin');
  const canEdit = hasRoleOrAdmin(userRoles, 'planning');

  const fgMaterials = useMemo(
    () => materials.filter((m) => isFinishedGood(m)),
    [materials]
  );
  const rmMaterials = useMemo(
    () => materials.filter((m) => !isFinishedGood(m)),
    [materials]
  );

  const materialById = useMemo(
    () => new Map(materials.map((m) => [m.id, m])),
    [materials]
  );

  const [selectedFgFilter, setSelectedFgFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearch = useDeferredValue(searchQuery);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);

  // Add / Edit Form State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [fgMaterialId, setFgMaterialId] = useState('');
  const [customFgMode, setCustomFgMode] = useState(false);
  const [customFgCode, setCustomFgCode] = useState('');
  const [customFgDesc, setCustomFgDesc] = useState('');

  const [rmMaterialId, setRmMaterialId] = useState('');
  const [customRmMode, setCustomRmMode] = useState(false);
  const [customRmCode, setCustomRmCode] = useState('');
  const [customRmDesc, setCustomRmDesc] = useState('');

  const [qtyPerUnit, setQtyPerUnit] = useState('');
  const [uom, setUom] = useState<UnitType>('Kg');
  const [formError, setFormError] = useState<string | null>(null);
  const [importFeedback, setImportFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [importMismatchWarning, setImportMismatchWarning] =
    useState<ImportMismatchSummary | null>(null);

  // Inline description editing state inside Master BOM Table (Admin only)
  const [inlineDescEdit, setInlineDescEdit] = useState<{
    bomId: string;
    field: 'FG' | 'RM';
    code: string;
    materialId?: string;
    value: string;
  } | null>(null);
  const [inlineDescError, setInlineDescError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const fgSummaryList = useMemo(() => {
    const map = new Map<
      string,
      { fgCode: string; fgDescription: string; lineCount: number }
    >();
    bomItems.forEach((b) => {
      const existing = map.get(b.fgCode);
      if (existing) {
        existing.lineCount += 1;
      } else {
        map.set(b.fgCode, {
          fgCode: b.fgCode,
          fgDescription: b.fgDescription,
          lineCount: 1,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.fgCode.localeCompare(b.fgCode));
  }, [bomItems]);

  const kpis = useMemo(() => {
    const uniqueFgs = new Set(bomItems.map((b) => b.fgCode));
    const uniqueRms = new Set(bomItems.map((b) => b.rmCode));
    return {
      fgRecipes: uniqueFgs.size,
      totalLines: bomItems.length,
      uniqueRms: uniqueRms.size,
    };
  }, [bomItems]);

  const filteredBomItems = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return bomItems.filter((item) => {
      if (selectedFgFilter !== 'ALL' && item.fgCode !== selectedFgFilter) return false;
      if (!q) return true;
      return (
        item.fgCode.toLowerCase().includes(q) ||
        item.fgDescription.toLowerCase().includes(q) ||
        item.rmCode.toLowerCase().includes(q) ||
        item.rmDescription.toLowerCase().includes(q) ||
        item.uom.toLowerCase().includes(q)
      );
    });
  }, [bomItems, selectedFgFilter, deferredSearch]);

  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredBomItems.slice(start, start + pageSize);
  }, [filteredBomItems, currentPage, pageSize]);

  const resetForm = (keepFg = false) => {
    setEditingId(null);
    if (!keepFg) {
      setFgMaterialId('');
      setCustomFgMode(false);
      setCustomFgCode('');
      setCustomFgDesc('');
    }
    setRmMaterialId('');
    setCustomRmMode(false);
    setCustomRmCode('');
    setCustomRmDesc('');
    setQtyPerUnit('');
    setUom('Kg');
    setFormError(null);
  };

  const handleSelectFgFromMaster = (id: string) => {
    setFgMaterialId(id);
    const mat = materialById.get(id);
    if (mat) {
      setCustomFgDesc(mat.name);
    }
  };

  const handleSelectRmFromMaster = (id: string) => {
    setRmMaterialId(id);
    const mat = materialById.get(id);
    if (mat) {
      setUom(mat.unit);
      setCustomRmDesc(mat.name);
    }
  };

  const handleStartEdit = (item: BomItem) => {
    setEditingId(item.id);
    const fgMat =
      materialById.get(item.fgMaterialId) ||
      materials.find((m) => m.sku.toUpperCase() === item.fgCode.toUpperCase());
    if (fgMat) {
      setCustomFgMode(false);
      setFgMaterialId(fgMat.id);
      setCustomFgCode(fgMat.sku);
      setCustomFgDesc(item.fgDescription || fgMat.name);
    } else {
      setCustomFgMode(true);
      setFgMaterialId('');
      setCustomFgCode(item.fgCode);
      setCustomFgDesc(item.fgDescription);
    }

    const rmMat =
      materialById.get(item.rmMaterialId) ||
      materials.find((m) => m.sku.toUpperCase() === item.rmCode.toUpperCase());
    if (rmMat) {
      setCustomRmMode(false);
      setRmMaterialId(rmMat.id);
      setCustomRmCode(rmMat.sku);
      setCustomRmDesc(item.rmDescription || rmMat.name);
    } else {
      setCustomRmMode(true);
      setRmMaterialId('');
      setCustomRmCode(item.rmCode);
      setCustomRmDesc(item.rmDescription);
    }

    setQtyPerUnit(String(item.qtyPerUnit));
    setUom(item.uom);
    setFormError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    let resolvedFgId: string | undefined;
    let resolvedFgCode = '';
    let resolvedFgDesc = '';

    if (customFgMode) {
      resolvedFgCode = customFgCode.trim().toUpperCase();
      resolvedFgDesc = customFgDesc.trim();
      if (!resolvedFgCode || !resolvedFgDesc) {
        setFormError('Enter both FG_Code and FG_Description.');
        return;
      }
    } else {
      const fgMat = materialById.get(fgMaterialId);
      if (!fgMat) {
        setFormError('Select a Finished Good (FG_Code / FG_Description).');
        return;
      }
      resolvedFgId = fgMat.id;
      resolvedFgCode = fgMat.sku;
      resolvedFgDesc =
        isAdmin && customFgDesc.trim() ? customFgDesc.trim() : fgMat.name;
    }

    let resolvedRmId: string | undefined;
    let resolvedRmCode = '';
    let resolvedRmDesc = '';

    if (customRmMode) {
      resolvedRmCode = customRmCode.trim().toUpperCase();
      resolvedRmDesc = customRmDesc.trim();
      if (!resolvedRmCode || !resolvedRmDesc) {
        setFormError('Enter both RM_Code and RM_Description.');
        return;
      }
    } else {
      const rmMat = materialById.get(rmMaterialId);
      if (!rmMat) {
        setFormError('Select a Raw Material (RM_Code / RM_Description).');
        return;
      }
      resolvedRmId = rmMat.id;
      resolvedRmCode = rmMat.sku;
      resolvedRmDesc =
        isAdmin && customRmDesc.trim() ? customRmDesc.trim() : rmMat.name;
    }

    const parsedQty = Number(qtyPerUnit);
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setFormError('Consumption Qty per unit must be greater than zero.');
      return;
    }

    const res = onSaveBomItem({
      id: editingId || undefined,
      fgMaterialId: resolvedFgId,
      fgCode: resolvedFgCode,
      fgDescription: resolvedFgDesc,
      rmMaterialId: resolvedRmId,
      rmCode: resolvedRmCode,
      rmDescription: resolvedRmDesc,
      qtyPerUnit: Number(parsedQty.toFixed(4)),
      uom,
    });

    if (!res.ok) {
      setFormError(res.error || 'Unable to save BOM item.');
      return;
    }

    resetForm(!editingId);
  };

  const handleSaveInlineDescription = () => {
    if (!inlineDescEdit || !onUpdateBomDescription) return;
    const clean = inlineDescEdit.value.trim();
    if (!clean) {
      setInlineDescError('Description cannot be empty.');
      return;
    }
    const res = onUpdateBomDescription({
      targetType: inlineDescEdit.field,
      code: inlineDescEdit.code,
      materialId: inlineDescEdit.materialId,
      newDescription: clean,
    });
    if (!res.ok) {
      setInlineDescError(res.error || 'Failed to update description.');
      return;
    }
    setInlineDescEdit(null);
    setInlineDescError(null);
  };

  const handleEditBomCodeFromBanner = (target: {
    code: string;
    description: string;
    category: MaterialCategory;
    materialId?: string;
  }) => {
    const cleanCode = target.code.trim().toUpperCase();
    const matchingRow = bomItems.find((b) =>
      target.category === 'FG'
        ? b.fgCode.toUpperCase() === cleanCode
        : b.rmCode.toUpperCase() === cleanCode
    );
    if (matchingRow) {
      setSelectedFgFilter('ALL');
      setSearchQuery(cleanCode);
      setInlineDescError(null);
      setInlineDescEdit({
        bomId: matchingRow.id,
        field: target.category === 'FG' ? 'FG' : 'RM',
        code: cleanCode,
        materialId:
          target.category === 'FG' ? matchingRow.fgMaterialId : matchingRow.rmMaterialId,
        value: target.description,
      });
    }
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFeedback(null);
    setImportMismatchWarning(null);

    try {
      if (file.size > 10 * 1024 * 1024) {
        setImportFeedback({ kind: 'error', text: 'BOM workbooks must be 10 MB or smaller.' });
        return;
      }
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      if (!firstSheet) {
        setImportFeedback({ kind: 'error', text: 'Workbook has no sheets.' });
        return;
      }

      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, {
        defval: '',
      });
      if (rawRows.length === 0) {
        setImportFeedback({ kind: 'error', text: 'Uploaded Excel sheet is empty.' });
        return;
      }

      const parsedRows: ImportedBomRowInput[] = [];
      for (let i = 0; i < rawRows.length; i += 1) {
        const raw = rawRows[i];
        const norm: Record<string, unknown> = {};
        Object.keys(raw).forEach((k) => {
          norm[normalizeHeaderKey(k)] = raw[k];
        });

        const fgCode = String(norm.fgcode ?? norm.fg ?? '').trim().toUpperCase();
        const fgDescription = String(
          norm.fgdescription ?? norm.fgdesc ?? norm.fgname ?? ''
        ).trim();
        const rmCode = String(norm.rmcode ?? norm.rm ?? '').trim().toUpperCase();
        const rmDescription = String(
          norm.rmdescription ?? norm.rmdesc ?? norm.rmname ?? ''
        ).trim();
        const qtyRaw = Number(norm.qty ?? norm.quantity ?? norm.consumption ?? 0);
        const uomVal = normalizeUnitValue(norm.uom ?? norm.unit ?? 'Pcs');

        if (!fgCode || !rmCode || !Number.isFinite(qtyRaw) || qtyRaw <= 0) {
          continue;
        }

        parsedRows.push({
          fgCode,
          fgDescription: fgDescription || fgCode,
          rmCode,
          rmDescription: rmDescription || rmCode,
          qtyPerUnit: Number(qtyRaw.toFixed(4)),
          uom: uomVal,
        });
      }

      if (parsedRows.length === 0) {
        setImportFeedback({
          kind: 'error',
          text: 'No valid BOM rows found. Expected columns: FG_Code, FG_Description, RM_Code, RM_Description, Qty, UOM.',
        });
        return;
      }

      const mismatchCheck = detectExcelImportMismatches(
        parsedRows.flatMap((r) => [
          { code: r.fgCode, description: r.fgDescription },
          { code: r.rmCode, description: r.rmDescription },
        ]),
        materials
      );
      if (
        mismatchCheck.sameCodeDiffDesc.length > 0 ||
        mismatchCheck.sameDescDiffCode.length > 0
      ) {
        setImportMismatchWarning(mismatchCheck);
      }

      const res = await onBulkImportBom(parsedRows, file);
      if (!res.ok) {
        setImportFeedback({ kind: 'error', text: res.error || 'Failed to import BOM Excel.' });
      } else {
        setImportFeedback({
          kind: 'success',
          text: `Archived workbook and imported ${parsedRows.length} BOM row(s) (${res.added || 0} added, ${res.updated || 0} updated${
            res.materialsSynced ? `, ${res.materialsSynced} material(s) synced to Materials List` : ''
          }).`,
        });
      }
    } catch {
      setImportFeedback({
        kind: 'error',
        text: 'Unable to parse Excel file. Upload a valid .xlsx or .xls BOM file.',
      });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between gap-2">
          <div>
            <div className="text-[11px] font-medium text-slate-500">FG Products with BOM</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
              {kpis.fgRecipes}
            </div>
          </div>
          <span className="text-[11px] font-mono text-indigo-700">Active Recipes</span>
        </div>

        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between gap-2">
          <div>
            <div className="text-[11px] font-medium text-slate-500">Total BOM Component Lines</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
              {kpis.totalLines}
            </div>
          </div>
          <span className="text-[11px] font-mono text-slate-500">FG ↔ RM Links</span>
        </div>

        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between gap-2">
          <div>
            <div className="text-[11px] font-medium text-slate-500">Unique RMs Consumed</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-emerald-700">
              {kpis.uniqueRms}
            </div>
          </div>
          <span className="text-[11px] font-mono text-slate-500">Auto-synced w/ Catalog</span>
        </div>
      </div>

      {/* Live Admin Mismatch Alert Banner */}
      <MaterialMismatchBanner
        materials={materials}
        bomItems={bomItems}
        isAdmin={isAdmin}
        onEditMaterial={onEditMaterial}
        onSyncMasterDescToBom={onSyncMasterDescToBom}
        onEditBomCodeDescription={
          isAdmin && onUpdateBomDescription ? handleEditBomCodeFromBanner : undefined
        }
      />

      {importFeedback && (
        <div
          className={`px-3.5 py-2.5 rounded-md border flex items-center justify-between gap-2 text-xs ${
            importFeedback.kind === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {importFeedback.kind === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
            )}
            <span>{importFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setImportFeedback(null)}
            className="text-slate-500 hover:text-slate-800"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {importMismatchWarning &&
        (importMismatchWarning.sameCodeDiffDesc.length > 0 ||
          importMismatchWarning.sameDescDiffCode.length > 0) && (
          <div className="px-3.5 py-3 rounded-md border border-amber-300 bg-amber-50 text-xs text-amber-950 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>BOM Excel Import Mismatches Detected — Review &amp; Change Accordingly</span>
              </div>
              <button
                type="button"
                onClick={() => setImportMismatchWarning(null)}
                className="text-amber-800 hover:text-amber-950"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {importMismatchWarning.sameCodeDiffDesc.length > 0 && (
              <div>
                <span className="font-semibold text-red-800">Same Code · Diff Description:</span>{' '}
                {importMismatchWarning.sameCodeDiffDesc.slice(0, 4).join(' | ')}
                {importMismatchWarning.sameCodeDiffDesc.length > 4
                  ? ` (+${importMismatchWarning.sameCodeDiffDesc.length - 4} more)`
                  : ''}
              </div>
            )}
            {importMismatchWarning.sameDescDiffCode.length > 0 && (
              <div>
                <span className="font-semibold text-amber-900">Same Description · Diff Code:</span>{' '}
                {importMismatchWarning.sameDescDiffCode.slice(0, 4).join(' | ')}
                {importMismatchWarning.sameDescDiffCode.length > 4
                  ? ` (+${importMismatchWarning.sameDescDiffCode.length - 4} more)`
                  : ''}
              </div>
            )}
          </div>
        )}

      {/* Add / Edit BOM Entry Form */}
      {canEdit && (
        <div className="bg-white border border-slate-200 rounded-md">
          <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-slate-700 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900">
                {editingId ? 'Edit Bill of Material Line' : 'Add Bill of Material Component'}
              </h2>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-500">
              <span>
                {isAdmin
                  ? 'Admin can change FG/RM descriptions · Syncs to Materials List & all BOM rows'
                  : 'Updates automatically reflect in CO11N & Materials List'}
              </span>
            </div>
          </div>

          <form onSubmit={handleSubmitForm} className="p-4 space-y-3">
            {formError && (
              <div className="px-3 py-2 bg-red-50 border border-red-200 rounded text-xs text-red-800">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
              {/* FG Code + Description Split */}
              <div className="lg:col-span-5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-medium text-slate-600">
                    Finished Good (FG_Code &amp; FG_Description){' '}
                    <span className="text-red-600">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomFgMode((v) => !v);
                      setFgMaterialId('');
                      setCustomFgCode('');
                      setCustomFgDesc('');
                    }}
                    className="text-[11px] font-medium text-red-700 hover:underline whitespace-nowrap"
                  >
                    {customFgMode ? 'Pick from Master' : '+ New FG Code'}
                  </button>
                </div>
                {customFgMode ? (
                  <div className="grid grid-cols-[120px_1fr] gap-2">
                    <input
                      type="text"
                      value={customFgCode}
                      onChange={(e) => setCustomFgCode(e.target.value)}
                      placeholder="FG_Code (e.g. 10402)"
                      className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                      required
                    />
                    <input
                      type="text"
                      value={customFgDesc}
                      onChange={(e) => setCustomFgDesc(e.target.value)}
                      placeholder="FG_Description"
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                      required
                    />
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-[130px_1fr] gap-2">
                      <MaterialSearchSelect
                        materials={fgMaterials}
                        value={fgMaterialId}
                        onChange={handleSelectFgFromMaster}
                        field="sku"
                        compact
                        placeholder="FG_Code..."
                      />
                      <MaterialSearchSelect
                        materials={fgMaterials}
                        value={fgMaterialId}
                        onChange={handleSelectFgFromMaster}
                        field="name"
                        compact
                        placeholder="FG_Description..."
                      />
                    </div>
                    {isAdmin && fgMaterialId && (
                      <input
                        type="text"
                        value={customFgDesc}
                        onChange={(e) => setCustomFgDesc(e.target.value)}
                        placeholder="Admin: Edit FG_Description..."
                        aria-label="Edit FG Description"
                        className="w-full px-2.5 py-1 text-xs border border-red-200 bg-red-50/40 rounded-md focus:outline-none focus:border-red-600 focus:bg-white"
                      />
                    )}
                  </div>
                )}
              </div>

              {/* RM Code + Description Split */}
              <div className="lg:col-span-5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-medium text-slate-600">
                    Raw Material (RM_Code &amp; RM_Description){' '}
                    <span className="text-red-600">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomRmMode((v) => !v);
                      setRmMaterialId('');
                      setCustomRmCode('');
                      setCustomRmDesc('');
                    }}
                    className="text-[11px] font-medium text-red-700 hover:underline whitespace-nowrap"
                  >
                    {customRmMode ? 'Pick from Master' : '+ New RM Code'}
                  </button>
                </div>
                {customRmMode ? (
                  <div className="grid grid-cols-[120px_1fr] gap-2">
                    <input
                      type="text"
                      value={customRmCode}
                      onChange={(e) => setCustomRmCode(e.target.value)}
                      placeholder="RM_Code (e.g. SC330)"
                      className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                      required
                    />
                    <input
                      type="text"
                      value={customRmDesc}
                      onChange={(e) => setCustomRmDesc(e.target.value)}
                      placeholder="RM_Description"
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                      required
                    />
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-[130px_1fr] gap-2">
                      <MaterialSearchSelect
                        materials={rmMaterials}
                        value={rmMaterialId}
                        onChange={handleSelectRmFromMaster}
                        field="sku"
                        compact
                        placeholder="RM_Code..."
                      />
                      <MaterialSearchSelect
                        materials={rmMaterials}
                        value={rmMaterialId}
                        onChange={handleSelectRmFromMaster}
                        field="name"
                        compact
                        placeholder="RM_Description..."
                      />
                    </div>
                    {isAdmin && rmMaterialId && (
                      <input
                        type="text"
                        value={customRmDesc}
                        onChange={(e) => setCustomRmDesc(e.target.value)}
                        placeholder="Admin: Edit RM_Description..."
                        aria-label="Edit RM Description"
                        className="w-full px-2.5 py-1 text-xs border border-red-200 bg-red-50/40 rounded-md focus:outline-none focus:border-red-600 focus:bg-white"
                      />
                    )}
                  </div>
                )}
              </div>

              {/* Qty & UOM */}
              <div className="lg:col-span-2 grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Qty / Unit <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    min="0.0001"
                    value={qtyPerUnit}
                    onChange={(e) => setQtyPerUnit(e.target.value)}
                    placeholder="0.418"
                    className="w-full px-2.5 py-1 text-xs font-mono text-right tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    UOM <span className="text-red-600">*</span>
                  </label>
                  <select
                    value={uom}
                    onChange={(e) => setUom(e.target.value as UnitType)}
                    className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded-md bg-white focus:outline-none focus:border-red-600"
                  >
                    {VALID_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {editingId && (
                <button
                  type="button"
                  onClick={() => resetForm(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md whitespace-nowrap"
                >
                  Cancel Edit
                </button>
              )}
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{editingId ? 'Update BOM Line' : 'Add to BOM'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* BOM Master Table matching exact Excel format */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search FG_Code, RM_Code, description..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
              />
            </div>

            <select
              value={selectedFgFilter}
              onChange={(e) => {
                setSelectedFgFilter(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter by Finished Good"
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-red-600 max-w-xs"
            >
              <option value="ALL">All FG SKUs ({bomItems.length} lines)</option>
              {fgSummaryList.map((fg) => (
                <option key={fg.fgCode} value={fg.fgCode}>
                  {fg.fgCode} · {fg.fgDescription} ({fg.lineCount})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canEdit && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={handleExcelUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import BOM Excel</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => exportBomExcel(filteredBomItems)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Excel</span>
            </button>
          </div>
        </div>

        {inlineDescError && (
          <div className="px-4 py-2 bg-red-50 border-b border-red-200 text-xs text-red-800 flex items-center justify-between">
            <span>{inlineDescError}</span>
            <button
              type="button"
              onClick={() => setInlineDescError(null)}
              className="text-red-700 hover:text-red-900"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-800 text-white text-xs font-semibold border-b border-slate-700">
                <th className="py-2.5 px-3 whitespace-nowrap border-r border-slate-700">
                  FG_Code
                </th>
                <th className="py-2.5 px-3 border-r border-slate-700">FG_Description</th>
                <th className="py-2.5 px-3 whitespace-nowrap border-r border-slate-700">
                  RM_Code
                </th>
                <th className="py-2.5 px-3 border-r border-slate-700">RM_Description</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap border-r border-slate-700">
                  Qty
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap border-r border-slate-700">UOM</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap border-r border-slate-700">
                  MPKP / MPKS Stock
                </th>
                {canEdit && (
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filteredBomItems.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 8 : 7} className="py-10 px-4 text-center text-slate-500">
                    <FileSpreadsheet className="w-6 h-6 mx-auto text-slate-300 mb-1.5" />
                    <div className="font-medium text-slate-700">No BOM entries found</div>
                    <div className="text-[11px] mt-0.5">
                      Add a component above or import a BOM Excel file (FG_Code, FG_Description,
                      RM_Code, RM_Description, Qty, UOM).
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedItems.map((item) => {
                  const rmMat = materialById.get(item.rmMaterialId);
                  const mpkpQty = rmMat?.mpkpUnrestrictedQty || 0;
                  const mpksQty = rmMat?.currentStock || 0;

                  const editingFgInline =
                    inlineDescEdit?.bomId === item.id && inlineDescEdit.field === 'FG';
                  const editingRmInline =
                    inlineDescEdit?.bomId === item.id && inlineDescEdit.field === 'RM';

                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        editingId === item.id ? 'bg-red-50/50' : ''
                      }`}
                    >
                      <td className="py-2 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap border-r border-slate-100">
                        {item.fgCode}
                      </td>
                      <td className="py-2 px-3 text-slate-800 border-r border-slate-100 min-w-[210px]">
                        {editingFgInline ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={inlineDescEdit.value}
                              onChange={(e) =>
                                setInlineDescEdit({
                                  ...inlineDescEdit,
                                  value: e.target.value,
                                })
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveInlineDescription();
                                } else if (e.key === 'Escape') {
                                  setInlineDescEdit(null);
                                  setInlineDescError(null);
                                }
                              }}
                              aria-label={`Edit description for ${item.fgCode}`}
                              className="flex-1 min-w-[140px] px-2 py-1 text-xs border border-red-500 rounded bg-white focus:outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={handleSaveInlineDescription}
                              title="Save FG Description"
                              className="p-1 text-emerald-700 hover:bg-emerald-50 rounded"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setInlineDescEdit(null);
                                setInlineDescError(null);
                              }}
                              title="Cancel"
                              className="p-1 text-slate-500 hover:bg-slate-100 rounded"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2 group">
                            <span>{item.fgDescription}</span>
                            {isAdmin && onUpdateBomDescription && (
                              <button
                                type="button"
                                onClick={() => {
                                  setInlineDescError(null);
                                  setInlineDescEdit({
                                    bomId: item.id,
                                    field: 'FG',
                                    code: item.fgCode,
                                    materialId: item.fgMaterialId,
                                    value: item.fgDescription,
                                  });
                                }}
                                title="Admin: Change FG Description across Master BOM & Catalog"
                                className="p-1 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded shrink-0"
                              >
                                <Edit3 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3 font-mono font-semibold text-red-800 whitespace-nowrap border-r border-slate-100">
                        {item.rmCode}
                      </td>
                      <td className="py-2 px-3 text-slate-900 border-r border-slate-100 min-w-[210px]">
                        {editingRmInline ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={inlineDescEdit.value}
                              onChange={(e) =>
                                setInlineDescEdit({
                                  ...inlineDescEdit,
                                  value: e.target.value,
                                })
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveInlineDescription();
                                } else if (e.key === 'Escape') {
                                  setInlineDescEdit(null);
                                  setInlineDescError(null);
                                }
                              }}
                              aria-label={`Edit description for ${item.rmCode}`}
                              className="flex-1 min-w-[140px] px-2 py-1 text-xs border border-red-500 rounded bg-white focus:outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={handleSaveInlineDescription}
                              title="Save RM Description"
                              className="p-1 text-emerald-700 hover:bg-emerald-50 rounded"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setInlineDescEdit(null);
                                setInlineDescError(null);
                              }}
                              title="Cancel"
                              className="p-1 text-slate-500 hover:bg-slate-100 rounded"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2 group">
                            <span>{item.rmDescription}</span>
                            {isAdmin && onUpdateBomDescription && (
                              <button
                                type="button"
                                onClick={() => {
                                  setInlineDescError(null);
                                  setInlineDescEdit({
                                    bomId: item.id,
                                    field: 'RM',
                                    code: item.rmCode,
                                    materialId: item.rmMaterialId,
                                    value: item.rmDescription,
                                  });
                                }}
                                title="Admin: Change RM Description across Master BOM & Catalog"
                                className="p-1 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded shrink-0"
                              >
                                <Edit3 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap border-r border-slate-100">
                        {Number(item.qtyPerUnit.toFixed(4))}
                      </td>
                      <td className="py-2 px-3 font-mono text-slate-700 whitespace-nowrap border-r border-slate-100">
                        {item.uom}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-[11px] tabular-nums whitespace-nowrap border-r border-slate-100">
                        <span
                          className={
                            mpkpQty > 0 ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'
                          }
                        >
                          MPKP {formatNumber(mpkpQty)}
                        </span>
                        <span className="text-slate-400"> · MPKS {formatNumber(mpksQty)}</span>
                      </td>
                      {canEdit && (
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleStartEdit(item)}
                              title="Edit BOM Line"
                              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteBomItem(item.id)}
                              title="Delete BOM Line"
                              className="p-1 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          totalItems={filteredBomItems.length}
          currentPage={currentPage}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          itemLabel="BOM lines"
        />
      </div>
    </div>
  );
};
