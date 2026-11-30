import { BomItem, MaterialCategory, RawMaterial } from '../types/inventory';
import { isFinishedGood } from './locations';

export type MismatchKind = 'SAME_CODE_DIFF_DESC' | 'SAME_DESC_DIFF_CODE';

export interface MismatchVariant {
  source: 'CATALOG' | 'BOM_FG' | 'BOM_RM';
  materialId?: string;
  code: string;
  description: string;
  category: MaterialCategory;
  bomContext?: string;
}

export interface CatalogMismatchIssue {
  id: string;
  kind: MismatchKind;
  categoryScope: 'RM' | 'FG' | 'MIXED';
  keyLabel: string;
  title: string;
  detail: string;
  variants: MismatchVariant[];
}

export interface ImportMismatchSummary {
  sameCodeDiffDesc: string[];
  sameDescDiffCode: string[];
}

export function normalizeItemCode(code: string): string {
  return String(code ?? '').trim().toUpperCase();
}

export function normalizeItemDescription(desc: string): string {
  return String(desc ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function resolveScope(variants: MismatchVariant[]): 'RM' | 'FG' | 'MIXED' {
  const cats = new Set(variants.map((v) => v.category));
  if (cats.size === 1) {
    return cats.has('FG') ? 'FG' : 'RM';
  }
  return 'MIXED';
}

/**
 * Scans the Master RM/FG Catalog and Master BOM List for:
 * 1) Same Item Code with Different Descriptions (within catalog, within BOM, or between catalog & BOM)
 * 2) Same Description assigned to Different Item Codes (within RM, within FG, or across both)
 */
export function detectCatalogAndBomMismatches(
  materials: RawMaterial[],
  bomItems: BomItem[]
): CatalogMismatchIssue[] {
  const issues: CatalogMismatchIssue[] = [];

  // 1. Group all occurrences by normalized code to catch SAME_CODE_DIFF_DESC
  const byCode = new Map<string, MismatchVariant[]>();
  const addByCode = (variant: MismatchVariant) => {
    const codeKey = normalizeItemCode(variant.code);
    if (!codeKey) return;
    const list = byCode.get(codeKey) || [];
    list.push(variant);
    byCode.set(codeKey, list);
  };

  materials.forEach((m) => {
    addByCode({
      source: 'CATALOG',
      materialId: m.id,
      code: normalizeItemCode(m.sku),
      description: m.name.trim(),
      category: isFinishedGood(m) ? 'FG' : 'RM',
    });
  });

  bomItems.forEach((b) => {
    addByCode({
      source: 'BOM_FG',
      materialId: b.fgMaterialId,
      code: normalizeItemCode(b.fgCode),
      description: b.fgDescription.trim(),
      category: 'FG',
      bomContext: `BOM FG (${b.fgCode})`,
    });
    addByCode({
      source: 'BOM_RM',
      materialId: b.rmMaterialId,
      code: normalizeItemCode(b.rmCode),
      description: b.rmDescription.trim(),
      category: 'RM',
      bomContext: `BOM line under ${b.fgCode}`,
    });
  });

  byCode.forEach((entries, codeKey) => {
    const distinctDescs = new Map<string, MismatchVariant>();
    entries.forEach((entry) => {
      const normDesc = normalizeItemDescription(entry.description);
      if (!normDesc) return;
      const sig = `${entry.source}:${normDesc}`;
      if (!distinctDescs.has(sig)) {
        distinctDescs.set(sig, entry);
      }
    });

    const uniqueNormalizedDescTexts = new Set(
      Array.from(distinctDescs.values()).map((v) => normalizeItemDescription(v.description))
    );

    if (uniqueNormalizedDescTexts.size > 1) {
      const variants = Array.from(distinctDescs.values());
      const scope = resolveScope(variants);
      const summaryParts = Array.from(
        new Set(variants.map((v) => `"${v.description}"`))
      ).slice(0, 3);
      issues.push({
        id: `CODE:${codeKey}`,
        kind: 'SAME_CODE_DIFF_DESC',
        categoryScope: scope,
        keyLabel: codeKey,
        title: `Same Code (${codeKey}) has different descriptions`,
        detail: `Found ${uniqueNormalizedDescTexts.size} descriptions for ${codeKey}: ${summaryParts.join(' vs ')}.`,
        variants,
      });
    }
  });

  // 2. Group distinct codes by normalized description to catch SAME_DESC_DIFF_CODE
  const byDesc = new Map<string, MismatchVariant[]>();
  const seenCodeInDesc = new Map<string, Set<string>>();

  const addByDesc = (variant: MismatchVariant) => {
    const normDesc = normalizeItemDescription(variant.description);
    const codeKey = normalizeItemCode(variant.code);
    if (!normDesc || !codeKey) return;
    let codeSet = seenCodeInDesc.get(normDesc);
    if (!codeSet) {
      codeSet = new Set<string>();
      seenCodeInDesc.set(normDesc, codeSet);
    }
    if (codeSet.has(codeKey)) return;
    codeSet.add(codeKey);
    const list = byDesc.get(normDesc) || [];
    list.push(variant);
    byDesc.set(normDesc, list);
  };

  materials.forEach((m) => {
    addByDesc({
      source: 'CATALOG',
      materialId: m.id,
      code: normalizeItemCode(m.sku),
      description: m.name.trim(),
      category: isFinishedGood(m) ? 'FG' : 'RM',
    });
  });

  bomItems.forEach((b) => {
    addByDesc({
      source: 'BOM_FG',
      materialId: b.fgMaterialId,
      code: normalizeItemCode(b.fgCode),
      description: b.fgDescription.trim(),
      category: 'FG',
      bomContext: `BOM FG (${b.fgCode})`,
    });
    addByDesc({
      source: 'BOM_RM',
      materialId: b.rmMaterialId,
      code: normalizeItemCode(b.rmCode),
      description: b.rmDescription.trim(),
      category: 'RM',
      bomContext: `BOM line under ${b.fgCode}`,
    });
  });

  byDesc.forEach((variants, normDesc) => {
    if (variants.length > 1) {
      const displayDesc = variants[0].description;
      const scope = resolveScope(variants);
      const codesList = variants.map((v) => v.code).join(', ');
      issues.push({
        id: `DESC:${normDesc}`,
        kind: 'SAME_DESC_DIFF_CODE',
        categoryScope: scope,
        keyLabel: displayDesc,
        title: `Same Description used on ${variants.length} different item codes`,
        detail: `"${displayDesc}" is assigned to multiple codes: ${codesList}.`,
        variants,
      });
    }
  });

  return issues;
}

export function detectExcelImportMismatches(
  rows: Array<{ code: string; description: string; context?: string }>,
  existingMaterials: RawMaterial[]
): ImportMismatchSummary {
  const sameCodeDiffDesc: string[] = [];
  const sameDescDiffCode: string[] = [];
  const seenWarnings = new Set<string>();

  const existingByCode = new Map<string, RawMaterial>();
  const existingByDesc = new Map<string, RawMaterial[]>();

  existingMaterials.forEach((m) => {
    const codeKey = normalizeItemCode(m.sku);
    const descKey = normalizeItemDescription(m.name);
    if (codeKey && !existingByCode.has(codeKey)) existingByCode.set(codeKey, m);
    if (descKey) {
      const list = existingByDesc.get(descKey) || [];
      list.push(m);
      existingByDesc.set(descKey, list);
    }
  });

  const fileCodeToDescs = new Map<string, Set<string>>();
  const fileCodeToDisplayDesc = new Map<string, string>();
  const fileDescToCodes = new Map<string, Set<string>>();
  const fileDescDisplay = new Map<string, string>();

  rows.forEach((row) => {
    const codeKey = normalizeItemCode(row.code);
    const rawDesc = row.description.trim();
    const descKey = normalizeItemDescription(rawDesc);
    if (!codeKey || !descKey) return;

    // File vs existing Master Catalog: same code, different description
    const existingSameCode = existingByCode.get(codeKey);
    if (existingSameCode) {
      const existingDescKey = normalizeItemDescription(existingSameCode.name);
      if (existingDescKey && existingDescKey !== descKey) {
        const msg = `Code ${codeKey}: Excel has "${rawDesc}" vs Master "${existingSameCode.name}"`;
        if (!seenWarnings.has(msg)) {
          seenWarnings.add(msg);
          sameCodeDiffDesc.push(msg);
        }
      }
    }

    // File vs existing Master Catalog: same description, different code
    const existingSameDesc = existingByDesc.get(descKey) || [];
    existingSameDesc.forEach((matchMat) => {
      const matchCode = normalizeItemCode(matchMat.sku);
      if (matchCode !== codeKey) {
        const msg = `Description "${rawDesc}": Excel uses code ${codeKey}, Master uses ${matchCode}`;
        if (!seenWarnings.has(msg)) {
          seenWarnings.add(msg);
          sameDescDiffCode.push(msg);
        }
      }
    });

    // Track within-file duplicates
    const descs = fileCodeToDescs.get(codeKey) || new Set<string>();
    if (descs.size > 0 && !descs.has(descKey)) {
      const firstDesc = fileCodeToDisplayDesc.get(codeKey) || '';
      const msg = `Code ${codeKey} has multiple descriptions in Excel ("${firstDesc}" vs "${rawDesc}")`;
      if (!seenWarnings.has(msg)) {
        seenWarnings.add(msg);
        sameCodeDiffDesc.push(msg);
      }
    }
    descs.add(descKey);
    fileCodeToDescs.set(codeKey, descs);
    if (!fileCodeToDisplayDesc.has(codeKey)) fileCodeToDisplayDesc.set(codeKey, rawDesc);

    const codes = fileDescToCodes.get(descKey) || new Set<string>();
    if (codes.size > 0 && !codes.has(codeKey)) {
      const existingCodes = Array.from(codes).join(', ');
      const disp = fileDescDisplay.get(descKey) || rawDesc;
      const msg = `Description "${disp}" appears under multiple codes in Excel (${existingCodes} and ${codeKey})`;
      if (!seenWarnings.has(msg)) {
        seenWarnings.add(msg);
        sameDescDiffCode.push(msg);
      }
    }
    codes.add(codeKey);
    fileDescToCodes.set(descKey, codes);
    if (!fileDescDisplay.has(descKey)) fileDescDisplay.set(descKey, rawDesc);
  });

  return { sameCodeDiffDesc, sameDescDiffCode };
}
