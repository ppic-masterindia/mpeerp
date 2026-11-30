import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  Download,
  Search,
} from 'lucide-react';
import {
  FgConfirmation,
  PlannedOrder,
  ProductionOrder,
  SalesOrder,
} from '../types/inventory';
import {
  computePlannedOrderMetrics,
  computeProductionOrderMetrics,
  computeSalesOrderMetrics,
  isDateOverdue,
} from '../utils/orderMetrics';
import { CooisExportCategory, exportCooisExcel, formatNumber } from '../utils/storage';

type CooisViewMode = 'chain' | 'planned' | 'production' | 'fg_done' | 'sales';

const EXPORT_CATEGORY_LABELS: Record<CooisExportCategory, string> = {
  chain: 'Full Chain',
  planned: 'MD04 Plan',
  production: 'Prod Orders',
  fg_done: 'FG Done Log',
  sales: 'SO Fulfillment',
  all: 'All Categories',
};

interface OrderMonitorPanelProps {
  salesOrders: SalesOrder[];
  plannedOrders: PlannedOrder[];
  productionOrders: ProductionOrder[];
  fgConfirmations: FgConfirmation[];
  initialSearchFilter?: string;
  onJumpToPlannedOrders: (query: string) => void;
  onJumpToFgEntry: (prodOrderNumber: string) => void;
}

