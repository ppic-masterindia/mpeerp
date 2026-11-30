import React, { useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { FactoryLocationCode, MaterialCategory, RawMaterial, Role, UnitType } from '../types/inventory';
import { resolveRoles } from '../utils/accessControl';
import {
  ImportMismatchSummary,
  detectExcelImportMismatches,
} from '../utils/materialMismatches';
import {
  exportPriceTemplateExcel,
  exportStockTemplateExcel,
  formatCurrencyINR,
  formatNumber,
} from '../utils/storage';

export interface ParsedPriceUpdate {
  materialId: string;
  sku: string;
  name: string;
  unit: string;
  currentStock: number;
  oldPrice: number;
  newPrice: number;
}

export interface ParsedStockUpdate {
  materialId: string | null;
  isNew: boolean;
  sku: string;
  name: string;
  materialCategory: MaterialCategory;
  unit: UnitType;
  oldStock: number;
  newStock: number;
  oldQualityInspection: number;
  newQualityInspection: number;
  oldBlocLoc: number;
  newBlocLoc: number;
  oldMpkpUnrestricted: number;
  newMpkpUnrestricted: number;
  oldMpkpQualIns: number;
  newMpkpQualIns: number;
  oldMpkpBlocLoc: number;
  newMpkpBlocLoc: number;
  oldMpkwUnrestricted: number;
  newMpkwUnrestricted: number;
  oldMpkwBlocLoc: number;
  newMpkwBlocLoc: number;
  oldMpkwReturn: number;
  newMpkwReturn: number;
  oldPrice: number;
  newPrice: number;
  hasMslCol?: boolean;
  oldMsl?: number;
  newMsl?: number;
}

interface PriceUploadPanelProps {
  materials: RawMaterial[];
  role: Role;
  roles?: Role[];
  onApplyPriceUpdates: (updates: ParsedPriceUpdate[], fileName: string) => void;
  onApplyStockUpdates: (updates: ParsedStockUpdate[], fileName: string) => void;
  onRequestClearAllData?: () => void;
}

type UploadMode = 'stock' | 'price';
type ImportLocationScope = 'ALL' | FactoryLocationCode;

function parseNumericValue(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (Number.isNaN(raw) || raw < 0) return null;
    return Number(raw.toFixed(2));
  }
  const str = String(raw ?? '').trim();
  const cleaned = str.replace(/[₹$,\s]/g, '').replace(/INR/gi, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (Number.isNaN(num) || num < 0) return null;
  return Number(num.toFixed(2));
}

function normalizeUnit(raw: unknown, fallback: UnitType = 'Kg'): UnitType {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'kg' || s === 'kgs') return 'Kg';
  if (s === 'pcs' || s === 'pc' || s === 'pieces') return 'Pcs';
  if (s === 'nos' || s === 'no' || s === 'numbers') return 'Nos';
  if (s === 'sets' || s === 'set') return 'Sets';
  return fallback;
}

function normalizeCategory(raw: unknown, sku: string, fallback?: MaterialCategory): MaterialCategory {
  const s = String(raw ?? '').trim().toUpperCase();
  if (s === 'FG' || s.includes('FINISHED')) return 'FG';
  if (s === 'RM' || s.includes('RAW')) return 'RM';
  if (fallback) return fallback;
  return sku.trim().toUpperCase().startsWith('FG-') ? 'FG' : 'RM';
}

function isExcelFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith('.xlsx') || lower.endsWith('.xls');
}

function findCol(headers: string[], predicates: Array<(h: string) => boolean>): number {
  for (const pred of predicates) {
    const idx = headers.findIndex(pred);
    if (idx !== -1) return idx;
  }
  return -1;
}

function totalUnrestrictedStock(row: {
  mpks: number;
  mpkp: number;
  mpkw: number;
}): number {
  return Number((row.mpks + row.mpkp + row.mpkw).toFixed(2));
}

