import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Factory,
  PackageCheck,
  Search,
} from 'lucide-react';
import {
  BomConsumptionLine,
  BomItem,
  FgConfirmation,
  ProductionOrder,
  RawMaterial,
  Role,
  ShiftCode,
} from '../types/inventory';
import { hasRoleOrAdmin, resolveRoles } from '../utils/accessControl';
import {
  computeProductionOrderMetrics,
  isDateOverdue,
  ProdOrderStatus,
} from '../utils/orderMetrics';
import { formatNumber, formatTimestamp } from '../utils/storage';
import { FgBomCheckModal, FgBomDraft } from './FgBomCheckModal';
import { SuggestionInput, SuggestionOption } from './SuggestionInput';

export interface PostFgConfirmationPayload {
  productionOrderId: string;
  yieldQty: number;
  scrapQty: number;
  entryDate: string;
  shift: ShiftCode;
  batchOrLot: string;
  remarks: string;
  bomLines?: BomConsumptionLine[];
  syncMasterBom?: boolean;
}

interface FgProductionEntryPanelProps {
  role: Role;
  roles?: Role[];
  materials: RawMaterial[];
  bomItems: BomItem[];
  productionOrders: ProductionOrder[];
  fgConfirmations: FgConfirmation[];
  initialProdOrderNumber?: string;
  onPostFgConfirmation: (
    payload: PostFgConfirmationPayload
  ) => { ok: boolean; error?: string; confirmationNumber?: string };
  onOpenInMonitor: (query: string) => void;
}

function buildSuggestedBatchCode(sku: string, shift: ShiftCode): string {
  const shortSku = sku
    .replace(/^FG-PC-/i, '')
    .replace(/[^A-Z0-9]/gi, '')
    .slice(0, 5)
    .toUpperCase();
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const shiftLetter = shift ? shift.slice(-1) : '';
  return `FG-${shortSku || 'PC'}-${dd}${mm}${shiftLetter}`;
}