export const OrderMonitorPanel: React.FC<OrderMonitorPanelProps> = ({
  salesOrders,
  plannedOrders,
  productionOrders,
  fgConfirmations,
  initialSearchFilter,
  onJumpToPlannedOrders,
  onJumpToFgEntry,
}) => {
  const [viewMode, setViewMode] = useState<CooisViewMode>('chain');
  const [searchQuery, setSearchQuery] = useState(initialSearchFilter || '');
  const [stateFilter, setStateFilter] = useState<'ALL' | 'PENDING' | 'COMPLETED' | 'OVERDUE'>('ALL');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialSearchFilter !== undefined) {
      setSearchQuery(initialSearchFilter);
    }
  }, [initialSearchFilter]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [exportMenuOpen]);

  const soRows = useMemo(
    () =>
      salesOrders.map((so) => ({
        so,
        metrics: computeSalesOrderMetrics(so, plannedOrders, productionOrders, fgConfirmations),
      })),
    [salesOrders, plannedOrders, productionOrders, fgConfirmations]
  );

  const planRows = useMemo(
    () =>
      plannedOrders.map((plan) => ({
        plan,
        metrics: computePlannedOrderMetrics(plan, productionOrders, fgConfirmations),
      })),
    [plannedOrders, productionOrders, fgConfirmations]
  );

  const prodRows = useMemo(
    () =>
      productionOrders.map((prod) => ({
        prod,
        metrics: computeProductionOrderMetrics(prod, fgConfirmations),
      })),
    [productionOrders, fgConfirmations]
  );

  const summary = useMemo(() => {
    const totalSoQty = soRows.reduce((s, r) => s + r.so.orderedQty, 0);
    const totalSoCompleted = soRows.reduce((s, r) => s + r.metrics.fgCompletedQty, 0);
    const totalPlanQty = planRows.reduce((s, r) => s + r.plan.plannedQty, 0);
    const totalPlanIssued = planRows.reduce((s, r) => s + r.metrics.releasedQty, 0);
    const totalPlanPending = planRows.reduce((s, r) => s + r.metrics.pendingReleaseQty, 0);
    const totalProdQty = prodRows.reduce((s, r) => s + r.prod.orderQty, 0);
    const totalProdCompleted = prodRows.reduce((s, r) => s + r.metrics.completedQty, 0);
    const totalProdScrap = prodRows.reduce((s, r) => s + r.metrics.scrapQty, 0);
    const totalProdPending = prodRows.reduce((s, r) => s + r.metrics.pendingQty, 0);

    const overdueCount =
      soRows.filter((r) => isDateOverdue(r.so.deliveryDate, r.metrics.status === 'COMPLETED'))
        .length +
      prodRows.filter((r) => isDateOverdue(r.prod.dueDate, r.metrics.status === 'COMPLETED'))
        .length;

    return {
      totalSoQty,
      totalSoCompleted,
      soPct: totalSoQty > 0 ? Math.round((totalSoCompleted / totalSoQty) * 100) : 0,
      totalPlanQty,
      totalPlanIssued,
      totalPlanPending,
      planPct: totalPlanQty > 0 ? Math.round((totalPlanIssued / totalPlanQty) * 100) : 0,
      totalProdQty,
      totalProdCompleted,
      totalProdScrap,
      totalProdPending,
      prodPct: totalProdQty > 0 ? Math.round((totalProdCompleted / totalProdQty) * 100) : 0,
      overdueCount,
    };
  }, [soRows, planRows, prodRows]);

  const q = searchQuery.trim().toLowerCase();

  const filteredSoRows = useMemo(() => {
    return soRows.filter(({ so, metrics }) => {
      const overdue = isDateOverdue(so.deliveryDate, metrics.status === 'COMPLETED');
      if (stateFilter === 'PENDING' && metrics.pendingFgQty <= 0) return false;
      if (stateFilter === 'COMPLETED' && metrics.status !== 'COMPLETED') return false;
      if (stateFilter === 'OVERDUE' && !overdue) return false;
      if (!q) return true;
      const planNums = metrics.linkedPlanOrders.map((p) => p.planOrderNumber).join(' ').toLowerCase();
      const prodNums = metrics.linkedProdOrders.map((p) => p.prodOrderNumber).join(' ').toLowerCase();
      return (
        so.soNumber.toLowerCase().includes(q) ||
        so.customer.toLowerCase().includes(q) ||
        so.sku.toLowerCase().includes(q) ||
        so.materialName.toLowerCase().includes(q) ||
        planNums.includes(q) ||
        prodNums.includes(q)
      );
    });
  }, [soRows, stateFilter, q]);

  const filteredPlanRows = useMemo(() => {
    return planRows.filter(({ plan, metrics }) => {
      const overdue = isDateOverdue(
        plan.soDeliveryDate || plan.plannedDate,
        metrics.status === 'COMPLETED'
      );
      if (stateFilter === 'PENDING' && metrics.pendingReleaseQty <= 0) return false;
      if (stateFilter === 'COMPLETED' && metrics.status !== 'COMPLETED') return false;
      if (stateFilter === 'OVERDUE' && !overdue) return false;
      if (!q) return true;
      const prodNums = metrics.linkedProdOrders.map((p) => p.prodOrderNumber).join(' ').toLowerCase();
      return (
        plan.planOrderNumber.toLowerCase().includes(q) ||
        (plan.soNumber || '').toLowerCase().includes(q) ||
        (plan.customer || '').toLowerCase().includes(q) ||
        plan.sku.toLowerCase().includes(q) ||
        plan.materialName.toLowerCase().includes(q) ||
        prodNums.includes(q)
      );
    });
  }, [planRows, stateFilter, q]);

  const filteredProdRows = useMemo(() => {
    return prodRows.filter(({ prod, metrics }) => {
      const overdue = isDateOverdue(prod.dueDate, metrics.status === 'COMPLETED');
      if (stateFilter === 'PENDING' && metrics.pendingQty <= 0) return false;
      if (stateFilter === 'COMPLETED' && metrics.status !== 'COMPLETED') return false;
      if (stateFilter === 'OVERDUE' && !overdue) return false;
      if (!q) return true;
      const batchStr = metrics.confirmations.map((c) => c.batchOrLot).join(' ').toLowerCase();
      return (
        prod.prodOrderNumber.toLowerCase().includes(q) ||
        prod.planOrderNumber.toLowerCase().includes(q) ||
        (prod.soNumber || '').toLowerCase().includes(q) ||
        (prod.customer || '').toLowerCase().includes(q) ||
        prod.sku.toLowerCase().includes(q) ||
        prod.materialName.toLowerCase().includes(q) ||
        prod.productionLine.toLowerCase().includes(q) ||
        batchStr.includes(q)
      );
    });
  }, [prodRows, stateFilter, q]);

  const filteredConfirmations = useMemo(() => {
    return fgConfirmations.filter((c) => {
      if (!q) return true;
      return (
        c.confirmationNumber.toLowerCase().includes(q) ||
        c.prodOrderNumber.toLowerCase().includes(q) ||
        c.planOrderNumber.toLowerCase().includes(q) ||
        (c.soNumber || '').toLowerCase().includes(q) ||
        (c.customer || '').toLowerCase().includes(q) ||
        c.sku.toLowerCase().includes(q) ||
        c.materialName.toLowerCase().includes(q) ||
        c.batchOrLot.toLowerCase().includes(q) ||
        c.operatorName.toLowerCase().includes(q) ||
        c.productionLine.toLowerCase().includes(q)
      );
    });
  }, [fgConfirmations, q]);

  const filteredConfirmationTotals = useMemo(() => {
    return filteredConfirmations.reduce(
      (acc, c) => ({
        yieldQty: acc.yieldQty + (c.yieldQty || 0),
        scrapQty: acc.scrapQty + (c.scrapQty || 0),
      }),
      { yieldQty: 0, scrapQty: 0 }
    );
  }, [filteredConfirmations]);

  const handleExportCategory = (category: CooisExportCategory) => {
    exportCooisExcel(salesOrders, plannedOrders, productionOrders, fgConfirmations, {
      category,
      filteredSoIds: new Set(filteredSoRows.map((r) => r.so.id)),
      filteredPlanIds: new Set(filteredPlanRows.map((r) => r.plan.id)),
      filteredProdIds: new Set(filteredProdRows.map((r) => r.prod.id)),
      filteredConfIds: new Set(filteredConfirmations.map((c) => c.id)),
    });
    setExportMenuOpen(false);
  };

  return (
    <div className="space-y-4">
      {/* Compact COOIS KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 shadow-2xs">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Sales Fulfillment
            </span>
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              {formatNumber(summary.totalSoCompleted)}/{formatNumber(summary.totalSoQty)}
            </span>
          </div>
          <div className="mt-1.5 flex items-center gap-2.5">
            <span className="text-lg font-display font-semibold font-mono tabular-nums text-slate-900">
              {summary.soPct}%
            </span>
            <div className="flex-1 h-1.5 bg-slate-100 rounded-sm overflow-hidden">
              <div className="h-full bg-red-600" style={{ width: `${summary.soPct}%` }} />
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 shadow-2xs">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Plan Release (MD04)
            </span>
            <span className="text-[11px] font-mono text-amber-700 tabular-nums">
              {formatNumber(summary.totalPlanPending)} pend
            </span>
          </div>
          <div className="mt-1.5 flex items-center gap-2.5">
            <span className="text-lg font-display font-semibold font-mono tabular-nums text-indigo-700">
              {summary.planPct}%
            </span>
            <div className="flex-1 h-1.5 bg-slate-100 rounded-sm overflow-hidden">
              <div className="h-full bg-indigo-600" style={{ width: `${summary.planPct}%` }} />
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 shadow-2xs">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              FG Done (CO11N)
            </span>
            <span className="text-[11px] font-mono text-emerald-700 tabular-nums">
              {formatNumber(summary.totalProdCompleted)} done · {formatNumber(summary.totalProdPending)}{' '}
              pend
            </span>
          </div>
          <div className="mt-1.5 flex items-center gap-2.5">
            <span className="text-lg font-display font-semibold font-mono tabular-nums text-emerald-700">
              {summary.prodPct}%
            </span>
            <div className="flex-1 h-1.5 bg-slate-100 rounded-sm overflow-hidden">
              <div className="h-full bg-emerald-600" style={{ width: `${summary.prodPct}%` }} />
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 shadow-2xs">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Overdue / Scrap
            </span>
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              {fgConfirmations.length} CO11N · {formatNumber(summary.totalProdScrap)} scrap
            </span>
          </div>
          <div
            className={`mt-1.5 text-lg font-display font-semibold font-mono tabular-nums ${
              summary.overdueCount > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {summary.overdueCount}{' '}
            <span className="text-[11px] font-normal text-slate-500">
              ({salesOrders.length} SO · {plannedOrders.length} PLD · {productionOrders.length} PRD)
            </span>
          </div>
        </div>
      </div>

      {/* COOIS Master Table Card */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-red-700 shrink-0" />
            <h2 className="text-sm font-display font-semibold text-slate-900">
              COOIS · Order &amp; FG Production Monitor
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search SO, PLD, PRD, Batch, SKU..."
                className="pl-8 pr-2.5 py-1 text-xs border border-slate-300 rounded-md w-56 focus:outline-none focus:border-red-600"
              />
            </div>

            {viewMode !== 'fg_done' && (
              <select
                value={stateFilter}
                onChange={(e) =>
                  setStateFilter(e.target.value as 'ALL' | 'PENDING' | 'COMPLETED' | 'OVERDUE')
                }
                className="px-2 py-1 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-red-600"
              >
                <option value="ALL">All Statuses</option>
                <option value="PENDING">Pending</option>
                <option value="COMPLETED">Completed</option>
                <option value="OVERDUE">Overdue</option>
              </select>
            )}

            <div className="relative inline-flex" ref={exportMenuRef}>
              <button
                type="button"
                onClick={() => handleExportCategory(viewMode)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-l-md border-r border-slate-300 whitespace-nowrap"
                title={`Export ${EXPORT_CATEGORY_LABELS[viewMode]} (.xlsx)`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export {EXPORT_CATEGORY_LABELS[viewMode]}</span>
              </button>
              <button
                type="button"
                onClick={() => setExportMenuOpen((v) => !v)}
                aria-label="Choose COOIS export category"
                aria-expanded={exportMenuOpen}
                className="inline-flex items-center px-1.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-r-md"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>

              {exportMenuOpen && (
                <div className="absolute right-0 top-full mt-1 w-52 bg-white border border-slate-200 rounded-md shadow-lg py-1 z-30">
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Export COOIS Category (.xlsx)
                  </div>
                  {(
                    [
                      { id: 'chain', label: `Full Chain (${filteredSoRows.length})` },
                      { id: 'planned', label: `MD04 Plan (${filteredPlanRows.length})` },
                      { id: 'production', label: `Prod Orders (${filteredProdRows.length})` },
                      { id: 'fg_done', label: `FG Done Log (${filteredConfirmations.length})` },
                      { id: 'sales', label: `SO Fulfillment (${filteredSoRows.length})` },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleExportCategory(item.id)}
                      className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between hover:bg-slate-50 ${
                        viewMode === item.id ? 'font-semibold text-red-700 bg-red-50/40' : 'text-slate-700'
                      }`}
                    >
                      <span>{item.label}</span>
                      <Download className="w-3 h-3 text-slate-400" />
                    </button>
                  ))}
                  <div className="my-1 border-t border-slate-200" />
                  <button
                    type="button"
                    onClick={() => handleExportCategory('all')}
                    className="w-full text-left px-3 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-50 flex items-center justify-between"
                  >
                    <span>All Categories (5 Sheets)</span>
                    <Download className="w-3 h-3 text-slate-500" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Compact View Tabs */}
        <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'chain', label: `Full Chain (${filteredSoRows.length})` },
              { id: 'planned', label: `MD04 Plan (${filteredPlanRows.length})` },
              { id: 'production', label: `Prod Orders (${filteredProdRows.length})` },
              { id: 'fg_done', label: `FG Done Log · CO11N (${filteredConfirmations.length})` },
              { id: 'sales', label: `SO Fulfillment (${filteredSoRows.length})` },
            ] as const
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setViewMode(mode.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                viewMode === mode.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        {/* VIEW 1 & 5: Interlinked Chain / SO Fulfillment */}
        {(viewMode === 'chain' || viewMode === 'sales') && (
          <div className="overflow-x-auto">
            {filteredSoRows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No sales orders match your filters.
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                    <th className="py-2 px-3 whitespace-nowrap">Sales Order</th>
                    <th className="py-2 px-3">Customer / SKU</th>
                    <th className="py-2 px-3 whitespace-nowrap">Plan → Prod</th>
                    <th className="py-2 px-3 whitespace-nowrap">Delivery</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">SO Qty</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Issued</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Plan Pend</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">FG Done</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Scrap</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">FG Pend</th>
                    <th className="py-2 px-3 whitespace-nowrap">Status</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Jump</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {filteredSoRows.map(({ so, metrics }) => {
                    const overdue = isDateOverdue(so.deliveryDate, metrics.status === 'COMPLETED');
                    const activeProd = metrics.linkedProdOrders.find((p) => {
                      const pm = computeProductionOrderMetrics(p, fgConfirmations);
                      return pm.pendingQty > 0;
                    });
                    return (
                      <tr key={so.id} className="hover:bg-slate-50/80">
                        <td className="py-2 px-3 whitespace-nowrap">
                          <div className="font-mono font-semibold text-slate-900">
                            {so.soNumber}/{so.itemNo}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {metrics.completionPct}% done
                          </div>
                        </td>
                        <td className="py-2 px-3 max-w-[210px]">
                          <div className="font-medium text-slate-900 truncate">{so.customer}</div>
                          <div className="font-mono text-[11px] text-red-800 truncate">
                            {so.sku} · {so.materialName}
                          </div>
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap font-mono text-[11px]">
                          <div className="text-indigo-700">
                            {metrics.linkedPlanOrders.map((p) => p.planOrderNumber).join(', ') || '—'}
                          </div>
                          <div className="text-slate-500">
                            {metrics.linkedProdOrders.length > 0
                              ? `→ ${metrics.linkedProdOrders.map((p) => p.prodOrderNumber).join(', ')}`
                              : '→ Awaiting release'}
                          </div>
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap font-mono tabular-nums">
                          <div
                            className={
                              overdue
                                ? 'text-red-700 font-semibold flex items-center gap-1'
                                : 'text-slate-800'
                            }
                          >
                            {overdue && <AlertTriangle className="w-3 h-3 shrink-0" />}
                            <span>{so.deliveryDate}</span>
                          </div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatNumber(so.orderedQty)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-indigo-700 tabular-nums whitespace-nowrap">
                          {formatNumber(metrics.releasedQty)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <span
                            className={
                              metrics.pendingPlanReleaseQty > 0
                                ? 'text-amber-700 font-semibold'
                                : 'text-slate-400'
                            }
                          >
                            {formatNumber(metrics.pendingPlanReleaseQty)}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                          {formatNumber(metrics.fgCompletedQty)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-red-600 tabular-nums whitespace-nowrap">
                          {metrics.fgScrapQty > 0 ? formatNumber(metrics.fgScrapQty) : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                          <span
                            className={
                              metrics.pendingFgQty > 0 ? 'text-amber-700' : 'text-emerald-700'
                            }
                          >
                            {formatNumber(metrics.pendingFgQty)}
                          </span>
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap font-mono text-[11px] font-semibold">
                          <span
                            className={
                              metrics.status === 'COMPLETED'
                                ? 'text-emerald-700'
                                : metrics.status === 'PARTIAL'
                                  ? 'text-red-700'
                                  : metrics.status === 'IN_PRODUCTION'
                                    ? 'text-indigo-700'
                                    : 'text-amber-700'
                            }
                          >
                            {metrics.status.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {metrics.pendingPlanReleaseQty > 0 && (
                              <button
                                type="button"
                                onClick={() => onJumpToPlannedOrders(so.soNumber)}
                                className="inline-flex items-center gap-0.5 px-2 py-0.5 text-[11px] font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded whitespace-nowrap"
                              >
                                <span>MD04</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            )}
                            {activeProd && (
                              <button
                                type="button"
                                onClick={() => onJumpToFgEntry(activeProd.prodOrderNumber)}
                                className="inline-flex items-center gap-0.5 px-2 py-0.5 text-[11px] font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded whitespace-nowrap"
                              >
                                <span>CO11N</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            )}
                            {metrics.pendingPlanReleaseQty === 0 && !activeProd && (
                              <span className="font-mono text-[11px] text-emerald-700 font-semibold">
                                DONE
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* VIEW 2: Planned Orders (All including Completed + FG Done Details) */}
        {viewMode === 'planned' && (
          <div className="overflow-x-auto">
            {filteredPlanRows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No planned orders match your filters.
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                    <th className="py-2 px-3 whitespace-nowrap">Plan Order #</th>
                    <th className="py-2 px-3 whitespace-nowrap">SO # / Customer</th>
                    <th className="py-2 px-3">SKU</th>
                    <th className="py-2 px-3 whitespace-nowrap">Plan Date</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Planned</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Issued</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Plan Pend</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">FG Done</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Scrap</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">FG Pend</th>
                    <th className="py-2 px-3 whitespace-nowrap">Status</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {filteredPlanRows.map(({ plan, metrics }) => (
                    <tr key={plan.id} className="hover:bg-slate-50/80">
                      <td className="py-2 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        <div>{plan.planOrderNumber}</div>
                        <div className="text-[10px] font-normal text-slate-500">
                          {metrics.completionPct}% FG
                        </div>
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <div className="font-mono text-red-800">{plan.soNumber || 'MTS'}</div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[150px]">
                          {plan.customer || 'Stock'}
                        </div>
                      </td>
                      <td className="py-2 px-3 max-w-[200px]">
                        <div className="font-mono font-medium text-slate-900">{plan.sku}</div>
                        <div className="text-[11px] text-slate-500 truncate">{plan.materialName}</div>
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {plan.plannedDate}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatNumber(plan.plannedQty)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-semibold text-indigo-700 tabular-nums whitespace-nowrap">
                        {formatNumber(metrics.releasedQty)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-semibold text-amber-700 tabular-nums whitespace-nowrap">
                        {formatNumber(metrics.pendingReleaseQty)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                        {formatNumber(metrics.fgCompletedQty)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-red-600 tabular-nums whitespace-nowrap">
                        {metrics.fgScrapQty > 0 ? formatNumber(metrics.fgScrapQty) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                        <span
                          className={
                            metrics.fgPendingQty > 0 ? 'text-amber-700' : 'text-emerald-700'
                          }
                        >
                          {formatNumber(metrics.fgPendingQty)}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] font-semibold whitespace-nowrap">
                        <span
                          className={
                            metrics.status === 'COMPLETED'
                              ? 'text-emerald-700'
                              : metrics.status === 'FULLY_RELEASED'
                                ? 'text-indigo-700'
                                : 'text-amber-700'
                          }
                        >
                          {metrics.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        {metrics.status !== 'COMPLETED' ? (
                          <button
                            type="button"
                            onClick={() => onJumpToPlannedOrders(plan.planOrderNumber)}
                            className="px-2 py-0.5 text-[11px] font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded whitespace-nowrap"
                          >
                            MD04
                          </button>
                        ) : (
                          <span className="font-mono text-[11px] text-emerald-700 font-semibold">
                            CLOSED
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* VIEW 3: Production Orders (CO11N Progress & Batches) */}
        {viewMode === 'production' && (
          <div className="overflow-x-auto">
            {filteredProdRows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No production orders match your filters.
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                    <th className="py-2 px-3 whitespace-nowrap">Prod Order #</th>
                    <th className="py-2 px-3 whitespace-nowrap">Plan / SO #</th>
                    <th className="py-2 px-3">SKU</th>
                    <th className="py-2 px-3 whitespace-nowrap">Release / Due</th>
                    <th className="py-2 px-3">Line</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Issued</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">FG Done</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Scrap</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Pending</th>
                    <th className="py-2 px-3 whitespace-nowrap">CO11N Entries / Batch</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {filteredProdRows.map(({ prod, metrics }) => {
                    const overdue = isDateOverdue(prod.dueDate, metrics.status === 'COMPLETED');
                    const latestConf = metrics.confirmations[0];
                    return (
                      <tr key={prod.id} className="hover:bg-slate-50/80">
                        <td className="py-2 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          <div>{prod.prodOrderNumber}</div>
                          <div className="text-[10px] font-normal text-slate-500">
                            {metrics.completionPct}% · {metrics.status}
                          </div>
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap font-mono text-[11px]">
                          <div className="text-indigo-700">{prod.planOrderNumber}</div>
                          <div className="text-slate-500">{prod.soNumber || 'MTS'}</div>
                        </td>
                        <td className="py-2 px-3 max-w-[200px]">
                          <div className="font-mono font-medium text-slate-900">{prod.sku}</div>
                          <div className="text-[11px] text-slate-500 truncate">{prod.materialName}</div>
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap font-mono text-[11px] tabular-nums">
                          <div>{prod.releaseDate}</div>
                          <div className={overdue ? 'text-red-600 font-semibold' : 'text-slate-500'}>
                            Due {prod.dueDate}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-slate-700 max-w-[140px] truncate">
                          {prod.productionLine || '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatNumber(prod.orderQty)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                          {formatNumber(metrics.completedQty)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-red-600 tabular-nums whitespace-nowrap">
                          {metrics.scrapQty > 0 ? formatNumber(metrics.scrapQty) : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                          <span
                            className={
                              metrics.pendingQty > 0 ? 'text-amber-700' : 'text-emerald-700'
                            }
                          >
                            {formatNumber(metrics.pendingQty)}
                          </span>
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap font-mono text-[11px]">
                          {metrics.entryCount === 0 ? (
                            <span className="text-slate-400">No entries</span>
                          ) : (
                            <div>
                              <div className="text-slate-800">
                                {metrics.entryCount} entry{metrics.entryCount > 1 ? 's' : ''}
                                {latestConf?.batchOrLot ? ` · ${latestConf.batchOrLot}` : ''}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {latestConf?.entryDate}
                                {latestConf?.shift ? ` (${latestConf.shift})` : ''}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onJumpToFgEntry(prod.prodOrderNumber)}
                            className="px-2 py-0.5 text-[11px] font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded whitespace-nowrap"
                          >
                            {metrics.pendingQty > 0 ? 'CO11N' : 'View'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* VIEW 4: Complete FG Done Log (All CO11N Confirmations) */}
        {viewMode === 'fg_done' && (
          <div className="overflow-x-auto">
            {filteredConfirmations.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No CO11N FG confirmations recorded yet.
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                    <th className="py-2 px-3 whitespace-nowrap">Confirm #</th>
                    <th className="py-2 px-3 whitespace-nowrap">Date / Shift</th>
                    <th className="py-2 px-3 whitespace-nowrap">PRD / Plan / SO</th>
                    <th className="py-2 px-3">FG SKU</th>
                    <th className="py-2 px-3 whitespace-nowrap">Batch / Lot #</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">FG Done</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Scrap</th>
                    <th className="py-2 px-3 whitespace-nowrap">Operator / Line</th>
                    <th className="py-2 px-3">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {filteredConfirmations.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/80">
                      <td className="py-2 px-3 font-mono font-semibold text-emerald-800 whitespace-nowrap">
                        {c.confirmationNumber}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap font-mono text-[11px] tabular-nums">
                        <div className="text-slate-900">{c.entryDate}</div>
                        {c.shift ? <div className="text-slate-500">{c.shift}</div> : null}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap font-mono text-[11px]">
                        <div className="font-semibold text-indigo-800">{c.prodOrderNumber}</div>
                        <div className="text-slate-500">
                          {c.planOrderNumber}
                          {c.soNumber ? ` · ${c.soNumber}` : ''}
                        </div>
                      </td>
                      <td className="py-2 px-3 max-w-[200px]">
                        <div className="font-mono font-medium text-slate-900">{c.sku}</div>
                        <div className="text-[11px] text-slate-500 truncate">{c.materialName}</div>
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-800 whitespace-nowrap">
                        {c.batchOrLot || '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                        +{formatNumber(c.yieldQty)}{' '}
                        <span className="text-[10px] font-normal text-slate-500">{c.unit}</span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-red-600 tabular-nums whitespace-nowrap">
                        {c.scrapQty > 0 ? formatNumber(c.scrapQty) : '—'}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap text-[11px]">
                        <div className="text-slate-900 font-medium">{c.operatorName}</div>
                        <div className="text-slate-500 truncate max-w-[140px]">
                          {c.productionLine || '—'}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-[11px] text-slate-600 max-w-[200px] truncate">
                        {c.remarks || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 border-t border-slate-200 text-xs font-semibold">
                    <td colSpan={5} className="py-2 px-3 text-right text-slate-600">
                      Total ({filteredConfirmations.length} confirmations)
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-emerald-700 tabular-nums whitespace-nowrap">
                      {formatNumber(filteredConfirmationTotals.yieldQty)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-red-600 tabular-nums whitespace-nowrap">
                      {filteredConfirmationTotals.scrapQty > 0
                        ? formatNumber(filteredConfirmationTotals.scrapQty)
                        : '—'}
                    </td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
