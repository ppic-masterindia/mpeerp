import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  Edit3,
  PackagePlus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { BomItem, RawMaterial, Role, SalesOrder } from '../types/inventory';
import { hasRoleOrAdmin, resolveRoles } from '../utils/accessControl';
import { isFinishedGood } from '../utils/locations';
import {
  detectCatalogAndBomMismatches,
  normalizeItemCode,
  normalizeItemDescription,
} from '../utils/materialMismatches';
import { evaluateMaterialMsl } from '../utils/msl';
import {
  exportMaterialsListExcel,
  formatCurrencyINR,
  formatNumber,
  formatTimestamp,
} from '../utils/storage';
import { buildLatestFgSalesPriceMap, getEffectiveUnitPrice } from '../utils/valuation';
import { MaterialMismatchBanner } from './MaterialMismatchBanner';
import { PaginationBar } from './PaginationBar';

interface MaterialsListProps {
  materials: RawMaterial[];
  bomItems?: BomItem[];
  salesOrders?: SalesOrder[];
  role: Role;
  roles?: Role[];
  onAddMaterial: () => void;
  onEditMaterial: (material: RawMaterial) => void;
  onDeleteMaterial: (material: RawMaterial) => void;
  onQuickInward: (materialId: string) => void;
  onSyncMasterDescToBom?: (code: string) => void;
  onUpdateMsl?: (materialId: string, nextMsl?: number) => void;
}

type CatalogFilter = 'all' | 'in_stock' | 'zero_stock' | 'below_msl';

