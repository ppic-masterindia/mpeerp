import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Ban,
  BookmarkCheck,
  CalendarRange,
  Check,
  ClipboardCheck,
  Download,
  Edit3,
  Factory,
  Lock,
  MapPin,
  PackagePlus,
  Search,
  Trash2,
  Truck,
  Undo2,
  Warehouse,
  X,
} from 'lucide-react';
import {
  BomItem,
  FactoryLocationCode,
  RawMaterial,
  Role,
  SalesOrder,
  Transaction,
} from '../types/inventory';
import { hasRole, resolveRoles } from '../utils/accessControl';
import {
  buildLocationAgingMap,
  formatAgingDaysText,
  getMaterialLocationAging,
} from '../utils/aging';
import {
  FACTORY_LOCATIONS,
  FACTORY_LOCATION_LIST,
  getLocationQty,
  hasAnyStockAtLocation,
  isFinishedGood,
} from '../utils/locations';
import { evaluateMaterialMsl } from '../utils/msl';
import {
  exportLocationInventoryExcel,
  formatCurrencyINR,
  formatNumber,
  formatTimestamp,
} from '../utils/storage';
import { buildLatestFgSalesPriceMap, getEffectiveUnitPrice } from '../utils/valuation';
import { MaterialMismatchBanner } from './MaterialMismatchBanner';
import { ParsedPriceUpdate, ParsedStockUpdate, PriceUploadPanel } from './PriceUploadPanel';
import { PaginationBar } from './PaginationBar';

interface InventoryTableProps {
  materials: RawMaterial[];
  bomItems?: BomItem[];
  salesOrders?: SalesOrder[];
  transactions?: Transaction[];
  role: Role;
  roles?: Role[];
  canApproveQuality: boolean;
  onAddMaterial: () => void;
  onEditMaterial: (material: RawMaterial) => void;
  onDeleteMaterial: (material: RawMaterial) => void;
  onApproveQuality: (material: RawMaterial, location: FactoryLocationCode) => void;
  onRejectMaterial: (material: RawMaterial) => void;
  onReturnToSupplier: (material: RawMaterial) => void;
  onQuickInward: (materialId: string) => void;
  onQuickOutward: (materialId: string) => void;
  onNavigateInward: () => void;
  onNavigateQualityApproval: (location?: FactoryLocationCode) => void;
  onNavigateOutward: () => void;
  onNavigateStoreMovement: () => void;
  onNavigateFgTransfer: () => void;
  onNavigateWarehouseOps: () => void;
  onNavigatePlanningPo: (materialId?: string) => void;
  onBulkPriceUpdate: (updates: ParsedPriceUpdate[], fileName: string) => void;
  onBulkStockUpdate: (updates: ParsedStockUpdate[], fileName: string) => void;
  onRequestClearAllData?: () => void;
  onSyncMasterDescToBom?: (code: string) => void;
  onUpdateMsl?: (materialId: string, nextMsl?: number) => void;
  onManageMpkwReserve?: (material: RawMaterial) => void;
}

type StockFilter =
  | 'all'
  | 'quality_inspection'
  | 'reserve'
  | 'rejected'
  | 'return'
  | 'below_msl'
  | 'aging_30_plus';

function defaultLocationForRole(role: Role): FactoryLocationCode {
  if (role === 'production') return 'MPKP';
  if (role === 'warehouse') return 'MPKW';
  return 'MPKS';
}