export const PriceUploadPanel: React.FC<PriceUploadPanelProps> = ({
  materials,
  role,
  roles,
  onApplyPriceUpdates,
  onApplyStockUpdates,
  onRequestClearAllData,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadMode, setUploadMode] = useState<UploadMode>('stock');
  const [importScope, setImportScope] = useState<ImportLocationScope>('ALL');
  const [isDragging, setIsDragging] = useState(false);
  const [fileName, setFileName] = useState<string>('');
  const [previewPriceUpdates, setPreviewPriceUpdates] = useState<ParsedPriceUpdate[]>([]);
  const [previewStockUpdates, setPreviewStockUpdates] = useState<ParsedStockUpdate[]>([]);
  const [stockImportMismatches, setStockImportMismatches] =
    useState<ImportMismatchSummary | null>(null);
  const [skippedRows, setSkippedRows] = useState<string[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);

  if (!resolveRoles(role, roles).includes('admin')) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 text-xs text-slate-600">
          <Lock className="w-4 h-4 text-slate-400 shrink-0" />
          <span>
            Excel Store Stock &amp; Price Upload is restricted to Admin only.
          </span>
        </div>
      </div>
    );
  }

  const handleReset = () => {
    setFileName('');
    setPreviewPriceUpdates([]);
    setPreviewStockUpdates([]);
    setStockImportMismatches(null);
    setSkippedRows([]);
    setParseError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSwitchMode = (nextMode: UploadMode) => {
    if (nextMode === uploadMode) return;
    setUploadMode(nextMode);
    handleReset();
  };

  const handleDownloadTemplate = () => {
    if (uploadMode === 'stock') {
      exportStockTemplateExcel(materials);
    } else {
      exportPriceTemplateExcel(materials);
    }
  };

  const processExcelWorkbook = (buffer: ArrayBuffer, uploadedName: string) => {
    setParseError(null);
    setSkippedRows([]);
    setPreviewPriceUpdates([]);
    setPreviewStockUpdates([]);
    setStockImportMismatches(null);

    let rows: Array<Array<string | number>> = [];
    try {
      const wb = XLSX.read(buffer, { type: 'array' });
      const firstSheetName = wb.SheetNames[0];
      if (!firstSheetName) {
        setParseError('The uploaded Excel workbook contains no sheets.');
        return;
      }
      const ws = wb.Sheets[firstSheetName];
      rows = XLSX.utils
        .sheet_to_json<Array<string | number>>(ws, { header: 1, defval: '' })
        .filter((r) => r.some((cell) => String(cell ?? '').trim() !== ''));
    } catch {
      setParseError('Unable to read Excel workbook. Please upload a valid .xlsx or .xls file.');
      return;
    }

    if (rows.length === 0) {
      setParseError('The uploaded Excel sheet is empty.');
      return;
    }

    const firstCells = rows[0].map((c) => String(c ?? '').trim().toLowerCase());
    const skuColFromHeader = findCol(firstCells, [
      (c) =>
        c.includes('rm/fg code') ||
        c.includes('rm code') ||
        c.includes('rm_code') ||
        c.includes('fg code') ||
        c.includes('sku') ||
        c === 'code' ||
        c === 'item code' ||
        c === 'material code',
    ]);

    const materialBySku = new Map<string, RawMaterial>();
    materials.forEach((m) => {
      materialBySku.set(m.sku.toUpperCase(), m);
    });

    if (uploadMode === 'stock') {
      const descCol = findCol(firstCells, [
        (c) => c.includes('description') || c === 'material' || c === 'name' || c === 'item',
      ]);
      const categoryCol = findCol(firstCells, [
        (c) => c.includes('category') || c === 'type' || c === 'rm/fg',
      ]);
      const unitCol = findCol(firstCells, [(c) => c === 'unit' || c === 'uom']);
      const mslCol = findCol(firstCells, [
        (c) =>
          c === 'msl' ||
          c.startsWith('msl ') ||
          c.includes('msl (') ||
          c.includes('min stock') ||
          c.includes('minimum stock') ||
          c.includes('min reorder'),
      ]);
      const priceCol = findCol(firstCells, [
        (c) => c.includes('unit price') || c === 'price' || c === 'rate',
      ]);

      // Explicit multi-location headers
      const mpksUnrestrictedCol = findCol(firstCells, [
        (c) => c.includes('mpks') && (c.includes('unrestricted') || c.includes('stock')),
      ]);
      const mpksQiCol = findCol(firstCells, [
        (c) => c.includes('mpks') && (c.includes('qual') || c.includes('qi')),
      ]);
      const mpksBlocCol = findCol(firstCells, [
        (c) => c.includes('mpks') && c.includes('bloc'),
      ]);

      const mpkpUnrestrictedCol = findCol(firstCells, [
        (c) => c.includes('mpkp') && (c.includes('unrestricted') || c.includes('stock')),
      ]);
      const mpkpQiCol = findCol(firstCells, [
        (c) => c.includes('mpkp') && (c.includes('qual') || c.includes('qi')),
      ]);
      const mpkpBlocCol = findCol(firstCells, [
        (c) => c.includes('mpkp') && c.includes('bloc'),
      ]);

      const mpkwUnrestrictedCol = findCol(firstCells, [
        (c) => c.includes('mpkw') && (c.includes('unrestricted') || c.includes('stock')),
      ]);
      const mpkwBlocCol = findCol(firstCells, [
        (c) => c.includes('mpkw') && c.includes('bloc'),
      ]);
      const mpkwReturnCol = findCol(firstCells, [
        (c) => c.includes('mpkw') && c.includes('return'),
      ]);

      // Generic single-location headers (used when importScope !== 'ALL' or legacy Store format)
      const genericUnrestrictedCol = findCol(firstCells, [
        (c) =>
          !c.includes('mpks') &&
          !c.includes('mpkp') &&
          !c.includes('mpkw') &&
          (c.includes('current stock') ||
            c.includes('unrestricted') ||
            c === 'stock' ||
            c === 'qty' ||
            c === 'quantity' ||
            c.includes('opening stock') ||
            c === 'balance'),
      ]);
      const genericQiCol = findCol(firstCells, [
        (c) =>
          !c.includes('mpks') &&
          !c.includes('mpkp') &&
          !c.includes('mpkw') &&
          (c.includes('quality inspection') ||
            c.includes('qual ins') ||
            c.includes('qi qty') ||
            c === 'qi' ||
            c.includes('inspection qty')),
      ]);
      const genericBlocCol = findCol(firstCells, [
        (c) =>
          !c.includes('mpks') &&
          !c.includes('mpkp') &&
          !c.includes('mpkw') &&
          (c.includes('bloc loc') || c.includes('bloc') || c.includes('blocked')),
      ]);
      const genericReturnCol = findCol(firstCells, [
        (c) =>
          !c.includes('mpks') &&
          !c.includes('mpkp') &&
          !c.includes('mpkw') &&
          (c === 'return' || c.includes('return qty') || c.includes('customer return')),
      ]);

      const hasExplicitMultiLoc =
        mpksUnrestrictedCol !== -1 ||
        mpksQiCol !== -1 ||
        mpksBlocCol !== -1 ||
        mpkpUnrestrictedCol !== -1 ||
        mpkpQiCol !== -1 ||
        mpkpBlocCol !== -1 ||
        mpkwUnrestrictedCol !== -1 ||
        mpkwBlocCol !== -1 ||
        mpkwReturnCol !== -1;

      const resolvedMpksUCol =
        mpksUnrestrictedCol !== -1
          ? mpksUnrestrictedCol
          : importScope === 'ALL' || importScope === 'MPKS'
            ? genericUnrestrictedCol
            : -1;
      const resolvedMpksQiCol =
        mpksQiCol !== -1
          ? mpksQiCol
          : importScope === 'ALL' || importScope === 'MPKS'
            ? genericQiCol
            : -1;
      const resolvedMpksBlocCol =
        mpksBlocCol !== -1
          ? mpksBlocCol
          : importScope === 'ALL' || importScope === 'MPKS'
            ? genericBlocCol
            : -1;

      const resolvedMpkpUCol =
        mpkpUnrestrictedCol !== -1
          ? mpkpUnrestrictedCol
          : importScope === 'MPKP'
            ? genericUnrestrictedCol
            : -1;
      const resolvedMpkpQiCol =
        mpkpQiCol !== -1
          ? mpkpQiCol
          : importScope === 'MPKP'
            ? genericQiCol
            : -1;
      const resolvedMpkpBlocCol =
        mpkpBlocCol !== -1
          ? mpkpBlocCol
          : importScope === 'MPKP'
            ? genericBlocCol
            : -1;

      const resolvedMpkwUCol =
        mpkwUnrestrictedCol !== -1
          ? mpkwUnrestrictedCol
          : importScope === 'MPKW'
            ? genericUnrestrictedCol
            : -1;
      const resolvedMpkwBlocCol =
        mpkwBlocCol !== -1
          ? mpkwBlocCol
          : importScope === 'MPKW'
            ? genericBlocCol
            : -1;
      const resolvedMpkwReturnCol =
        mpkwReturnCol !== -1
          ? mpkwReturnCol
          : importScope === 'MPKW'
            ? genericReturnCol
            : -1;

      const hasHeader =
        skuColFromHeader !== -1 ||
        descCol !== -1 ||
        hasExplicitMultiLoc ||
        genericUnrestrictedCol !== -1;
      const skuCol = skuColFromHeader !== -1 ? skuColFromHeader : 0;
      const dataRows = hasHeader ? rows.slice(1) : rows;

      if (dataRows.length === 0) {
        setParseError('No data rows found below the header row.');
        return;
      }

      const matched: ParsedStockUpdate[] = [];
      const matchedIdxByKey = new Map<string, number>();
      const rawCodeDescPairs: Array<{ code: string; description: string }> = [];
      const skipped: string[] = [];

      const readQtyColumn = (
        cells: Array<string | number>,
        colIdx: number,
        fallback: number,
        label: string,
        rowNum: number,
        rawSku: string
      ): { ok: true; value: number } | { ok: false } => {
        if (colIdx === -1) return { ok: true, value: fallback };
        const rawCell = cells[colIdx];
        if (String(rawCell ?? '').trim() === '') return { ok: true, value: fallback };
        const num = parseNumericValue(rawCell);
        if (num === null) {
          skipped.push(`Row ${rowNum}: Invalid ${label} for "${rawSku}"`);
          return { ok: false };
        }
        return { ok: true, value: num };
      };

      dataRows.forEach((cells, idx) => {
        const rowNum = idx + (hasHeader ? 2 : 1);
        const rawSku = String(cells[skuCol] ?? '').trim().toUpperCase();
        if (!rawSku) return;
        const rawDescCell = descCol !== -1 ? String(cells[descCol] ?? '').trim() : '';
        if (rawDescCell) {
          rawCodeDescPairs.push({ code: rawSku, description: rawDescCell });
        }

        const mat = materialBySku.get(rawSku);

        // Headerless fallback: treat column 1 (or first numeric col) as unrestricted qty for selected scope
        let headerlessQty: number | null = null;
        if (!hasHeader) {
          for (let c = 0; c < cells.length; c += 1) {
            if (c !== skuCol && parseNumericValue(cells[c]) !== null) {
              headerlessQty = parseNumericValue(cells[c]);
              break;
            }
          }
          if (headerlessQty === null) {
            skipped.push(`Row ${rowNum}: Invalid stock value for "${rawSku}"`);
            return;
          }
        }

        const rMpksU = readQtyColumn(
          cells,
          resolvedMpksUCol,
          !hasHeader && (importScope === 'ALL' || importScope === 'MPKS')
            ? headerlessQty ?? 0
            : mat
              ? mat.currentStock || 0
              : 0,
          'MPKS Unrestricted',
          rowNum,
          rawSku
        );
        if (!rMpksU.ok) return;

        const rMpksQi = readQtyColumn(
          cells,
          resolvedMpksQiCol,
          mat ? mat.qualityInspectionQty || 0 : 0,
          'MPKS Qual Ins',
          rowNum,
          rawSku
        );
        if (!rMpksQi.ok) return;

        const rMpksBloc = readQtyColumn(
          cells,
          resolvedMpksBlocCol,
          mat ? mat.blocLocQty || 0 : 0,
          'MPKS Bloc Loc',
          rowNum,
          rawSku
        );
        if (!rMpksBloc.ok) return;

        const rMpkpU = readQtyColumn(
          cells,
          resolvedMpkpUCol,
          !hasHeader && importScope === 'MPKP'
            ? headerlessQty ?? 0
            : mat
              ? mat.mpkpUnrestrictedQty || 0
              : 0,
          'MPKP Unrestricted',
          rowNum,
          rawSku
        );
        if (!rMpkpU.ok) return;

        const rMpkpQi = readQtyColumn(
          cells,
          resolvedMpkpQiCol,
          mat ? mat.mpkpQualInsQty || 0 : 0,
          'MPKP Qual Ins',
          rowNum,
          rawSku
        );
        if (!rMpkpQi.ok) return;

        const rMpkpBloc = readQtyColumn(
          cells,
          resolvedMpkpBlocCol,
          mat ? mat.mpkpBlocLocQty || 0 : 0,
          'MPKP Bloc Loc',
          rowNum,
          rawSku
        );
        if (!rMpkpBloc.ok) return;

        const rMpkwU = readQtyColumn(
          cells,
          resolvedMpkwUCol,
          !hasHeader && importScope === 'MPKW'
            ? headerlessQty ?? 0
            : mat
              ? mat.mpkwUnrestrictedQty || 0
              : 0,
          'MPKW Unrestricted',
          rowNum,
          rawSku
        );
        if (!rMpkwU.ok) return;

        const rMpkwBloc = readQtyColumn(
          cells,
          resolvedMpkwBlocCol,
          mat ? mat.mpkwBlocLocQty || 0 : 0,
          'MPKW Bloc Loc',
          rowNum,
          rawSku
        );
        if (!rMpkwBloc.ok) return;

        const rMpkwReturn = readQtyColumn(
          cells,
          resolvedMpkwReturnCol,
          mat ? mat.mpkwReturnQty || 0 : 0,
          'MPKW Return',
          rowNum,
          rawSku
        );
        if (!rMpkwReturn.ok) return;

        const parsedPrice =
          priceCol !== -1 && String(cells[priceCol] ?? '').trim() !== ''
            ? parseNumericValue(cells[priceCol])
            : mat
              ? mat.unitPrice
              : 0;
        if (parsedPrice === null) {
          skipped.push(`Row ${rowNum}: Invalid Unit Price for "${rawSku}"`);
          return;
        }

        const existingMsl =
          mat && typeof mat.minReorderLevel === 'number' && mat.minReorderLevel > 0
            ? Number(mat.minReorderLevel.toFixed(2))
            : undefined;
        let nextMsl: number | undefined = existingMsl;
        if (mslCol !== -1) {
          const rawMslStr = String(cells[mslCol] ?? '').trim();
          if (rawMslStr === '') {
            nextMsl = undefined;
          } else {
            const parsedMslVal = parseNumericValue(cells[mslCol]);
            if (parsedMslVal === null) {
              skipped.push(`Row ${rowNum}: Invalid MSL (Min Stock) for "${rawSku}"`);
              return;
            }
            nextMsl = parsedMslVal > 0 ? parsedMslVal : undefined;
          }
        }

        if (!mat) {
          const desc = descCol !== -1 ? String(cells[descCol] ?? '').trim() : '';
          if (!desc) {
            skipped.push(
              `Row ${rowNum}: Unknown Code "${rawSku}" (include Description column to add new SKU)`
            );
            return;
          }
          const category = normalizeCategory(
            categoryCol !== -1 ? cells[categoryCol] : '',
            rawSku
          );
          const unit = unitCol !== -1 ? normalizeUnit(cells[unitCol], category === 'FG' ? 'Nos' : 'Kg') : category === 'FG' ? 'Nos' : 'Kg';
          const existingIdx = matchedIdxByKey.get(`NEW:${rawSku}`);
          const entry: ParsedStockUpdate = {
            materialId: null,
            isNew: true,
            sku: rawSku,
            name: desc,
            materialCategory: category,
            unit,
            oldStock: 0,
            newStock: rMpksU.value,
            oldQualityInspection: 0,
            newQualityInspection: rMpksQi.value,
            oldBlocLoc: 0,
            newBlocLoc: rMpksBloc.value,
            oldMpkpUnrestricted: 0,
            newMpkpUnrestricted: rMpkpU.value,
            oldMpkpQualIns: 0,
            newMpkpQualIns: rMpkpQi.value,
            oldMpkpBlocLoc: 0,
            newMpkpBlocLoc: rMpkpBloc.value,
            oldMpkwUnrestricted: 0,
            newMpkwUnrestricted: rMpkwU.value,
            oldMpkwBlocLoc: 0,
            newMpkwBlocLoc: rMpkwBloc.value,
            oldMpkwReturn: 0,
            newMpkwReturn: rMpkwReturn.value,
            oldPrice: 0,
            newPrice: parsedPrice,
            hasMslCol: mslCol !== -1,
            oldMsl: undefined,
            newMsl: nextMsl,
          };
          if (existingIdx !== undefined) {
            matched[existingIdx] = entry;
          } else {
            matchedIdxByKey.set(`NEW:${rawSku}`, matched.length);
            matched.push(entry);
          }
          return;
        }

        const category = normalizeCategory(
          categoryCol !== -1 ? cells[categoryCol] : '',
          mat.sku,
          mat.materialCategory
        );
        const unit = unitCol !== -1 ? normalizeUnit(cells[unitCol], mat.unit) : mat.unit;
        const desc =
          descCol !== -1 && String(cells[descCol] ?? '').trim()
            ? String(cells[descCol]).trim()
            : mat.name;

        const existingIdx = matchedIdxByKey.get(mat.id);
        const entry: ParsedStockUpdate = {
          materialId: mat.id,
          isNew: false,
          sku: mat.sku,
          name: desc,
          materialCategory: category,
          unit,
          oldStock: mat.currentStock || 0,
          newStock: rMpksU.value,
          oldQualityInspection: mat.qualityInspectionQty || 0,
          newQualityInspection: rMpksQi.value,
          oldBlocLoc: mat.blocLocQty || 0,
          newBlocLoc: rMpksBloc.value,
          oldMpkpUnrestricted: mat.mpkpUnrestrictedQty || 0,
          newMpkpUnrestricted: rMpkpU.value,
          oldMpkpQualIns: mat.mpkpQualInsQty || 0,
          newMpkpQualIns: rMpkpQi.value,
          oldMpkpBlocLoc: mat.mpkpBlocLocQty || 0,
          newMpkpBlocLoc: rMpkpBloc.value,
          oldMpkwUnrestricted: mat.mpkwUnrestrictedQty || 0,
          newMpkwUnrestricted: rMpkwU.value,
          oldMpkwBlocLoc: mat.mpkwBlocLocQty || 0,
          newMpkwBlocLoc: rMpkwBloc.value,
          oldMpkwReturn: mat.mpkwReturnQty || 0,
          newMpkwReturn: rMpkwReturn.value,
          oldPrice: mat.unitPrice,
          newPrice: parsedPrice,
          hasMslCol: mslCol !== -1,
          oldMsl: existingMsl,
          newMsl: nextMsl,
        };
        if (existingIdx !== undefined) {
          matched[existingIdx] = entry;
        } else {
          matchedIdxByKey.set(mat.id, matched.length);
          matched.push(entry);
        }
      });

      if (matched.length === 0) {
        setParseError(
          'No valid stock rows were found. Download the All-Location Stock Excel template for the exact columns.'
        );
        setSkippedRows(skipped);
        return;
      }

      const mismatchCheck = detectExcelImportMismatches(rawCodeDescPairs, materials);
      setStockImportMismatches(
        mismatchCheck.sameCodeDiffDesc.length > 0 || mismatchCheck.sameDescDiffCode.length > 0
          ? mismatchCheck
          : null
      );
      setFileName(uploadedName);
      setPreviewStockUpdates(matched);
      setSkippedRows(skipped);
      return;
    }

    // Price upload mode
    const priceColFromHeader = firstCells.findIndex(
      (c) =>
        c.includes('price') ||
        c.includes('rate') ||
        c.includes('cost') ||
        c.includes('value')
    );

    const hasHeader = skuColFromHeader !== -1 || priceColFromHeader !== -1;
    const skuCol = skuColFromHeader !== -1 ? skuColFromHeader : 0;
    const dataRows = hasHeader ? rows.slice(1) : rows;

    if (dataRows.length === 0) {
      setParseError('No data rows found below the header row.');
      return;
    }

    const matched: ParsedPriceUpdate[] = [];
    const matchedIdxByMatId = new Map<string, number>();
    const skipped: string[] = [];

    dataRows.forEach((cells, idx) => {
      const rawSku = String(cells[skuCol] ?? '').trim().toUpperCase();
      if (!rawSku) return;

      let priceCell: unknown = '';
      if (priceColFromHeader !== -1 && cells[priceColFromHeader] !== undefined) {
        priceCell = cells[priceColFromHeader];
      } else {
        for (let c = cells.length - 1; c >= 0; c -= 1) {
          if (c !== skuCol && parseNumericValue(cells[c]) !== null) {
            priceCell = cells[c];
            break;
          }
        }
      }

      const parsedPrice = parseNumericValue(priceCell);
      const mat = materialBySku.get(rawSku);

      if (!mat) {
        skipped.push(`Row ${idx + (hasHeader ? 2 : 1)}: Unknown Code "${rawSku}"`);
        return;
      }
      if (parsedPrice === null) {
        skipped.push(`Row ${idx + (hasHeader ? 2 : 1)}: Invalid price for ${rawSku}`);
        return;
      }

      const existingIdx = matchedIdxByMatId.get(mat.id);
      const entry: ParsedPriceUpdate = {
        materialId: mat.id,
        sku: mat.sku,
        name: mat.name,
        unit: mat.unit,
        currentStock: mat.currentStock,
        oldPrice: mat.unitPrice,
        newPrice: parsedPrice,
      };
      if (existingIdx !== undefined) {
        matched[existingIdx] = entry;
      } else {
        matchedIdxByMatId.set(mat.id, matched.length);
        matched.push(entry);
      }
    });

    if (matched.length === 0) {
      setParseError(
        'No matching RM/FG Codes with valid unit prices were found. Download the Excel price template for the exact format.'
      );
      setSkippedRows(skipped);
      return;
    }

    setFileName(uploadedName);
    setPreviewPriceUpdates(matched);
    setSkippedRows(skipped);
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (!isExcelFileName(file.name)) {
      setParseError(
        'Only Excel format (.xlsx or .xls) is accepted. Download the Excel template for the exact layout.'
      );
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setParseError('Excel file exceeds 50 MB limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const result = ev.target?.result;
      if (result instanceof ArrayBuffer) {
        processExcelWorkbook(result, file.name);
      } else {
        setParseError('Unable to read the selected Excel file.');
      }
    };
    reader.onerror = () => {
      setParseError('Unable to read the selected Excel file.');
    };
    reader.readAsArrayBuffer(file);
  };

  const changedPriceCount = previewPriceUpdates.filter((u) => u.newPrice !== u.oldPrice).length;
  const netValuationDelta = previewPriceUpdates.reduce(
    (sum, u) => sum + u.currentStock * (u.newPrice - u.oldPrice),
    0
  );

  const hasRowChange = (u: ParsedStockUpdate) =>
    u.isNew ||
    u.newStock !== u.oldStock ||
    u.newQualityInspection !== u.oldQualityInspection ||
    u.newBlocLoc !== u.oldBlocLoc ||
    u.newMpkpUnrestricted !== u.oldMpkpUnrestricted ||
    u.newMpkpQualIns !== u.oldMpkpQualIns ||
    u.newMpkpBlocLoc !== u.oldMpkpBlocLoc ||
    u.newMpkwUnrestricted !== u.oldMpkwUnrestricted ||
    u.newMpkwBlocLoc !== u.oldMpkwBlocLoc ||
    u.newMpkwReturn !== u.oldMpkwReturn ||
    u.newPrice !== u.oldPrice ||
    Boolean(u.hasMslCol && u.newMsl !== u.oldMsl);

  const stockChangedCount = previewStockUpdates.filter(hasRowChange).length;
  const newRmCount = previewStockUpdates.filter((u) => u.isNew).length;
  const netStockValueDelta = previewStockUpdates.reduce((sum, u) => {
    const newTotal = totalUnrestrictedStock({
      mpks: u.newStock,
      mpkp: u.newMpkpUnrestricted,
      mpkw: u.newMpkwUnrestricted,
    });
    const oldTotal = totalUnrestrictedStock({
      mpks: u.oldStock,
      mpkp: u.oldMpkpUnrestricted,
      mpkw: u.oldMpkwUnrestricted,
    });
    return sum + (newTotal * u.newPrice - oldTotal * u.oldPrice);
  }, 0);

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4 sm:p-5 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-md bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-4 h-4 text-red-700" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                {uploadMode === 'stock'
                  ? 'Admin Multi-Location Stock Import (MPKS · MPKP · MPKW)'
                  : 'Admin Unit Price Upload (Excel)'}
              </h2>
              <span className="text-[11px] font-mono font-medium text-slate-600 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded">
                ADMIN ONLY
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              {uploadMode === 'stock'
                ? 'Delete old data before go-live, then import RM/FG opening stock across MPKS (Store), MPKP (Production), and MPKW (Warehouse) in Excel.'
                : 'Upload an Excel (.xlsx / .xls) sheet with RM/FG Code and Unit Price to recalculate valuation across inventory.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-md border border-slate-200">
            <button
              type="button"
              onClick={() => handleSwitchMode('stock')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                uploadMode === 'stock'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All-Location Stock Import
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('price')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                uploadMode === 'price'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Unit Price Upload
            </button>
          </div>

          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              {uploadMode === 'stock'
                ? 'Download All-Location Template'
                : 'Download Price Template'}
            </span>
          </button>

          {onRequestClearAllData && (
            <button
              type="button"
              onClick={onRequestClearAllData}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Old Data</span>
            </button>
          )}
        </div>
      </div>

      {/* Import Scope Selector (All Locations vs Per-Location Sheet) */}
      {uploadMode === 'stock' && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-md">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Excel Import Scope:
            </span>
            <div className="inline-flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'ALL', label: 'All Locations (MPKS + MPKP + MPKW)' },
                  { id: 'MPKS', label: 'MPKS · Store Only' },
                  { id: 'MPKP', label: 'MPKP · Production Only' },
                  { id: 'MPKW', label: 'MPKW · Warehouse Only' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    if (importScope !== opt.id) {
                      setImportScope(opt.id);
                      handleReset();
                    }
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                    importScope === opt.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <span className="text-[11px] text-slate-500">
            {importScope === 'ALL'
              ? 'Imports MPKS, MPKP & MPKW columns from one combined sheet.'
              : `Maps generic Stock / Qual Ins / Bloc Loc / Return columns into ${importScope}.`}
          </span>
        </div>
      )}

      {/* Drag & Drop / File Browse Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFile(e.dataTransfer.files?.[0]);
        }}
        className={`border border-dashed rounded-md px-4 py-5 flex flex-col sm:flex-row items-center justify-between gap-4 transition-colors ${
          isDragging
            ? 'border-red-600 bg-red-50/50'
            : 'border-slate-300 bg-slate-50/60 hover:border-slate-400'
        }`}
      >
        <div className="flex items-center gap-3 text-center sm:text-left">
          <Upload className="w-5 h-5 text-slate-500 shrink-0 hidden sm:block" />
          <div>
            <div className="text-sm font-medium text-slate-800">
              {fileName
                ? `Loaded: ${fileName}`
                : uploadMode === 'stock'
                  ? `Drag and drop your ${importScope === 'ALL' ? 'All-Location' : importScope} Excel stock sheet here, or browse from disk`
                  : 'Drag and drop your updated price Excel file here, or browse from disk'}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              {uploadMode === 'stock'
                ? 'Columns: RM/FG Code, Description, Category (RM/FG), Unit, MSL (Min Stock, optional), Unit Price, MPKS (U/QI/BL), MPKP (U/QI/BL), MPKW (U/BL/Return)'
                : 'Excel only (.xlsx, .xls) with columns: RM Code, Unit Price (INR per Kg / Pcs / Nos / Sets)'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            onChange={(e) => handleFile(e.target.files?.[0])}
            className="hidden"
            aria-label={
              uploadMode === 'stock'
                ? 'Upload multi-location stock Excel file'
                : 'Upload raw material price Excel file'
            }
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-md transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>
              {fileName
                ? 'Choose Another Excel'
                : uploadMode === 'stock'
                  ? 'Upload Stock Excel'
                  : 'Upload Price Excel'}
            </span>
          </button>
          {fileName && (
            <button
              type="button"
              onClick={handleReset}
              className="p-2 text-slate-500 hover:text-slate-800 bg-white border border-slate-300 rounded-md transition-colors"
              aria-label="Clear uploaded file"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {parseError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2 text-xs text-red-800">
          <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <span>{parseError}</span>
        </div>
      )}

      {skippedRows.length > 0 && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900">
          <span className="font-semibold">{skippedRows.length} row(s) skipped:</span>{' '}
          {skippedRows.slice(0, 3).join(' · ')}
          {skippedRows.length > 3 ? ` (+${skippedRows.length - 3} more)` : ''}
        </div>
      )}

      {uploadMode === 'stock' && stockImportMismatches && (
        <div className="p-3 bg-amber-50 border border-amber-300 rounded-md text-xs text-amber-950 space-y-1.5">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Code / Description Mismatches Found in Excel — Review &amp; Change Accordingly
            </span>
          </div>
          {stockImportMismatches.sameCodeDiffDesc.length > 0 && (
            <div>
              <span className="font-semibold text-red-800">Same Code · Diff Description:</span>{' '}
              {stockImportMismatches.sameCodeDiffDesc.slice(0, 4).join(' | ')}
              {stockImportMismatches.sameCodeDiffDesc.length > 4
                ? ` (+${stockImportMismatches.sameCodeDiffDesc.length - 4} more)`
                : ''}
            </div>
          )}
          {stockImportMismatches.sameDescDiffCode.length > 0 && (
            <div>
              <span className="font-semibold text-amber-900">Same Description · Diff Code:</span>{' '}
              {stockImportMismatches.sameDescDiffCode.slice(0, 4).join(' | ')}
              {stockImportMismatches.sameDescDiffCode.length > 4
                ? ` (+${stockImportMismatches.sameDescDiffCode.length - 4} more)`
                : ''}
            </div>
          )}
        </div>
      )}

      {/* Parsed Multi-Location Stock Preview Table */}
      {uploadMode === 'stock' && previewStockUpdates.length > 0 && (
        <div className="border border-slate-200 rounded-md overflow-hidden">
          <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-700">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                <strong>{previewStockUpdates.length}</strong> SKU rows loaded ({stockChangedCount}{' '}
                changes{newRmCount > 0 ? `, ${newRmCount} new SKUs` : ''}) · All-Location Value Impact:{' '}
                <strong
                  className={`font-mono tabular-nums ${
                    netStockValueDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {netStockValueDelta >= 0 ? '+' : ''}
                  {formatCurrencyINR(netStockValueDelta)}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleReset}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onApplyStockUpdates(previewStockUpdates, fileName);
                  handleReset();
                }}
                className="px-4 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors whitespace-nowrap"
              >
                Apply All-Location Stock Import
              </button>
            </div>
          </div>

          <div className="max-h-72 overflow-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-white border-b border-slate-200 text-slate-600 sticky top-0">
                <tr>
                  <th className="py-2 px-3">Code</th>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3">Description</th>
                  <th className="py-2 px-3">SAP Mvt</th>
                  <th className="py-2 px-3 text-right">MPKS (U / QI / BL)</th>
                  <th className="py-2 px-3 text-right">MPKP (U / QI / BL)</th>
                  <th className="py-2 px-3 text-right">MPKW (U / BL / RET)</th>
                  <th className="py-2 px-3 text-right">MSL (Opt.)</th>
                  <th className="py-2 px-3 text-right">Unit Price</th>
                  <th className="py-2 px-3 text-right">Total Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewStockUpdates.slice(0, 100).map((row) => {
                  const changed = hasRowChange(row);
                  const totalNewU = totalUnrestrictedStock({
                    mpks: row.newStock,
                    mpkp: row.newMpkpUnrestricted,
                    mpkw: row.newMpkwUnrestricted,
                  });
                  const totalOldU = totalUnrestrictedStock({
                    mpks: row.oldStock,
                    mpkp: row.oldMpkpUnrestricted,
                    mpkw: row.oldMpkwUnrestricted,
                  });
                  const mvtLabel = row.isNew
                    ? '[561] NEW'
                    : totalNewU > totalOldU
                      ? '[701] GAIN'
                      : totalNewU < totalOldU
                        ? '[702] LOSS'
                        : changed
                          ? '[LOC] ADJ'
                          : 'NO CHANGE';

                  return (
                    <tr key={row.sku} className={changed ? 'bg-red-50/30' : ''}>
                      <td className="py-2 px-3 font-mono font-medium text-slate-800 whitespace-nowrap">
                        {row.sku}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded border ${
                            row.materialCategory === 'FG'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {row.materialCategory}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-900 min-w-[160px]">{row.name}</td>
                      <td className="py-2 px-3 font-mono font-semibold text-slate-700 whitespace-nowrap">
                        {mvtLabel}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {formatNumber(row.newStock)} / {formatNumber(row.newQualityInspection)} /{' '}
                        {formatNumber(row.newBlocLoc)} {row.unit}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-indigo-800 whitespace-nowrap">
                        {formatNumber(row.newMpkpUnrestricted)} / {formatNumber(row.newMpkpQualIns)}{' '}
                        / {formatNumber(row.newMpkpBlocLoc)} {row.unit}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-800 whitespace-nowrap">
                        {formatNumber(row.newMpkwUnrestricted)} / {formatNumber(row.newMpkwBlocLoc)}{' '}
                        / {formatNumber(row.newMpkwReturn)} {row.unit}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {row.newMsl && row.newMsl > 0 ? (
                          `${formatNumber(row.newMsl)} ${row.unit}`
                        ) : (
                          <span className="text-slate-400 font-sans">Optional</span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatCurrencyINR(row.newPrice)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrencyINR(totalNewU * row.newPrice)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {previewStockUpdates.length > 100 && (
              <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-600 text-center">
                Previewing first 100 of{' '}
                <strong className="font-mono">{formatNumber(previewStockUpdates.length)}</strong>{' '}
                rows — all rows will be applied when you click Apply All-Location Stock Import.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Parsed Price Preview Table */}
      {uploadMode === 'price' && previewPriceUpdates.length > 0 && (
        <div className="border border-slate-200 rounded-md overflow-hidden">
          <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-700">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                <strong>{previewPriceUpdates.length}</strong> RM Codes matched ({changedPriceCount}{' '}
                price changes) · Net Store Value Impact:{' '}
                <strong
                  className={`font-mono tabular-nums ${
                    netValuationDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {netValuationDelta >= 0 ? '+' : ''}
                  {formatCurrencyINR(netValuationDelta)}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleReset}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onApplyPriceUpdates(previewPriceUpdates, fileName);
                  handleReset();
                }}
                className="px-4 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors whitespace-nowrap"
              >
                Apply Price Updates
              </button>
            </div>
          </div>

          <div className="max-h-60 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-white border-b border-slate-200 text-slate-600 sticky top-0">
                <tr>
                  <th className="py-2 px-3">RM Code</th>
                  <th className="py-2 px-3">Description</th>
                  <th className="py-2 px-3 text-right">Current Qty</th>
                  <th className="py-2 px-3 text-right">Previous Rate</th>
                  <th className="py-2 px-3 text-right">New Rate</th>
                  <th className="py-2 px-3 text-right">Updated Current Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewPriceUpdates.slice(0, 100).map((row) => {
                  const changed = row.newPrice !== row.oldPrice;
                  return (
                    <tr key={row.materialId} className={changed ? 'bg-red-50/30' : ''}>
                      <td className="py-2 px-3 font-mono text-slate-800 whitespace-nowrap">
                        {row.sku}
                      </td>
                      <td className="py-2 px-3 text-slate-900">{row.name}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {formatNumber(row.currentStock)} {row.unit}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatCurrencyINR(row.oldPrice)}
                      </td>
                      <td
                        className={`py-2 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          changed ? 'text-red-700' : 'text-slate-700'
                        }`}
                      >
                        {formatCurrencyINR(row.newPrice)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrencyINR(row.currentStock * row.newPrice)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {previewPriceUpdates.length > 100 && (
              <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-600 text-center">
                Previewing first 100 of{' '}
                <strong className="font-mono">{formatNumber(previewPriceUpdates.length)}</strong>{' '}
                rows — all rows will be updated when you click Apply Price Updates.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