export const MaterialsList: React.FC<MaterialsListProps> = ({
  materials,
  bomItems = [],
  salesOrders = [],
  role,
  roles,
  onAddMaterial,
  onEditMaterial,
  onDeleteMaterial,
  onQuickInward,
  onSyncMasterDescToBom,
  onUpdateMsl,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearch = useDeferredValue(searchQuery);
  const [filter, setFilter] = useState<CatalogFilter>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [editingMslId, setEditingMslId] = useState<string | null>(null);
  const [mslDraft, setMslDraft] = useState('');

  const userRoles = resolveRoles(role, roles);
  const isAdmin = userRoles.includes('admin');
  const canMove = hasRoleOrAdmin(userRoles, 'store');
  const canEditMsl = hasRoleOrAdmin(userRoles, 'planning', 'store', 'warehouse');

  const fgSalesPriceMap = useMemo(
    () => buildLatestFgSalesPriceMap(salesOrders),
    [salesOrders]
  );

  const stats = useMemo(() => {
    const totalCount = materials.length;
    let inStockCount = 0;
    let belowMslCount = 0;
    let sumPrice = 0;
    let minPrice =
      totalCount > 0 ? getEffectiveUnitPrice(materials[0], fgSalesPriceMap).unitPrice : 0;
    let maxPrice = minPrice;

    for (let i = 0; i < totalCount; i += 1) {
      const m = materials[i];
      const rate = getEffectiveUnitPrice(m, fgSalesPriceMap).unitPrice;
      if (m.currentStock > 0 || (m.qualityInspectionQty || 0) > 0 || (m.blocLocQty || 0) > 0) {
        inStockCount += 1;
      }
      if (evaluateMaterialMsl(m).isBelowMsl) {
        belowMslCount += 1;
      }
      sumPrice += rate;
      if (rate < minPrice) minPrice = rate;
      if (rate > maxPrice) maxPrice = rate;
    }

    const zeroStockCount = totalCount - inStockCount;
    const avgPrice = totalCount > 0 ? sumPrice / totalCount : 0;

    return {
      totalCount,
      inStockCount,
      zeroStockCount,
      belowMslCount,
      avgPrice,
      minPrice,
      maxPrice,
    };
  }, [materials, fgSalesPriceMap]);

  const filteredMaterials = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return materials.filter((m) => {
      const hasStock =
        m.currentStock > 0 || (m.qualityInspectionQty || 0) > 0 || (m.blocLocQty || 0) > 0;
      if (filter === 'in_stock' && !hasStock) return false;
      if (filter === 'zero_stock' && hasStock) return false;
      if (filter === 'below_msl' && !evaluateMaterialMsl(m).isBelowMsl) return false;
      if (!q) return true;
      return m.sku.toLowerCase().includes(q) || m.name.toLowerCase().includes(q);
    });
  }, [materials, deferredSearch, filter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearch, filter, pageSize]);

  const paginatedMaterials = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredMaterials.slice(start, start + pageSize);
  }, [filteredMaterials, currentPage, pageSize]);

  const mismatchHighlights = useMemo(() => {
    const codes = new Set<string>();
    const descs = new Set<string>();
    if (!isAdmin) return { codes, descs };
    const issues = detectCatalogAndBomMismatches(materials, bomItems);
    issues.forEach((issue) => {
      if (issue.kind === 'SAME_CODE_DIFF_DESC') {
        codes.add(normalizeItemCode(issue.keyLabel));
      } else {
        descs.add(normalizeItemDescription(issue.keyLabel));
      }
      issue.variants.forEach((v) => {
        codes.add(normalizeItemCode(v.code));
      });
    });
    return { codes, descs };
  }, [isAdmin, materials, bomItems]);

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Total Materials Catalog</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {stats.totalCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {stats.inStockCount} with stock · {stats.zeroStockCount} zero balance
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Average Unit Price</div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatCurrencyINR(stats.avgPrice)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Across all registered RM codes</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Unit Price Range</div>
          <div className="mt-1.5 text-xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatCurrencyINR(stats.minPrice)} – {formatCurrencyINR(stats.maxPrice)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Lowest to highest RM unit rate</div>
        </div>
      </div>

      {/* Admin Mismatch Alert Banner (Same Code / Different Desc or Same Desc / Different Code) */}
      <MaterialMismatchBanner
        materials={materials}
        bomItems={bomItems}
        isAdmin={isAdmin}
        onEditMaterial={onEditMaterial}
        onSyncMasterDescToBom={onSyncMasterDescToBom}
      />

      {/* Search, Filter & Materials Price Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search RM code or description..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                aria-label="Search materials list"
              />
            </div>

            <div className="inline-flex flex-wrap items-center p-1 bg-slate-100 rounded-md border border-slate-200 self-start sm:self-auto">
              {(
                [
                  { id: 'all', label: `All (${stats.totalCount})` },
                  { id: 'in_stock', label: `In Stock (${stats.inStockCount})` },
                  { id: 'zero_stock', label: `Zero Stock (${stats.zeroStockCount})` },
                  { id: 'below_msl', label: `Below MSL (${stats.belowMslCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    filter === tab.id
                      ? tab.id === 'below_msl'
                        ? 'bg-red-700 text-white shadow-xs'
                        : 'bg-white text-slate-900 shadow-xs'
                      : tab.id === 'below_msl' && stats.belowMslCount > 0
                        ? 'text-red-700 hover:text-red-800'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => exportMaterialsListExcel(filteredMaterials, salesOrders, bomItems)}
              title="Export Materials List table exactly as displayed"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Excel</span>
            </button>

            {isAdmin && (
              <button
                type="button"
                onClick={onAddMaterial}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-red-700 rounded-md hover:bg-red-800 transition-colors whitespace-nowrap shrink-0"
              >
                <PackagePlus className="w-3.5 h-3.5" />
                <span>Add Material</span>
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4 whitespace-nowrap">RM / FG Code</th>
                <th className="py-3 px-4">Description</th>
                <th className="py-3 px-4 whitespace-nowrap">UOM</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Unit Price (INR)</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Current Stock</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">MSL (Min Stock)</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Quality Insp.</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Bloc Loc</th>
                <th className="py-3 px-4 whitespace-nowrap">BOM Usage</th>
                <th className="py-3 px-4 whitespace-nowrap">Last Updated By</th>
                {canMove && (
                  <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filteredMaterials.length === 0 ? (
                <tr>
                  <td colSpan={canMove ? 11 : 10} className="py-12 px-4 text-center">
                    <div className="text-sm font-medium text-slate-700">
                      No raw materials match your search or filter.
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      Clear the search query or switch to All to view every registered raw material.
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedMaterials.map((mat) => {
                  const qiQty = mat.qualityInspectionQty || 0;
                  const blocQty = mat.blocLocQty || 0;
                  const isFg = isFinishedGood(mat);
                  const mslStatus = evaluateMaterialMsl(mat);
                  const isEditingMsl = editingMslId === mat.id;
                  const matSkuUpper = mat.sku.toUpperCase();
                  const hasMismatch =
                    isAdmin &&
                    (mismatchHighlights.codes.has(normalizeItemCode(mat.sku)) ||
                      mismatchHighlights.descs.has(normalizeItemDescription(mat.name)));
                  const linkedBoms = bomItems.filter((b) =>
                    isFg
                      ? b.fgMaterialId === mat.id || b.fgCode.toUpperCase() === matSkuUpper
                      : b.rmMaterialId === mat.id || b.rmCode.toUpperCase() === matSkuUpper
                  );
                  return (
                    <tr
                      key={mat.id}
                      className={`transition-colors ${
                        hasMismatch
                          ? 'bg-amber-50/40 hover:bg-amber-50/70'
                          : mslStatus.isBelowMsl
                            ? 'bg-red-50/30 hover:bg-red-50/60'
                            : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-3 px-4 font-mono text-xs font-medium text-slate-800 whitespace-nowrap align-top">
                        <div>{mat.sku}</div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-[10px] text-slate-400 font-sans">
                            {isFg ? 'FG' : 'RM'}
                          </span>
                          {hasMismatch && (
                            <span className="px-1 py-0.2 text-[9px] font-mono font-semibold text-amber-900 bg-amber-100 border border-amber-300 rounded">
                              MISMATCH
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top min-w-[210px]">
                        <div className="font-medium text-slate-900">{mat.name}</div>
                      </td>

                      <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap align-top">
                        {mat.unit}
                      </td>

                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap align-top">
                        {(() => {
                          const priceInfo = getEffectiveUnitPrice(mat, fgSalesPriceMap);
                          return (
                            <>
                              <div className="font-semibold text-slate-900">
                                {formatCurrencyINR(priceInfo.unitPrice)}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {isFg && priceInfo.source === 'SALES_ORDER'
                                  ? `SO Rate · ${priceInfo.soNumber}`
                                  : `per ${mat.unit}`}
                              </div>
                            </>
                          );
                        })()}
                      </td>

                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap align-top">
                        <div
                          className={
                            mslStatus.basisStock > 0
                              ? 'font-semibold text-slate-900'
                              : 'text-slate-400'
                          }
                        >
                          {formatNumber(mslStatus.basisStock)}
                        </div>
                        <div className="text-[10px] font-sans text-slate-500 mt-0.5">
                          {mslStatus.basisLocation} ({isFg ? 'Warehouse' : 'Store'})
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap align-top">
                        {isEditingMsl && onUpdateMsl ? (
                          <div className="inline-flex items-center justify-end gap-1">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={mslDraft}
                              onChange={(e) => setMslDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  const num = mslDraft.trim() === '' ? undefined : Number(mslDraft);
                                  onUpdateMsl(
                                    mat.id,
                                    num !== undefined && Number.isFinite(num) && num > 0
                                      ? num
                                      : undefined
                                  );
                                  setEditingMslId(null);
                                } else if (e.key === 'Escape') {
                                  setEditingMslId(null);
                                }
                              }}
                              placeholder="Optional"
                              className="w-20 px-1.5 py-0.5 text-xs font-mono text-right border border-red-400 rounded bg-white focus:outline-none focus:border-red-600"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const num = mslDraft.trim() === '' ? undefined : Number(mslDraft);
                                onUpdateMsl(
                                  mat.id,
                                  num !== undefined && Number.isFinite(num) && num > 0
                                    ? num
                                    : undefined
                                );
                                setEditingMslId(null);
                              }}
                              title="Save MSL"
                              className="p-1 text-emerald-700 hover:bg-emerald-50 rounded"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingMslId(null)}
                              title="Cancel"
                              className="p-1 text-slate-500 hover:bg-slate-100 rounded"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div>
                            <div className="inline-flex items-center justify-end gap-1">
                              {mslStatus.hasMsl && mslStatus.msl !== undefined ? (
                                <span
                                  className={`font-semibold ${
                                    mslStatus.isBelowMsl ? 'text-red-700' : 'text-slate-900'
                                  }`}
                                >
                                  {formatNumber(mslStatus.msl)}
                                </span>
                              ) : (
                                <span className="text-xs font-sans text-slate-400">Optional</span>
                              )}
                              {canEditMsl && onUpdateMsl && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMslId(mat.id);
                                    setMslDraft(
                                      mslStatus.msl !== undefined ? String(mslStatus.msl) : ''
                                    );
                                  }}
                                  title="Update MSL (Minimum Stock Level)"
                                  className="p-0.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                            <div className="text-[10px] font-sans mt-0.5">
                              {mslStatus.isBelowMsl ? (
                                <span className="font-semibold text-red-700">
                                  Below by {formatNumber(mslStatus.shortageQty)}
                                </span>
                              ) : (
                                <span className="text-slate-400">
                                  Basis: {mslStatus.basisLocation}
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap align-top">
                        <span
                          className={qiQty > 0 ? 'font-semibold text-amber-700' : 'text-slate-400'}
                        >
                          {formatNumber(qiQty)}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap align-top">
                        <span
                          className={blocQty > 0 ? 'font-semibold text-red-700' : 'text-slate-400'}
                        >
                          {formatNumber(blocQty)}
                        </span>
                      </td>

                      <td className="py-3 px-4 align-top min-w-[170px] text-xs">
                        {linkedBoms.length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : isFg ? (
                          <span className="font-mono text-[11px] font-semibold text-indigo-700">
                            {linkedBoms.length} RM component{linkedBoms.length > 1 ? 's' : ''}
                          </span>
                        ) : (
                          <div className="space-y-0.5 font-mono text-[11px]">
                            {linkedBoms.slice(0, 2).map((b) => (
                              <div key={b.id} className="text-slate-700 truncate max-w-[190px]">
                                <span className="font-semibold text-slate-900">{b.fgCode}</span>:{' '}
                                {Number(b.qtyPerUnit.toFixed(4))} {b.uom}
                              </div>
                            ))}
                            {linkedBoms.length > 2 && (
                              <div className="text-[10px] text-slate-500">
                                +{linkedBoms.length - 2} more FG(s)
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <div className="text-xs font-medium text-slate-800">{mat.lastUpdatedBy}</div>
                        <div className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                          {formatTimestamp(mat.lastUpdatedAt)}
                        </div>
                      </td>

                      {canMove && (
                        <td className="py-3 px-4 text-right align-top whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => onQuickInward(mat.id)}
                              title="Record 101 Inward Receipt"
                              className="px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 transition-colors whitespace-nowrap"
                            >
                              + In
                            </button>
                            {isAdmin && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onEditMaterial(mat)}
                                  title="Edit Material / Unit Price"
                                  className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded border border-transparent hover:border-slate-200 transition-colors"
                                  aria-label={`Edit ${mat.sku}`}
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteMaterial(mat)}
                                  title="Delete Raw Material"
                                  className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded border border-transparent hover:border-red-200 transition-colors"
                                  aria-label={`Delete ${mat.sku}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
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
          totalItems={filteredMaterials.length}
          currentPage={currentPage}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          itemLabel="materials"
        />
      </div>
    </div>
  );
};