export const FgProductionEntryPanel: React.FC<FgProductionEntryPanelProps> = ({
  role,
  roles,
  materials,
  bomItems,
  productionOrders,
  fgConfirmations,
  initialProdOrderNumber,
  onPostFgConfirmation,
  onOpenInMonitor,
}) => {
  const userRoles = resolveRoles(role, roles);
  const canConfirm = hasRoleOrAdmin(userRoles, 'production');
  const canSyncMasterBom = hasRoleOrAdmin(userRoles, 'planning');

  const enrichedOrders = useMemo(() => {
    return productionOrders.map((po) => ({
      order: po,
      metrics: computeProductionOrderMetrics(po, fgConfirmations),
    }));
  }, [productionOrders, fgConfirmations]);

  const [prodOrderQuery, setProdOrderQuery] = useState<string>(initialProdOrderNumber || '');
  const [fgCodeQuery, setFgCodeQuery] = useState<string>(() => {
    if (initialProdOrderNumber) {
      const exact = productionOrders.find((p) => p.prodOrderNumber === initialProdOrderNumber);
      if (exact) return exact.sku;
    }
    return '';
  });
  const [selectedProdId, setSelectedProdId] = useState<string>(() => {
    if (initialProdOrderNumber) {
      const exact = productionOrders.find((p) => p.prodOrderNumber === initialProdOrderNumber);
      if (exact) return exact.id;
    }
    return '';
  });

  useEffect(() => {
    if (initialProdOrderNumber) {
      const exact = productionOrders.find((p) => p.prodOrderNumber === initialProdOrderNumber);
      if (exact) {
        setSelectedProdId(exact.id);
        setProdOrderQuery(exact.prodOrderNumber);
        setFgCodeQuery(exact.sku);
      }
    }
  }, [initialProdOrderNumber, productionOrders]);

  const activeEntry = useMemo(
    () => enrichedOrders.find((e) => e.order.id === selectedProdId) || null,
    [enrichedOrders, selectedProdId]
  );

  const prodOrderSuggestions = useMemo<SuggestionOption[]>(() => {
    const fgTrimmed = fgCodeQuery.trim().toLowerCase();
    const list =
      fgTrimmed && !selectedProdId
        ? enrichedOrders.filter((e) => e.order.sku.toLowerCase().includes(fgTrimmed))
        : enrichedOrders;
    const source = list.length > 0 ? list : enrichedOrders;
    return source.map(({ order, metrics }) => ({
      value: order.prodOrderNumber,
      label: `${order.prodOrderNumber} · ${order.sku}`,
      meta: `${order.materialName} · Pending ${formatNumber(metrics.pendingQty)}/${formatNumber(order.orderQty)} ${order.unit}${order.soNumber ? ` · ${order.soNumber}` : ''}`,
    }));
  }, [enrichedOrders, fgCodeQuery, selectedProdId]);

  const fgCodeSuggestions = useMemo<SuggestionOption[]>(() => {
    const bySku = new Map<
      string,
      {
        sku: string;
        materialName: string;
        unit: string;
        primaryPrd: string;
        totalPending: number;
        orderCount: number;
      }
    >();

    // Prefer open orders first when capturing primaryPrd
    const sorted = [...enrichedOrders].sort((a, b) => {
      const aOpen = a.metrics.pendingQty > 0 ? 0 : 1;
      const bOpen = b.metrics.pendingQty > 0 ? 0 : 1;
      return aOpen - bOpen;
    });

    sorted.forEach(({ order, metrics }) => {
      const key = order.sku.toUpperCase();
      const existing = bySku.get(key);
      if (existing) {
        existing.totalPending += metrics.pendingQty;
        existing.orderCount += 1;
      } else {
        bySku.set(key, {
          sku: order.sku,
          materialName: order.materialName,
          unit: order.unit,
          primaryPrd: order.prodOrderNumber,
          totalPending: metrics.pendingQty,
          orderCount: 1,
        });
      }
    });

    return Array.from(bySku.values()).map((item) => ({
      value: item.sku,
      label: `${item.sku} · ${item.materialName}`,
      meta: `PRD: ${item.primaryPrd} · Pending ${formatNumber(item.totalPending)} ${item.unit}${
        item.orderCount > 1 ? ` (${item.orderCount} orders)` : ''
      }`,
    }));
  }, [enrichedOrders]);

  const [yieldQty, setYieldQty] = useState('');
  const [scrapQty, setScrapQty] = useState('');
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [shift, setShift] = useState<ShiftCode>('');
  const [batchOrLot, setBatchOrLot] = useState('');
  const [remarks, setRemarks] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [bomDraft, setBomDraft] = useState<FgBomDraft | null>(null);
  const [lastPosted, setLastPosted] = useState<{
    confirmationNumber: string;
    prodOrderNumber: string;
    sku: string;
    yieldQty: number;
    unit: string;
  } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'COMPLETED'>('ALL');

  const batchSuggestions = useMemo(() => {
    if (!activeEntry) return [];
    const base = buildSuggestedBatchCode(activeEntry.order.sku, shift);
    return [base, `${base}-01`, `${base}-02`];
  }, [activeEntry, shift]);

  const kpis = useMemo(() => {
    let totalOrderQty = 0;
    let totalCompleted = 0;
    let totalPending = 0;
    let totalScrap = 0;
    let activeCount = 0;

    enrichedOrders.forEach(({ order, metrics }) => {
      totalOrderQty += order.orderQty;
      totalCompleted += metrics.completedQty;
      totalPending += metrics.pendingQty;
      totalScrap += metrics.scrapQty;
      if (metrics.status !== 'COMPLETED') activeCount += 1;
    });

    return {
      totalOrders: enrichedOrders.length,
      activeCount,
      totalOrderQty,
      totalCompleted,
      totalPending,
      totalScrap,
    };
  }, [enrichedOrders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedOrders.filter(({ order, metrics }) => {
      if (statusFilter === 'PENDING' && metrics.pendingQty <= 0) return false;
      if (statusFilter === 'COMPLETED' && metrics.status !== 'COMPLETED') return false;
      if (!q) return true;
      return (
        order.prodOrderNumber.toLowerCase().includes(q) ||
        order.planOrderNumber.toLowerCase().includes(q) ||
        (order.soNumber || '').toLowerCase().includes(q) ||
        (order.customer || '').toLowerCase().includes(q) ||
        order.sku.toLowerCase().includes(q) ||
        order.materialName.toLowerCase().includes(q) ||
        order.productionLine.toLowerCase().includes(q)
      );
    });
  }, [enrichedOrders, searchQuery, statusFilter]);

  const findOrderByFgCode = (fgSku: string) => {
    const trimmed = fgSku.trim().toLowerCase();
    if (!trimmed) return null;
    const matches = enrichedOrders.filter(
      (e) => e.order.sku.toLowerCase() === trimmed
    );
    if (matches.length === 0) return null;
    // Prefer open order with pending balance first
    return matches.find((m) => m.metrics.pendingQty > 0) || matches[0];
  };

  const handleProdQueryChange = (val: string) => {
    setProdOrderQuery(val);
    setFormError(null);
    const trimmed = val.trim().toLowerCase();
    if (!trimmed) {
      setSelectedProdId('');
      setFgCodeQuery('');
      return;
    }
    const exact = productionOrders.find(
      (p) => p.prodOrderNumber.toLowerCase() === trimmed
    );
    if (exact) {
      setSelectedProdId(exact.id);
      setFgCodeQuery(exact.sku);
    } else {
      setSelectedProdId('');
    }
  };

  const handleFgCodeQueryChange = (val: string) => {
    setFgCodeQuery(val);
    setFormError(null);
    const trimmed = val.trim().toLowerCase();
    if (!trimmed) {
      setSelectedProdId('');
      setProdOrderQuery('');
      return;
    }
    const matchedEntry = findOrderByFgCode(val);
    if (matchedEntry) {
      setSelectedProdId(matchedEntry.order.id);
      setProdOrderQuery(matchedEntry.order.prodOrderNumber);
      setFgCodeQuery(matchedEntry.order.sku);
    } else {
      setSelectedProdId('');
      setProdOrderQuery('');
    }
  };

  const handleSelectProdOrder = (orderId: string, prodNum: string, sku?: string) => {
    const matched = productionOrders.find((p) => p.id === orderId);
    setSelectedProdId(orderId);
    setProdOrderQuery(prodNum);
    setFgCodeQuery(sku || matched?.sku || '');
    setYieldQty('');
    setScrapQty('');
    setBatchOrLot('');
    setRemarks('');
    setFormError(null);
  };

  const handleClearForm = () => {
    setProdOrderQuery('');
    setFgCodeQuery('');
    setSelectedProdId('');
    setYieldQty('');
    setScrapQty('');
    setShift('');
    setBatchOrLot('');
    setRemarks('');
    setFormError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!activeEntry) {
      setFormError('Select a valid Production Order first.');
      return;
    }

    const goodQty = Number(yieldQty);
    const badQty = scrapQty.trim() === '' ? 0 : Number(scrapQty);

    if (!Number.isFinite(goodQty) || goodQty <= 0) {
      setFormError('Good FG Yield Qty must be greater than zero.');
      return;
    }
    if (goodQty > activeEntry.metrics.pendingQty) {
      setFormError(
        `Yield Qty (${goodQty}) exceeds pending balance (${activeEntry.metrics.pendingQty} ${activeEntry.order.unit}).`
      );
      return;
    }
    if (!Number.isFinite(badQty) || badQty < 0) {
      setFormError('Scrap Qty cannot be negative.');
      return;
    }

    setBomDraft({
      prodOrder: activeEntry.order,
      yieldQty: Number(goodQty.toFixed(2)),
      scrapQty: Number(badQty.toFixed(2)),
      entryDate,
      shift,
      batchOrLot: batchOrLot.trim().toUpperCase(),
      remarks: remarks.trim(),
    });
  };

  const handleConfirmBomAndPost = ({
    bomLines,
    syncMasterBom,
  }: {
    bomLines: BomConsumptionLine[];
    syncMasterBom: boolean;
  }): { ok: boolean; error?: string } => {
    if (!bomDraft) {
      return { ok: false, error: 'Missing FG entry draft.' };
    }

    const res = onPostFgConfirmation({
      productionOrderId: bomDraft.prodOrder.id,
      yieldQty: bomDraft.yieldQty,
      scrapQty: bomDraft.scrapQty,
      entryDate: bomDraft.entryDate,
      shift: bomDraft.shift,
      batchOrLot: bomDraft.batchOrLot,
      remarks: bomDraft.remarks,
      bomLines,
      syncMasterBom,
    });

    if (!res.ok) {
      return { ok: false, error: res.error || 'Unable to post FG confirmation.' };
    }

    setLastPosted({
      confirmationNumber: res.confirmationNumber || 'CNF',
      prodOrderNumber: bomDraft.prodOrder.prodOrderNumber,
      sku: bomDraft.prodOrder.sku,
      yieldQty: bomDraft.yieldQty,
      unit: bomDraft.prodOrder.unit,
    });

    setBomDraft(null);
    setProdOrderQuery('');
    setFgCodeQuery('');
    setSelectedProdId('');
    setYieldQty('');
    setScrapQty('');
    setShift('');
    setBatchOrLot('');
    setRemarks('');
    return { ok: true };
  };

  const renderStatusText = (status: ProdOrderStatus) => {
    switch (status) {
      case 'COMPLETED':
        return <span className="font-mono text-[11px] font-semibold text-emerald-700">COMPLETED</span>;
      case 'PARTIAL':
        return <span className="font-mono text-[11px] font-semibold text-red-700">PARTIAL</span>;
      default:
        return <span className="font-mono text-[11px] font-semibold text-amber-700">RELEASED</span>;
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between gap-2">
          <div>
            <div className="text-[11px] font-medium text-slate-500">Production Orders</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
              {kpis.totalOrders}
            </div>
          </div>
          <span className="text-[11px] font-mono text-amber-700 tabular-nums">
            {kpis.activeCount} open
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between gap-2">
          <div>
            <div className="text-[11px] font-medium text-slate-500">Released Qty</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
              {formatNumber(kpis.totalOrderQty)}
            </div>
          </div>
          <span className="text-[11px] font-mono text-slate-500">Pcs</span>
        </div>
        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between gap-2">
          <div>
            <div className="text-[11px] font-medium text-slate-500">FG Completed (CO11N)</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-emerald-700">
              {formatNumber(kpis.totalCompleted)}
            </div>
          </div>
          <span className="text-[11px] font-mono text-slate-500 tabular-nums">
            {kpis.totalOrderQty > 0
              ? `${Math.round((kpis.totalCompleted / kpis.totalOrderQty) * 100)}%`
              : '0%'}
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between gap-2">
          <div>
            <div className="text-[11px] font-medium text-slate-500">Pending FG</div>
            <div className="text-lg font-semibold font-mono tabular-nums text-amber-700">
              {formatNumber(kpis.totalPending)}
            </div>
          </div>
          <span className="text-[11px] font-mono text-red-600 tabular-nums">
            {formatNumber(kpis.totalScrap)} scrap
          </span>
        </div>
      </div>

      {/* Compact Confirmation Banner */}
      {lastPosted && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-md px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-emerald-950">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              Posted <strong className="font-mono">{lastPosted.confirmationNumber}</strong> · +
              {formatNumber(lastPosted.yieldQty)} {lastPosted.unit}{' '}
              <strong className="font-mono">{lastPosted.sku}</strong> →{' '}
              <span className="font-mono">MPKP / QUAL INS (131)</span> ({lastPosted.prodOrderNumber})
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenInMonitor(lastPosted.prodOrderNumber)}
              className="px-2.5 py-1 text-[11px] font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded whitespace-nowrap"
            >
              COOIS
            </button>
            <button
              type="button"
              onClick={() => setLastPosted(null)}
              className="px-2 py-1 text-[11px] text-emerald-800 hover:bg-emerald-100 rounded whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* CO11N Confirmation Entry Form (Uniform Compact Layout) */}
      <div className="bg-white border border-slate-200 rounded-md">
        <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <PackageCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900 truncate">
              CO11N · FG Production Confirmation (131 Receipt · 263 BOM Consumption)
            </h2>
          </div>
          {!canConfirm && (
            <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap">
              View-Only ({userRoles.map((r) => r.toUpperCase()).join(' + ')})
            </span>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3.5">
          {formError && (
            <div className="px-3 py-2 bg-red-50 border border-red-200 rounded text-xs text-red-800">
              {formError}
            </div>
          )}

          {/* 5-Column Compact Header Row with Bidirectional PRD # <-> FG Code */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Production Order # <span className="text-red-600">*</span>
              </label>
              <SuggestionInput
                value={prodOrderQuery}
                onChange={handleProdQueryChange}
                suggestions={prodOrderSuggestions}
                onSelectOption={(opt) => {
                  const found = productionOrders.find((p) => p.prodOrderNumber === opt.value);
                  if (found) handleSelectProdOrder(found.id, found.prodOrderNumber, found.sku);
                }}
                placeholder="Type PRD #, SO #, or SKU"
                mono
                disabled={!canConfirm}
                required
                ariaLabel="Production Order Number"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                FG Code / SKU <span className="text-red-600">*</span>
              </label>
              <SuggestionInput
                value={fgCodeQuery}
                onChange={handleFgCodeQueryChange}
                suggestions={fgCodeSuggestions}
                onSelectOption={(opt) => {
                  const matchedEntry = findOrderByFgCode(opt.value);
                  if (matchedEntry) {
                    handleSelectProdOrder(
                      matchedEntry.order.id,
                      matchedEntry.order.prodOrderNumber,
                      matchedEntry.order.sku
                    );
                  }
                }}
                placeholder="Enter FG Code (e.g. FG-PC-5L-IND)"
                mono
                disabled={!canConfirm}
                required
                ariaLabel="Finished Good Code"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Confirmation Date <span className="text-red-600">*</span>
              </label>
              <input
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                disabled={!canConfirm}
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600 disabled:bg-slate-100"
                required
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Shift (Optional)
              </label>
              <select
                value={shift}
                onChange={(e) => setShift(e.target.value as ShiftCode)}
                disabled={!canConfirm}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-red-600 disabled:bg-slate-100"
              >
                <option value="">Optional (Not specified)</option>
                <option value="Shift A">Shift A (06:00–14:00)</option>
                <option value="Shift B">Shift B (14:00–22:00)</option>
                <option value="Shift C">Shift C (22:00–06:00)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Remarks (Optional)
              </label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                disabled={!canConfirm}
                placeholder="Hydrostatic / QC remarks"
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600 disabled:bg-slate-100"
              />
            </div>
          </div>

          {/* Compact Entry Strip Table */}
          <div className="border border-slate-200 rounded-md overflow-visible">
            <div className="hidden lg:grid lg:grid-cols-[minmax(220px,1.5fr)_110px_110px_110px_110px_140px] gap-2.5 px-3 py-1.5 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 rounded-t-md">
              <div>SKU · Order Chain</div>
              <div className="text-right">Pending</div>
              <div className="text-right">
                Good FG Qty <span className="text-red-600">*</span>
              </div>
              <div className="text-right">Scrap Qty</div>
              <div>Line</div>
              <div>Batch / Lot # (Optional)</div>
            </div>

            <div className="px-3 py-2 grid grid-cols-1 lg:grid-cols-[minmax(220px,1.5fr)_110px_110px_110px_110px_140px] gap-2.5 lg:items-center">
              <div className="min-w-0">
                {activeEntry ? (
                  <>
                    <div className="font-mono text-xs font-semibold text-slate-900 truncate">
                      {activeEntry.order.sku} · {activeEntry.order.materialName}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 truncate">
                      {activeEntry.order.planOrderNumber}
                      {activeEntry.order.soNumber ? ` ← ${activeEntry.order.soNumber}` : ' · MTS'}
                    </div>
                  </>
                ) : (
                  <span className="text-xs text-slate-400">
                    Type PRD # or FG Code above, or select from queue below
                  </span>
                )}
              </div>

              <div className="lg:text-right font-mono text-xs tabular-nums">
                {activeEntry ? (
                  <span
                    className={`font-semibold ${
                      activeEntry.metrics.pendingQty > 0 ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatNumber(activeEntry.metrics.pendingQty)}/{formatNumber(activeEntry.order.orderQty)}
                  </span>
                ) : (
                  <span className="text-slate-400">—</span>
                )}
              </div>

              <div>
                <input
                  type="number"
                  min="1"
                  max={activeEntry ? activeEntry.metrics.pendingQty : undefined}
                  step="1"
                  value={yieldQty}
                  onChange={(e) => setYieldQty(e.target.value)}
                  disabled={!canConfirm || !activeEntry || activeEntry.metrics.pendingQty <= 0}
                  placeholder={activeEntry ? `Max ${activeEntry.metrics.pendingQty}` : 'Qty'}
                  className="w-full px-2 py-1 text-xs font-mono text-right tabular-nums border border-slate-300 rounded focus:outline-none focus:border-red-600 disabled:bg-slate-100"
                  required
                />
              </div>

              <div>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={scrapQty}
                  onChange={(e) => setScrapQty(e.target.value)}
                  disabled={!canConfirm || !activeEntry || activeEntry.metrics.pendingQty <= 0}
                  placeholder="0"
                  className="w-full px-2 py-1 text-xs font-mono text-right tabular-nums border border-slate-300 rounded focus:outline-none focus:border-red-600 disabled:bg-slate-100"
                />
              </div>

              <div className="text-xs text-slate-700 truncate">
                {activeEntry ? activeEntry.order.productionLine || '—' : '—'}
              </div>

              <div>
                <SuggestionInput
                  value={batchOrLot}
                  onChange={setBatchOrLot}
                  suggestions={batchSuggestions}
                  placeholder={
                    activeEntry
                      ? `Optional (${buildSuggestedBatchCode(activeEntry.order.sku, shift)})`
                      : 'Optional Batch #'
                  }
                  mono
                  disabled={!canConfirm || !activeEntry || activeEntry.metrics.pendingQty <= 0}
                  ariaLabel="FG Batch or Lot Number"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="text-xs font-mono text-slate-500 tabular-nums">
              {activeEntry
                ? `Completed: ${formatNumber(activeEntry.metrics.completedQty)} / ${formatNumber(activeEntry.order.orderQty)} ${activeEntry.order.unit}`
                : 'No order selected'}
            </div>
            {canConfirm && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleClearForm}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md whitespace-nowrap"
                >
                  Clear
                </button>
                <button
                  type="submit"
                  disabled={!activeEntry || activeEntry.metrics.pendingQty <= 0}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 rounded-md whitespace-nowrap"
                >
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  <span>Check BOM (263) &amp; Post (131)</span>
                </button>
              </div>
            )}
          </div>
        </form>
      </div>

      {/* Released Production Orders Queue */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <Factory className="w-4 h-4 text-slate-700 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900">
              Released Production Orders ({filteredOrders.length})
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search PRD #, SO #, SKU..."
                className="pl-8 pr-2.5 py-1 text-xs border border-slate-300 rounded-md w-48 focus:outline-none focus:border-red-600"
              />
            </div>
            <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'PENDING', label: 'Pending' },
                  { id: 'COMPLETED', label: 'Completed' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                    statusFilter === tab.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                <th className="py-2 px-3 whitespace-nowrap">Prod Order #</th>
                <th className="py-2 px-3 whitespace-nowrap">Plan / SO #</th>
                <th className="py-2 px-3">SKU</th>
                <th className="py-2 px-3 whitespace-nowrap">Release / Due</th>
                <th className="py-2 px-3">Line</th>
                <th className="py-2 px-3 text-right whitespace-nowrap">Order</th>
                <th className="py-2 px-3 text-right whitespace-nowrap">Done</th>
                <th className="py-2 px-3 text-right whitespace-nowrap">Pending</th>
                <th className="py-2 px-3 whitespace-nowrap">Status</th>
                <th className="py-2 px-3 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filteredOrders.map(({ order, metrics }) => {
                const isSelected = activeEntry?.order.id === order.id;
                const overdue = isDateOverdue(order.dueDate, metrics.status === 'COMPLETED');
                return (
                  <tr
                    key={order.id}
                    className={`transition-colors ${
                      isSelected ? 'bg-emerald-50/50' : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <td className="py-2 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {order.prodOrderNumber}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap font-mono text-[11px]">
                      <div className="text-indigo-700">{order.planOrderNumber}</div>
                      <div className="text-slate-500">{order.soNumber || 'MTS'}</div>
                    </td>
                    <td className="py-2 px-3 max-w-[200px]">
                      <div className="font-mono font-medium text-slate-900 flex items-center gap-1.5 flex-wrap">
                        <span>{order.sku}</span>
                        {Array.isArray(order.customBom) && (
                          <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold text-amber-800 bg-amber-100 rounded">
                            Custom BOM ({order.customBom.length})
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{order.materialName}</div>
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap font-mono tabular-nums text-[11px]">
                      <div className="text-slate-800">{order.releaseDate}</div>
                      <div className={overdue ? 'text-red-600 font-semibold' : 'text-slate-500'}>
                        Due {order.dueDate}
                      </div>
                    </td>
                    <td className="py-2 px-3 text-slate-700 max-w-[140px] truncate">
                      {order.productionLine}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatNumber(order.orderQty)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                      {formatNumber(metrics.completedQty)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                      <span
                        className={metrics.pendingQty > 0 ? 'text-amber-700' : 'text-emerald-700'}
                      >
                        {formatNumber(metrics.pendingQty)}
                      </span>
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {renderStatusText(metrics.status)}
                      <div className="w-16 h-1 bg-slate-100 rounded-full overflow-hidden mt-1">
                        <div
                          className="h-full bg-emerald-600"
                          style={{ width: `${metrics.completionPct}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          handleSelectProdOrder(order.id, order.prodOrderNumber);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap ${
                          isSelected
                            ? 'bg-emerald-700 text-white'
                            : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        }`}
                      >
                        {isSelected ? 'Selected' : metrics.pendingQty > 0 ? 'Select' : 'View'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent CO11N History */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">
            CO11N History ({fgConfirmations.length})
          </h3>
        </div>
        {fgConfirmations.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No confirmations posted yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                  <th className="py-2 px-3 whitespace-nowrap">Conf #</th>
                  <th className="py-2 px-3 whitespace-nowrap">Date / Shift</th>
                  <th className="py-2 px-3 whitespace-nowrap">Prod / SO #</th>
                  <th className="py-2 px-3">SKU</th>
                  <th className="py-2 px-3 text-right whitespace-nowrap">Good FG</th>
                  <th className="py-2 px-3 text-right whitespace-nowrap">Scrap</th>
                  <th className="py-2 px-3 whitespace-nowrap">Batch / Lot</th>
                  <th className="py-2 px-3 whitespace-nowrap">Operator</th>
                  <th className="py-2 px-3">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {fgConfirmations.slice(0, 20).map((cnf) => (
                  <tr key={cnf.id} className="hover:bg-slate-50/80">
                    <td className="py-2 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {cnf.confirmationNumber}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap font-mono text-[11px] tabular-nums">
                      <div className="text-slate-800">{cnf.entryDate}</div>
                      {cnf.shift ? (
                        <div className="text-slate-500 font-sans">{cnf.shift}</div>
                      ) : null}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap font-mono text-[11px]">
                      <div className="text-indigo-700 font-semibold">{cnf.prodOrderNumber}</div>
                      <div className="text-slate-500">{cnf.soNumber || cnf.planOrderNumber}</div>
                    </td>
                    <td className="py-2 px-3 max-w-[190px]">
                      <div className="font-mono font-medium text-slate-900">{cnf.sku}</div>
                      <div className="text-[11px] text-slate-500 truncate">{cnf.materialName}</div>
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                      +{formatNumber(cnf.yieldQty)} {cnf.unit}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-red-600 tabular-nums whitespace-nowrap">
                      {cnf.scrapQty > 0 ? formatNumber(cnf.scrapQty) : '—'}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-700 whitespace-nowrap">
                      {cnf.batchOrLot || '—'}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <div className="text-slate-800">{cnf.operatorName}</div>
                      <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                        {formatTimestamp(cnf.timestamp)}
                      </div>
                    </td>
                    <td className="py-2 px-3 text-slate-600 max-w-[200px] truncate">
                      {cnf.remarks || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Separate BOM Check & MPKP Stock Availability Interface */}
      <FgBomCheckModal
        draft={bomDraft}
        materials={materials}
        bomItems={bomItems}
        canSyncMasterBom={canSyncMasterBom}
        onConfirmPost={handleConfirmBomAndPost}
        onClose={() => setBomDraft(null)}
      />
    </div>
  );
};
