import React, { useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Edit3, RefreshCw } from 'lucide-react';
import { BomItem, MaterialCategory, RawMaterial } from '../types/inventory';
import {
  CatalogMismatchIssue,
  detectCatalogAndBomMismatches,
} from '../utils/materialMismatches';

interface MaterialMismatchBannerProps {
  materials: RawMaterial[];
  bomItems: BomItem[];
  isAdmin: boolean;
  onEditMaterial?: (material: RawMaterial) => void;
  onSyncMasterDescToBom?: (code: string) => void;
  onEditBomCodeDescription?: (target: {
    code: string;
    description: string;
    category: MaterialCategory;
    materialId?: string;
  }) => void;
}

export const MaterialMismatchBanner: React.FC<MaterialMismatchBannerProps> = ({
  materials,
  bomItems,
  isAdmin,
  onEditMaterial,
  onSyncMasterDescToBom,
  onEditBomCodeDescription,
}) => {
  const [expanded, setExpanded] = useState(true);

  const issues = useMemo<CatalogMismatchIssue[]>(
    () => (isAdmin ? detectCatalogAndBomMismatches(materials, bomItems) : []),
    [isAdmin, materials, bomItems]
  );

  if (!isAdmin || issues.length === 0) return null;

  const materialById = new Map(materials.map((m) => [m.id, m]));
  const materialByCode = new Map(materials.map((m) => [m.sku.trim().toUpperCase(), m]));

  const sameCodeCount = issues.filter((i) => i.kind === 'SAME_CODE_DIFF_DESC').length;
  const sameDescCount = issues.filter((i) => i.kind === 'SAME_DESC_DIFF_CODE').length;

  return (
    <div className="bg-amber-50 border border-amber-300 rounded-lg overflow-hidden">
      <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-amber-950">
                Admin Alert: {issues.length} RM / FG Code &amp; Description Mismatch
                {issues.length > 1 ? 'es' : ''} Detected
              </span>
              {sameCodeCount > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-red-100 text-red-800 border border-red-200 rounded">
                  {sameCodeCount} Same Code · Diff Desc
                </span>
              )}
              {sameDescCount > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-amber-100 text-amber-900 border border-amber-300 rounded">
                  {sameDescCount} Same Desc · Diff Code
                </span>
              )}
            </div>
            <p className="text-xs text-amber-900/90 mt-0.5">
              Please review the conflicting codes or descriptions below and edit them accordingly
              to keep RM, FG, and BOM records consistent.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-900 bg-white border border-amber-300 rounded-md hover:bg-amber-100/70 transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <span>{expanded ? 'Hide Details' : `View Details (${issues.length})`}</span>
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {expanded && (
        <div className="border-t border-amber-200 bg-white divide-y divide-amber-100 max-h-72 overflow-y-auto">
          {issues.map((issue) => {
            const hasCatalogEntry = issue.variants.some((v) => v.source === 'CATALOG');
            const hasBomEntry = issue.variants.some((v) => v.source !== 'CATALOG');

            return (
              <div
                key={issue.id}
                className="px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded border ${
                        issue.kind === 'SAME_CODE_DIFF_DESC'
                          ? 'bg-red-50 text-red-800 border-red-200'
                          : 'bg-amber-50 text-amber-900 border-amber-300'
                      }`}
                    >
                      {issue.kind === 'SAME_CODE_DIFF_DESC'
                        ? 'SAME CODE · DIFF DESC'
                        : 'SAME DESC · DIFF CODE'}
                    </span>
                    <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-slate-100 text-slate-700 border border-slate-200 rounded">
                      {issue.categoryScope === 'MIXED' ? 'RM & FG' : issue.categoryScope}
                    </span>
                    <span className="font-semibold text-slate-900">{issue.title}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-700">
                    {issue.variants.map((v, idx) => (
                      <span
                        key={`${issue.id}-${v.source}-${v.code}-${idx}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-50 border border-slate-200 rounded"
                      >
                        <span className="font-mono text-[10px] text-slate-500">
                          {v.source === 'CATALOG'
                            ? 'Master'
                            : v.bomContext || 'BOM'}
                          :
                        </span>
                        <span className="font-mono font-semibold text-slate-900">{v.code}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-800">{v.description}</span>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {issue.kind === 'SAME_CODE_DIFF_DESC' &&
                    hasCatalogEntry &&
                    hasBomEntry &&
                    onSyncMasterDescToBom && (
                      <button
                        type="button"
                        onClick={() => onSyncMasterDescToBom(issue.keyLabel)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 whitespace-nowrap"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Sync Master → BOM</span>
                      </button>
                    )}

                  {onEditMaterial &&
                    Array.from(
                      new Map(
                        issue.variants
                          .map((v) => {
                            const mat =
                              (v.materialId && materialById.get(v.materialId)) ||
                              materialByCode.get(v.code.toUpperCase());
                            return mat ? [mat.id, mat] : null;
                          })
                          .filter((x): x is [string, RawMaterial] => x !== null)
                      ).values()
                    ).map((mat) => (
                      <button
                        key={mat.id}
                        type="button"
                        onClick={() => onEditMaterial(mat)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-red-800 bg-red-50 border border-red-200 rounded hover:bg-red-100 whitespace-nowrap"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Edit {mat.sku}</span>
                      </button>
                    ))}

                  {onEditBomCodeDescription &&
                    issue.variants
                      .filter((v) => v.source !== 'CATALOG')
                      .slice(0, 2)
                      .map((v, idx) => (
                        <button
                          key={`bom-edit-${v.code}-${idx}`}
                          type="button"
                          onClick={() =>
                            onEditBomCodeDescription({
                              code: v.code,
                              description: v.description,
                              category: v.category,
                              materialId: v.materialId,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 border border-slate-300 rounded hover:bg-slate-200 whitespace-nowrap"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Rename {v.code} in BOM</span>
                        </button>
                      ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