export const InventoryTable: React.FC<InventoryTableProps> = ({
  materials,
  bomItems = [],
  salesOrders = [],
  transactions = [],
  role,
  roles,
  canApproveQuality,
  onAddMaterial,
  onEditMaterial,
  onDeleteMaterial,
  onApproveQuality,
  onRejectMaterial,
  onReturnToSupplier,
  onQuickInward,
  onQuickOutward,
  onNavigateInward,
  onNavigateQualityApproval,
  onNavigateOutward,
  onNavigateStoreMovement,
  onNavigateFgTransfer,
  onNavigateWarehouseOps,
  onNavigatePlanningPo,
  onBulkPriceUpdate,
  onBulkStockUpdate,
  onRequestClearAllData,
  onSyncMasterDescToBom,
  onUpdateMsl,
  onManageMpkwReserve,
}) => {
  const [activeLocation, setActiveLocation] = useState<FactoryLocationCode>(() =>
    defaultLocationForRole(role)
  );
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearch = useDeferredValue(searchQuery);
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [editingMslId, setEditingMslId] = useState<string | null>(null);
  const [mslDraft, setMslDraft] = useState('');

  useEffect(() => {
    setActiveLocation(defaultLocationForRole(role));
    setStockFilter('all');
  }, [role]);

  useEffect(() => {
    setStockFilter('all');
    setCurrentPage(1);
  }, [activeLocation]);

  const locationCounts = useMemo(() => {
    let mpks = 0;
    let mpkp = 0;
    let mpkw = 0;
    for (let i = 0; i < materials.length; i += 1) {
      const m = materials[i];
      if (hasAnyStockAtLocation(m, 'MPKS')) mpks += 1;
      if (hasAnyStockAtLocation(m, 'MPKP')) mpkp += 1;
      if (hasAnyStockAtLocation(m, 'MPKW')) mpkw += 1;
    }
    return { MPKS: mpks, MPKP: mpkp, MPKW: mpkw };
  }, [materials]);

  const visibleMaterials = useMemo(() => {
    return materials.filter((m) => hasAnyStockAtLocation(m, activeLocation));
  }, [materials, activeLocation]);

  const fgSalesPriceMap = useMemo(
    () => buildLatestFgSalesPriceMap(salesOrders),
    [salesOrders]
  );

  const agingMap = useMemo(
    () => buildLocationAgingMap(materials, transactions),
    [materials, transactions]
  );

  const stats = useMemo(() => {
    let unrestrictedCount = 0;
    let unrestrictedValue = 0;
    let qiSkuCount = 0;
    let qiTotalValue = 0;
    let reserveSkuCount = 0;
    let reserveTotalValue = 0;
    let blocSkuCount = 0;
    let blocLocTotalValue = 0;
    let returnSkuCount = 0;
    let returnTotalValue = 0;
    let belowMslCount = 0;
    let aging30PlusCount = 0;

    for (let i = 0; i < visibleMaterials.length; i += 1) {
      const m = visibleMaterials[i];
      const rate = getEffectiveUnitPrice(m, fgSalesPriceMap).unitPrice;
      const uQty = getLocationQty(m, activeLocation, 'UNRESTRICTED');
      const qiQty =
        activeLocation === 'MPKW' ? 0 : getLocationQty(m, activeLocation, 'QUAL_INS');
      const resQty =
        activeLocation === 'MPKW' ? getLocationQty(m, 'MPKW', 'RESERVE') : 0;
      const blocQty = getLocationQty(m, activeLocation, 'BLOC_LOC');
      const retQty =
        activeLocation === 'MPKW' ? getLocationQty(m, 'MPKW', 'RETURN') : 0;

      if (uQty > 0) unrestrictedCount += 1;
      unrestrictedValue += uQty * rate;
      if (qiQty > 0) {
        qiSkuCount += 1;
        qiTotalValue += qiQty * rate;
      }
      if (resQty > 0) {
        reserveSkuCount += 1;
        reserveTotalValue += resQty * rate;
      }
      if (blocQty > 0) {
        blocSkuCount += 1;
        blocLocTotalValue += blocQty * rate;
      }
      if (retQty > 0) {
        returnSkuCount += 1;
        returnTotalValue += retQty * rate;
      }
      if (evaluateMaterialMsl(m).isBelowMsl) {
        belowMslCount += 1;
      }
      if (getMaterialLocationAging(agingMap, m, activeLocation).daysIdle > 30) {
        aging30PlusCount += 1;
      }
    }
    return {
      totalSkus: visibleMaterials.length,
      unrestrictedCount,
      unrestrictedValue,
      qiSkuCount,
      qiTotalValue,
      reserveSkuCount,
      reserveTotalValue,
      blocSkuCount,
      blocLocTotalValue,
      returnSkuCount,
      returnTotalValue,
      belowMslCount,
      aging30PlusCount,
    };
  }, [visibleMaterials, activeLocation, fgSalesPriceMap, agingMap]);

  const filteredMaterials = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return visibleMaterials.filter((m) => {
      if (
        stockFilter === 'quality_inspection' &&
        (activeLocation === 'MPKW' || getLocationQty(m, activeLocation, 'QUAL_INS') <= 0)
      ) {
        return false;
      }
      if (
        stockFilter === 'reserve' &&
        (activeLocation !== 'MPKW' || getLocationQty(m, 'MPKW', 'RESERVE') <= 0)
      ) {
        return false;
      }
      if (stockFilter === 'rejected' && getLocationQty(m, activeLocation, 'BLOC_LOC') <= 0) {
        return false;
      }
      if (
        stockFilter === 'return' &&
        (activeLocation !== 'MPKW' || getLocationQty(m, 'MPKW', 'RETURN') <= 0)
      ) {
        return false;
      }
      if (stockFilter === 'below_msl' && !evaluateMaterialMsl(m).isBelowMsl) {
        return false;
      }
      if (
        stockFilter === 'aging_30_plus' &&
        getMaterialLocationAging(agingMap, m, activeLocation).daysIdle <= 30
      ) {
        return false;
      }
      if (!q) return true;
      const partyMatch =
        activeLocation === 'MPKW' &&
        (m.mpkwReservations || []).some(
          (r) =>
            r.customer.toLowerCase().includes(q) ||
            (r.soNumber || '').toLowerCase().includes(q) ||
            (r.remarks || '').toLowerCase().includes(q)
        );
      return m.sku.toLowerCase().includes(q) || m.name.toLowerCase().includes(q) || partyMatch;
    });
  }, [visibleMaterials, deferredSearch, stockFilter, activeLocation, agingMap]);

  useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearch, stockFilter, pageSize]);

  const paginatedMaterials = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredMaterials.slice(start, start + pageSize);
  }, [filteredMaterials, currentPage, pageSize]);

  const userRoles = resolveRoles(role, roles);
  const isAdmin = hasRole(userRoles, 'admin');
  const isStore = hasRole(userRoles, 'store');
  const isQuality = hasRole(userRoles, 'quality');
  const isProduction = hasRole(userRoles, 'production');
  const isWarehouse = hasRole(userRoles, 'warehouse');
  const isPlanning = hasRole(userRoles, 'planning');
  const isViewer = userRoles.length === 1 && userRoles[0] === 'viewer';
  const canEditMsl = isAdmin || isPlanning || isStore || isWarehouse;

  const activeLocMeta = FACTORY_LOCATIONS[activeLocation];

  return (
    <div className="space-y-5">
      {/* Factory Location Switcher (MPKS · MPKP · MPKW) */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <MapPin className="w-4 h-4 text-red-700 shrink-0" />
            <span>Factory Location Control</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1 lg:max-w-3xl">
            {FACTORY_LOCATION_LIST.map((loc) => {
              const selected = activeLocation === loc.code;
              const count = locationCounts[loc.code];
              return (
                <button
                  key={loc.code}
                  type="button"
                  onClick={() => setActiveLocation(loc.code)}
                  className={`text-left px-3.5 py-2.5 rounded-lg border transition-all ${
                    selected
                      ? 'bg-[#0B1220] text-white border-red-600 shadow-xs'
                      : 'bg-slate-50/80 text-slate-800 border-slate-200 hover:bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold tracking-wide">{loc.code}</span>
                    <span
                      className={`font-mono text-[11px] font-semibold tabular-nums ${
                        selected ? 'text-red-400' : 'text-slate-500'
                      }`}
                    >
                      {count} SKUs
                    </span>
                  </div>
                  <div
                    className={`text-xs font-medium mt-0.5 ${
                      selected ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    {loc.department}
                  </div>
                  <div
                    className={`text-[10px] font-mono mt-1 truncate ${
                      selected ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {loc.subLocations.map((s) => s.label).join(' · ')}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* KPI Summary Strip (Adapts to Active Factory Location) */}
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          activeLocation === 'MPKW' ? 'xl:grid-cols-5' : 'xl:grid-cols-4'
        } gap-3.5`}
      >
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Active SKUs · {activeLocMeta.code} ({activeLocMeta.department})
          </div>
          <div className="mt-1.5 text-2xl font-display font-semibold text-slate-900 font-mono tabular-nums">
            {stats.totalSkus}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {activeLocation === 'MPKW'
              ? `${stats.unrestrictedCount} open · ${stats.reserveSkuCount} reserved · ${stats.blocSkuCount} bloc · ${stats.returnSkuCount} return`
              : `${stats.unrestrictedCount} unrestricted · ${stats.qiSkuCount} in qual ins · ${stats.blocSkuCount} bloc loc`}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {activeLocMeta.code} / UNRESTRICTED Value
          </div>
          <div className="mt-1.5 text-2xl font-display font-semibold text-slate-900 font-mono tabular-nums">
            {formatCurrencyINR(stats.unrestrictedValue)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Current Stock valuation</div>
        </div>

        {activeLocation === 'MPKW' && (
          <div className="bg-white border border-indigo-200 rounded-xl p-4 shadow-2xs">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-700">
              MPKW / RESERVE Value
            </div>
            <div
              className={`mt-1.5 text-2xl font-display font-semibold font-mono tabular-nums ${
                stats.reserveTotalValue > 0 ? 'text-indigo-700' : 'text-slate-900'
              }`}
            >
              {formatCurrencyINR(stats.reserveTotalValue)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {stats.reserveSkuCount > 0
                ? `${stats.reserveSkuCount} FG SKU(s) reserved for parties`
                : 'No party-reserved FG stock'}
            </div>
          </div>
        )}

        {activeLocation !== 'MPKW' ? (
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {activeLocMeta.code} / QUAL INS Value
              {activeLocation === 'MPKP' ? ' (FG Only)' : ''}
            </div>
            <div
              className={`mt-1.5 text-2xl font-display font-semibold font-mono tabular-nums ${
                stats.qiTotalValue > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {formatCurrencyINR(stats.qiTotalValue)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {activeLocation === 'MPKP'
                ? stats.qiSkuCount > 0
                  ? `${stats.qiSkuCount} FG SKU(s) awaiting Final QC approval`
                  : 'Reserved strictly for Finished Goods (FG)'
                : stats.qiSkuCount > 0
                  ? `${stats.qiSkuCount} newly inwarded RM(s) awaiting QC approval`
                  : 'No newly inwarded stock pending QC'}
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              MPKW / BLOC LOC Value
            </div>
            <div
              className={`mt-1.5 text-2xl font-display font-semibold font-mono tabular-nums ${
                stats.blocLocTotalValue > 0 ? 'text-red-700' : 'text-slate-900'
              }`}
            >
              {formatCurrencyINR(stats.blocLocTotalValue)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {stats.blocSkuCount > 0
                ? `${stats.blocSkuCount} FG SKU(s) quarantined in Warehouse`
                : 'Zero blocked stock in MPKW'}
            </div>
          </div>
        )}

        {activeLocation !== 'MPKW' ? (
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {activeLocMeta.code} / BLOC LOC Value
              {activeLocation === 'MPKS' ? ' (Rejected)' : ''}
            </div>
            <div
              className={`mt-1.5 text-2xl font-display font-semibold font-mono tabular-nums ${
                stats.blocLocTotalValue > 0 ? 'text-red-700' : 'text-slate-900'
              }`}
            >
              {formatCurrencyINR(stats.blocLocTotalValue)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {stats.blocSkuCount > 0
                ? `${stats.blocSkuCount} item(s) held in ${activeLocMeta.code} Bloc Loc`
                : `Zero rejected stock in ${activeLocMeta.code}`}
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              MPKW / RETURN Value (Customer)
            </div>
            <div
              className={`mt-1.5 text-2xl font-display font-semibold font-mono tabular-nums ${
                stats.returnTotalValue > 0 ? 'text-orange-700' : 'text-slate-900'
              }`}
            >
              {formatCurrencyINR(stats.returnTotalValue)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {stats.returnSkuCount > 0
                ? `${stats.returnSkuCount} SKU(s) returned from customers`
                : 'No customer returns held'}
            </div>
          </div>
        )}
      </div>

      {/* Department-Specific Action Banner */}
      {isStore && (
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Store Movement Desk · Factory Location MPKS
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              101 Inward posts to <strong>MPKS / QUAL INS</strong> (Newly Inwarded). Once Quality
              clears 321 to <strong>MPKS / UNRESTRICTED</strong>, issue 261 directly into{' '}
              <strong>MPKP / UNRESTRICTED</strong> or return 122 rejects from{' '}
              <strong>MPKS / BLOC LOC</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onNavigateInward}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              <span>101 Inward (MPKS)</span>
            </button>
            <button
              type="button"
              onClick={onNavigateOutward}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-800 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowUpFromLine className="w-3.5 h-3.5" />
              <span>261 Issue (MPKS → MPKP)</span>
            </button>
            <button
              type="button"
              onClick={onNavigateStoreMovement}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>Store Movements</span>
            </button>
          </div>
        </div>
      )}

      {isQuality && (
        <div className="bg-white border border-teal-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Quality Inspection Gate · MPKS (RM Inward) &amp; MPKP (ONLY FOR FG)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Approve cleared stock via MvT 321 (QUAL INS → UNRESTRICTED) or reject via MvT 350
              (QUAL INS → BLOC LOC) across both Store (MPKS) and Production FG (MPKP).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                onNavigateQualityApproval(activeLocation === 'MPKP' ? 'MPKP' : 'MPKS')
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>
                Open Quality Approval (321/350)
                {activeLocation !== 'MPKW' && stats.qiSkuCount > 0 ? ` · ${stats.qiSkuCount}` : ''}
              </span>
            </button>
          </div>
        </div>
      )}

      {isProduction && (
        <div className="bg-white border border-amber-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Production Shop-Floor Desk · Factory Location MPKP
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Post Finished Goods output (131) into{' '}
              <strong>MPKP / QUAL INS (ONLY FOR FG)</strong>, transfer QC-passed FG (311) to{' '}
              <strong>MPKW / UNRESTRICTED</strong>, or return surplus RM (262) back to MPKS.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onNavigateOutward}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-900 bg-teal-50 border border-teal-300 hover:bg-teal-100 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>262 Return to MPKS</span>
            </button>
            <button
              type="button"
              onClick={onNavigateFgTransfer}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-amber-700 hover:bg-amber-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>131 FG Receipt / 311 Transfer</span>
            </button>
          </div>
        </div>
      )}

      {isWarehouse && (
        <div className="bg-white border border-emerald-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Warehouse Finished Goods Desk · Factory Location MPKW
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Receive FG from Production (311: MPKP → MPKW / UNRESTRICTED), dispatch to customers
              (601), log customer returns (651 → <strong>MPKW / RETURN</strong>), and manage MPKW
              Bloc Loc.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onNavigateFgTransfer}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Warehouse className="w-3.5 h-3.5" />
              <span>311 Receive FG</span>
            </button>
            <button
              type="button"
              onClick={onNavigateWarehouseOps}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Truck className="w-3.5 h-3.5" />
              <span>601 Dispatch / 651 Return</span>
            </button>
          </div>
        </div>
      )}

      {isPlanning && (
        <div className="bg-white border border-indigo-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Planning &amp; MRP Procurement Desk
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Monitor MPKS Store, MPKP Production, and MPKW Warehouse stock levels to issue Phase 1
              Purchase Orders (POs) to approved vendors.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigatePlanningPo()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-700 hover:bg-indigo-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <CalendarRange className="w-3.5 h-3.5" />
              <span>Create Purchase Order (PO)</span>
            </button>
          </div>
        </div>
      )}

      {isViewer && (
        <div className="bg-slate-100 border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-sm text-slate-700">
            <Lock className="w-4 h-4 text-slate-500 shrink-0" />
            <span>
              Read-Only Mode active. Switch between MPKS, MPKP, and MPKW above to audit stock
              balances across all sub-locations.
            </span>
          </div>
        </div>
      )}

      {/* Admin Excel Upload Area (Multi-Location Stock & Unit Price) */}
      <PriceUploadPanel
        materials={materials}
        role={role}
        roles={userRoles}
        onApplyPriceUpdates={onBulkPriceUpdate}
        onApplyStockUpdates={onBulkStockUpdate}
        onRequestClearAllData={onRequestClearAllData}
      />

      {/* Admin Mismatch Alert Banner (Same Code / Different Desc or Same Desc / Different Code) */}
      <MaterialMismatchBanner
        materials={materials}
        bomItems={bomItems}
        isAdmin={isAdmin}
        onEditMaterial={onEditMaterial}
        onSyncMasterDescToBom={onSyncMasterDescToBom}
      />

      {/* Search, Filter & Table Container */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Search code or description in ${activeLocation}...`}
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                aria-label="Search materials"
              />
            </div>

            <div className="inline-flex flex-wrap items-center p-1 bg-slate-100 rounded-md border border-slate-200 self-start sm:self-auto">
              {(activeLocation === 'MPKW'
                ? ([
                    { id: 'all', label: 'All' },
                    { id: 'reserve', label: `Reserve (${stats.reserveSkuCount})` },
                    { id: 'rejected', label: `Bloc Loc (${stats.blocSkuCount})` },
                    { id: 'return', label: `Customer Return (${stats.returnSkuCount})` },
                    { id: 'below_msl', label: `Below MSL (${stats.belowMslCount})` },
                    { id: 'aging_30_plus', label: `Aging 30+d (${stats.aging30PlusCount})` },
                  ] as const)
                : ([
                    { id: 'all', label: 'All' },
                    {
                      id: 'quality_inspection',
                      label: `Qual Ins (${stats.qiSkuCount})`,
                    },
                    { id: 'rejected', label: `Bloc Loc (${stats.blocSkuCount})` },
                    { id: 'below_msl', label: `Below MSL (${stats.belowMslCount})` },
                    { id: 'aging_30_plus', label: `Aging 30+d (${stats.aging30PlusCount})` },
                  ] as const)
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStockFilter(tab.id)}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    stockFilter === tab.id
                      ? tab.id === 'below_msl'
                        ? 'bg-red-700 text-white shadow-2xs'
                        : tab.id === 'reserve'
                          ? 'bg-indigo-700 text-white shadow-2xs'
                          : tab.id === 'aging_30_plus'
                            ? 'bg-amber-700 text-white shadow-2xs'
                            : 'bg-white text-slate-900 shadow-2xs'
                      : tab.id === 'below_msl' && stats.belowMslCount > 0
                        ? 'text-red-700 hover:text-red-800'
                        : tab.id === 'reserve' && stats.reserveSkuCount > 0
                          ? 'text-indigo-700 hover:text-indigo-900'
                          : tab.id === 'aging_30_plus' && stats.aging30PlusCount > 0
                            ? 'text-amber-700 hover:text-amber-900'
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
              onClick={() =>
                exportLocationInventoryExcel(
                  filteredMaterials,
                  activeLocation,
                  salesOrders,
                  transactions
                )
              }
              title={`Export ${activeLocation} (${activeLocMeta.department}) table exactly as displayed`}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export {activeLocation} Excel</span>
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
              <tr className="bg-slate-50/90 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4 whitespace-nowrap">Code</th>
                <th className="py-3 px-4">Description</th>
                <th className="py-3 px-4 whitespace-nowrap">UOM</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  {activeLocation} · Unrestricted
                </th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Current Value</th>
                {activeLocation !== 'MPKW' ? (
                  <>
                    <th className="py-3 px-4 text-right whitespace-nowrap">
                      {activeLocation === 'MPKP' ? 'Qual Ins (FG Only)' : 'Qual Ins Qty'}
                    </th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Qual Ins Value</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Bloc Loc</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Bloc Loc Value</th>
                  </>
                ) : (
                  <>
                    <th className="py-3 px-4 text-right whitespace-nowrap">
                      MPKW · Reserve (Party)
                    </th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">MPKW · Bloc Loc</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Bloc Loc Value</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">
                      MPKW · Return (Cust)
                    </th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Return Value</th>
                  </>
                )}
                <th className="py-3 px-4 text-right whitespace-nowrap">MSL (Optional)</th>
                <th className="py-3 px-4 whitespace-nowrap">Aging (Not Moved)</th>
                <th className="py-3 px-4 whitespace-nowrap">Last Updated By</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filteredMaterials.length === 0 ? (
                <tr>
                  <td colSpan={activeLocation === 'MPKW' ? 14 : 13} className="py-12 px-4 text-center">
                    <div className="text-sm font-medium text-slate-700">
                      No materials with stock found in {activeLocation} ({activeLocMeta.department}).
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      Clear your search query or post a movement into {activeLocation}.
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedMaterials.map((mat) => {
                  const isFg = isFinishedGood(mat);
                  const priceInfo = getEffectiveUnitPrice(mat, fgSalesPriceMap);
                  const effectiveUnitPrice = priceInfo.unitPrice;
                  const mslStatus = evaluateMaterialMsl(mat);
                  const agingInfo = getMaterialLocationAging(agingMap, mat, activeLocation);
                  const isEditingMsl = editingMslId === mat.id;
                  const unrestrictedQty = getLocationQty(mat, activeLocation, 'UNRESTRICTED');
                  const qiQty =
                    activeLocation === 'MPKW'
                      ? 0
                      : getLocationQty(mat, activeLocation, 'QUAL_INS');
                  const qiValue = qiQty * effectiveUnitPrice;
                  const reserveQty =
                    activeLocation === 'MPKW' ? getLocationQty(mat, 'MPKW', 'RESERVE') : 0;
                  const reservations = activeLocation === 'MPKW' ? mat.mpkwReservations || [] : [];
                  const canManageReserve =
                    activeLocation === 'MPKW' &&
                    Boolean(onManageMpkwReserve) &&
                    (isAdmin || isWarehouse || isPlanning);
                  const blocQty = getLocationQty(mat, activeLocation, 'BLOC_LOC');
                  const blocValue = blocQty * effectiveUnitPrice;
                  const returnQty =
                    activeLocation === 'MPKW' ? getLocationQty(mat, 'MPKW', 'RETURN') : 0;
                  const returnValue = returnQty * effectiveUnitPrice;

                  return (
                    <tr
                      key={mat.id}
                      className={`transition-colors ${
                        mslStatus.isBelowMsl
                          ? 'bg-red-50/30 hover:bg-red-50/60'
                          : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-3 px-4 font-mono text-xs font-medium text-slate-800 whitespace-nowrap align-top">
                        <div>{mat.sku}</div>
                        <div className="text-[10px] font-semibold text-slate-500 mt-0.5">
                          {isFg ? 'FG · Finished Good' : 'RM · Raw Material'}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top min-w-[220px]">
                        <div className="font-medium text-slate-900">{mat.name}</div>
                      </td>

                      <td className="py-3 px-4 font-mono text-xs font-medium text-slate-700 whitespace-nowrap align-top">
                        {mat.unit}
                      </td>

                      <td className="py-3 px-4 text-right align-top whitespace-nowrap">
                        <div className="font-mono font-semibold tabular-nums text-slate-900">
                          {formatNumber(unrestrictedQty)}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">Current Stock</div>
                      </td>

                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap align-top">
                        <div className="font-semibold text-slate-900">
                          {formatCurrencyINR(unrestrictedQty * effectiveUnitPrice)}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {formatNumber(unrestrictedQty)} × {formatCurrencyINR(effectiveUnitPrice)}
                        </div>
                        {isFg && priceInfo.source === 'SALES_ORDER' && (
                          <div className="text-[10px] font-sans font-medium text-red-700 mt-0.5">
                            SO Price · {priceInfo.soNumber}
                          </div>
                        )}
                      </td>

                      {activeLocation !== 'MPKW' ? (
                        <>
                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap align-top">
                            {activeLocation === 'MPKP' && !isFg ? (
                              <>
                                <div className="text-slate-400">—</div>
                                <div className="text-[10px] font-sans text-slate-400 mt-0.5">
                                  Only for FG
                                </div>
                              </>
                            ) : (
                              <>
                                <div
                                  className={`font-semibold ${
                                    qiQty > 0 ? 'text-amber-700' : 'text-slate-500'
                                  }`}
                                >
                                  {formatNumber(qiQty)}
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  {qiQty > 0
                                    ? activeLocation === 'MPKP'
                                      ? 'Pending FG QC'
                                      : 'Pending IQL'
                                    : 'Cleared'}
                                </div>
                              </>
                            )}
                          </td>

                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap align-top">
                            {activeLocation === 'MPKP' && !isFg ? (
                              <div className="text-slate-400">—</div>
                            ) : (
                              <>
                                <div
                                  className={`font-semibold ${
                                    qiValue > 0 ? 'text-amber-700' : 'text-slate-500'
                                  }`}
                                >
                                  {formatCurrencyINR(qiValue)}
                                </div>
                                {qiQty > 0 && (
                                  <div className="text-[11px] text-slate-500 mt-0.5">
                                    {formatNumber(qiQty)} × {formatCurrencyINR(effectiveUnitPrice)}
                                  </div>
                                )}
                              </>
                            )}
                          </td>

                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap align-top">
                            <div
                              className={`font-semibold ${
                                blocQty > 0 ? 'text-red-700' : 'text-slate-500'
                              }`}
                            >
                              {formatNumber(blocQty)}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {blocQty > 0 ? 'Rejected Hold' : 'No Rejects'}
                            </div>
                          </td>

                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap align-top">
                            <div
                              className={`font-semibold ${
                                blocValue > 0 ? 'text-red-700' : 'text-slate-500'
                              }`}
                            >
                              {formatCurrencyINR(blocValue)}
                            </div>
                            {blocQty > 0 && (
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {formatNumber(blocQty)} × {formatCurrencyINR(effectiveUnitPrice)}
                              </div>
                            )}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="py-3 px-4 text-right align-top min-w-[185px]">
                            <div className="inline-flex items-center justify-end gap-1 font-mono tabular-nums whitespace-nowrap">
                              <span
                                className={`font-semibold ${
                                  reserveQty > 0 ? 'text-indigo-700' : 'text-slate-500'
                                }`}
                              >
                                {formatNumber(reserveQty)}
                              </span>
                              {canManageReserve && onManageMpkwReserve && (
                                <button
                                  type="button"
                                  onClick={() => onManageMpkwReserve(mat)}
                                  title="Reserve FG for Customer / Edit MPKW Reserve Area"
                                  className="p-0.5 text-slate-400 hover:text-indigo-700 hover:bg-indigo-50 rounded"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                            {reservations.length > 0 ? (
                              <div
                                className="mt-1 space-y-0.5 text-[11px] text-right"
                                title={reservations
                                  .map(
                                    (r) =>
                                      `${r.customer}: ${formatNumber(r.qty)}${
                                        r.soNumber ? ` (SO ${r.soNumber})` : ''
                                      }${r.remarks ? ` — ${r.remarks}` : ''}`
                                  )
                                  .join('\n')}
                              >
                                {reservations.slice(0, 2).map((r) => (
                                  <div
                                    key={r.id}
                                    className="text-indigo-800 font-medium truncate max-w-[205px] ml-auto"
                                  >
                                    <span>{r.customer}</span>
                                    <span className="font-mono text-[10px] text-indigo-600 ml-1">
                                      ({formatNumber(r.qty)}
                                      {r.soNumber ? ` · ${r.soNumber}` : ''})
                                    </span>
                                  </div>
                                ))}
                                {reservations.length > 2 && (
                                  <div className="text-[10px] text-indigo-600 font-medium">
                                    +{reservations.length - 2} more party
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                {reserveQty > 0 ? 'Reserved' : 'None'}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap align-top">
                            <div
                              className={`font-semibold ${
                                blocQty > 0 ? 'text-red-700' : 'text-slate-500'
                              }`}
                            >
                              {formatNumber(blocQty)}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {blocQty > 0 ? 'Warehouse Hold' : 'Clear'}
                            </div>
                          </td>

                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap align-top">
                            <div
                              className={`font-semibold ${
                                blocValue > 0 ? 'text-red-700' : 'text-slate-500'
                              }`}
                            >
                              {formatCurrencyINR(blocValue)}
                            </div>
                            {blocQty > 0 && (
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {formatNumber(blocQty)} × {formatCurrencyINR(effectiveUnitPrice)}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap align-top">
                            <div
                              className={`font-semibold ${
                                returnQty > 0 ? 'text-orange-700' : 'text-slate-500'
                              }`}
                            >
                              {formatNumber(returnQty)}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {returnQty > 0 ? 'Customer Return' : 'None'}
                            </div>
                          </td>

                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap align-top">
                            <div
                              className={`font-semibold ${
                                returnValue > 0 ? 'text-orange-700' : 'text-slate-500'
                              }`}
                            >
                              {formatCurrencyINR(returnValue)}
                            </div>
                            {returnQty > 0 && (
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {formatNumber(returnQty)} × {formatCurrencyINR(effectiveUnitPrice)}
                              </div>
                            )}
                          </td>
                        </>
                      )}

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
                                  {mslStatus.basisLocation} {formatNumber(mslStatus.basisStock)} · Short{' '}
                                  {formatNumber(mslStatus.shortageQty)}
                                </span>
                              ) : (
                                <span className="text-slate-400">
                                  {mslStatus.basisLocation} ({mslStatus.isFg ? 'Warehouse' : 'Store'})
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`font-mono text-xs font-semibold tabular-nums ${
                              agingInfo.bucket === '90_PLUS'
                                ? 'text-red-700'
                                : agingInfo.bucket === '61_90'
                                  ? 'text-orange-700'
                                  : agingInfo.bucket === '31_60'
                                    ? 'text-amber-700'
                                    : 'text-slate-800'
                            }`}
                          >
                            {formatAgingDaysText(agingInfo.daysIdle)}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                              agingInfo.bucket === '90_PLUS'
                                ? 'bg-red-50 text-red-700 border-red-200'
                                : agingInfo.bucket === '61_90'
                                  ? 'bg-orange-50 text-orange-700 border-orange-200'
                                  : agingInfo.bucket === '31_60'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            }`}
                          >
                            {agingInfo.statusText}
                          </span>
                        </div>
                        <div
                          className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5"
                          title={`Last physical movement in ${activeLocation}: ${formatTimestamp(agingInfo.lastMovedAt)}${agingInfo.lastMovementCode ? ` (MvT ${agingInfo.lastMovementCode})` : ''}`}
                        >
                          Moved {formatTimestamp(agingInfo.lastMovedAt)}
                          {agingInfo.lastMovementCode ? ` · ${agingInfo.lastMovementCode}` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <div className="text-xs font-medium text-slate-800">{mat.lastUpdatedBy}</div>
                        <div className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                          {formatTimestamp(mat.lastUpdatedAt)}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right align-top whitespace-nowrap">
                        {isViewer ? (
                          <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                            <Lock className="w-3 h-3" />
                            <span>View Only</span>
                          </span>
                        ) : isPlanning ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {activeLocation === 'MPKW' && onManageMpkwReserve && (
                              <button
                                type="button"
                                onClick={() => onManageMpkwReserve(mat)}
                                title="Reserve FG in MPKW / RESERVE Area for Customer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded hover:bg-indigo-100 transition-colors whitespace-nowrap"
                              >
                                <BookmarkCheck className="w-3 h-3" />
                                <span>Reserve</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onNavigatePlanningPo(mat.id)}
                              title="Create Purchase Order"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded hover:bg-indigo-100 transition-colors whitespace-nowrap"
                            >
                              <CalendarRange className="w-3 h-3" />
                              <span>Raise PO</span>
                            </button>
                          </div>
                        ) : isWarehouse ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {activeLocation === 'MPKW' && onManageMpkwReserve && (
                              <button
                                type="button"
                                onClick={() => onManageMpkwReserve(mat)}
                                title="Reserve FG in MPKW / RESERVE Area for Customer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded hover:bg-indigo-100 transition-colors whitespace-nowrap"
                              >
                                <BookmarkCheck className="w-3 h-3" />
                                <span>Reserve</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={onNavigateWarehouseOps}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 transition-colors whitespace-nowrap"
                            >
                              <Truck className="w-3 h-3" />
                              <span>601 / 651</span>
                            </button>
                            <button
                              type="button"
                              onClick={onNavigateFgTransfer}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded hover:bg-indigo-100 transition-colors whitespace-nowrap"
                            >
                              <Warehouse className="w-3 h-3" />
                              <span>311</span>
                            </button>
                          </div>
                        ) : isProduction ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {isFg ? (
                              <button
                                type="button"
                                onClick={onNavigateFgTransfer}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded hover:bg-indigo-100 transition-colors whitespace-nowrap"
                              >
                                <Factory className="w-3 h-3" />
                                <span>131 / 311 FG</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onQuickOutward(mat.id)}
                                title="262 Return Surplus RM (MPKP → MPKS)"
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-900 bg-teal-50 border border-teal-200 rounded hover:bg-teal-100 transition-colors whitespace-nowrap"
                              >
                                <Undo2 className="w-3 h-3" />
                                <span>262 Return</span>
                              </button>
                            )}
                          </div>
                        ) : isQuality ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canApproveQuality && activeLocation !== 'MPKW' && qiQty > 0 && (
                              <button
                                type="button"
                                onClick={() => onApproveQuality(mat, activeLocation)}
                                title={`Quality Approval (321/350) for ${activeLocation} / QUAL INS`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-900 bg-teal-50 border border-teal-300 rounded hover:bg-teal-100 transition-colors whitespace-nowrap"
                              >
                                <ClipboardCheck className="w-3 h-3" />
                                <span>QC Approve</span>
                              </button>
                            )}
                            {activeLocation === 'MPKS' && (
                              <button
                                type="button"
                                onClick={() => onRejectMaterial(mat)}
                                disabled={mat.currentStock <= 0}
                                title="Deviation Hold (344): Move MPKS stock to Bloc Loc"
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded hover:bg-amber-100 transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                <Ban className="w-3 h-3" />
                                <span>Deviation (344)</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          /* Admin & Store */
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {isAdmin &&
                              canApproveQuality &&
                              activeLocation !== 'MPKW' &&
                              qiQty > 0 && (
                                <button
                                  type="button"
                                  onClick={() => onApproveQuality(mat, activeLocation)}
                                  title={`Quality Approval (321/350) for ${activeLocation} / QUAL INS`}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-900 bg-teal-50 border border-teal-300 rounded hover:bg-teal-100 transition-colors whitespace-nowrap"
                                >
                                  <ClipboardCheck className="w-3 h-3" />
                                  <span>QC Approve</span>
                                </button>
                              )}
                            {activeLocation === 'MPKS' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onQuickInward(mat.id)}
                                  title="101 Inward → MPKS / QUAL INS"
                                  className="px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 transition-colors whitespace-nowrap"
                                >
                                  + In
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onQuickOutward(mat.id)}
                                  title="261 Issue: MPKS / UNRESTRICTED → MPKP / UNRESTRICTED"
                                  className="px-2.5 py-1 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded hover:bg-red-100 transition-colors whitespace-nowrap"
                                >
                                  - Out
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onRejectMaterial(mat)}
                                  title="344 Move to MPKS / BLOC LOC"
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded hover:bg-amber-100 transition-colors whitespace-nowrap"
                                >
                                  <Ban className="w-3 h-3" />
                                  <span>Reject</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onReturnToSupplier(mat)}
                                  disabled={(mat.blocLocQty || 0) <= 0}
                                  title="122 Vendor Return from MPKS / BLOC LOC"
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded hover:bg-rose-100 transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  <Undo2 className="w-3 h-3" />
                                  <span>Return</span>
                                </button>
                              </>
                            )}
                            {activeLocation === 'MPKP' && isAdmin && (
                              <button
                                type="button"
                                onClick={onNavigateFgTransfer}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded hover:bg-indigo-100 transition-colors whitespace-nowrap"
                              >
                                <Factory className="w-3 h-3" />
                                <span>131 / 311</span>
                              </button>
                            )}
                            {activeLocation === 'MPKW' && isAdmin && (
                              <>
                                {onManageMpkwReserve && (
                                  <button
                                    type="button"
                                    onClick={() => onManageMpkwReserve(mat)}
                                    title="Reserve FG in MPKW / RESERVE Area for Customer"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded hover:bg-indigo-100 transition-colors whitespace-nowrap"
                                  >
                                    <BookmarkCheck className="w-3 h-3" />
                                    <span>Reserve</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={onNavigateWarehouseOps}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 transition-colors whitespace-nowrap"
                                >
                                  <Truck className="w-3 h-3" />
                                  <span>601 / 651</span>
                                </button>
                              </>
                            )}
                            {isAdmin && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onEditMaterial(mat)}
                                  title="Edit Master / Override Stock"
                                  className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded border border-transparent hover:border-slate-200 transition-colors"
                                  aria-label={`Edit or override ${mat.sku}`}
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteMaterial(mat)}
                                  title="Delete Material"
                                  className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded border border-transparent hover:border-red-200 transition-colors"
                                  aria-label={`Delete ${mat.sku}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </td>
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
