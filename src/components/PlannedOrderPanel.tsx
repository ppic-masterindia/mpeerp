import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  Layers,
  LayoutList,
  Plus,
  Search,
  Send,
  X,
} from 'lucide-react';
import {
  BomItem,
  FgConfirmation,
  OrderBomItem,
  PlannedOrder,
  ProductionOrder,
  RawMaterial,
  Role,
} from '../types/inventory';
import { hasRoleOrAdmin, resolveRoles } from '../utils/accessControl';
import { isFinishedGood } from '../utils/locations';
import {
  computePlannedOrderMetrics,
  computeProductionOrderMetrics,
  isDateOverdue,
  PlanOrderStatus,
} from '../utils/orderMetrics';
import { formatNumber } from '../utils/storage';
import { MaterialSearchSelect } from './MaterialSearchSelect';
import { OrderBomReviewModal } from './OrderBomReviewModal';

export interface CreatePlannedOrderPayload {
  materialId: string;
  plannedQty: number;
  plannedDate: string;
  remarks: string;
}

export interface ProdOrderQtyUpdate {
  productionOrderId: string;
  orderQty: number;
  hasCustomBomUpdate?: boolean;
  customBom?: OrderBomItem[];
}

export interface UpdatePlannedOrderPayload {
  plannedOrderId: string;
  plannedQty: number;
  plannedDate: string;
  remarks: string;
  hasCustomBomUpdate?: boolean;
  customBom?: OrderBomItem[];
  prodOrderUpdates?: ProdOrderQtyUpdate[];
}

export interface ReleaseToProductionPayload {
  plannedOrderId: string;
  releaseQty: number;
  releaseDate: string;
  dueDate: string;
  productionLine?: string;
  remarks: string;
  hasCustomBomOverride?: boolean;
  customBom?: OrderBomItem[];
}

interface PlannedOrderPanelProps {
  role: Role;
  roles?: Role[];
  materials: RawMaterial[];
  bomItems: BomItem[];
  plannedOrders: PlannedOrder[];
  productionOrders: ProductionOrder[];
  fgConfirmations: FgConfirmation[];
  initialSearchFilter?: string;
  onCreatePlannedOrder: (payload: CreatePlannedOrderPayload) => { ok: boolean; error?: string };
  onUpdatePlannedOrder: (payload: UpdatePlannedOrderPayload) => { ok: boolean; error?: string };
  onReleaseToProduction: (
    payload: ReleaseToProductionPayload
  ) => { ok: boolean; error?: string; prodOrderNumber?: string };
  onOpenInSalesOrder?: (soNumber: string) => void;
  onOpenInFgEntry: (prodOrderNumber: string) => void;
}

type BomModalTarget =
  | { kind: 'release'; plan: PlannedOrder }
  | { kind: 'edit_plan'; plan: PlannedOrder }
  | { kind: 'edit_prd'; plan: PlannedOrder; prodOrder: ProductionOrder }
  | { kind: 'quick_plan'; plan: PlannedOrder };

export const PlannedOrderPanel: React.FC<PlannedOrderPanelProps> = ({
  role,
  roles,
  materials,
  bomItems,
  plannedOrders,
  productionOrders,
  fgConfirmations,
  initialSearchFilter,
  onCreatePlannedOrder,
  onUpdatePlannedOrder,
  onReleaseToProduction,
  onOpenInSalesOrder,
  onOpenInFgEntry,
}) => {
  const canPlanAndRelease = hasRoleOrAdmin(resolveRoles(role, roles), 'planning');

  const fgMaterials = useMemo(
    () => materials.filter((m) => isFinishedGood(m)),
    [materials]
  );

  const [searchQuery, setSearchQuery] = useState(initialSearchFilter || '');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING_RELEASE' | 'FULLY_RELEASED'>(
    'ALL'
  );
  const [viewMode, setViewMode] = useState<'sku_schedule' | 'flat'>(
    initialSearchFilter ? 'flat' : 'sku_schedule'
  );
  const [lookupDraftMaterialId, setLookupDraftMaterialId] = useState('');
  const [activeLookupSku, setActiveLookupSku] = useState('');
  const [lookupPlanNumberInput, setLookupPlanNumberInput] = useState('');
  const [activeLookupPlanQuery, setActiveLookupPlanQuery] = useState('');

  useEffect(() => {
    if (initialSearchFilter !== undefined) {
      setSearchQuery(initialSearchFilter);
      if (initialSearchFilter.trim()) {
        setViewMode('flat');
      }
    }
  }, [initialSearchFilter]);

  // Manual Planned Order — ALL cells empty by default
  const [showManualCreate, setShowManualCreate] = useState(false);
  const [manualMatId, setManualMatId] = useState('');
  const [manualQty, setManualQty] = useState('');
  const [manualDate, setManualDate] = useState('');
  const [manualRemarks, setManualRemarks] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  // Modify Planned Order + Issued Qty per linked PRD
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [editPlannedQty, setEditPlannedQty] = useState('');
  const [editPlannedDate, setEditPlannedDate] = useState('');
  const [editRemarks, setEditRemarks] = useState('');
  const [editProdQtys, setEditProdQtys] = useState<Record<string, string>>({});
  const [editPlanCustomBom, setEditPlanCustomBom] = useState<OrderBomItem[] | undefined>(undefined);
  const [editPlanCustomBomTouched, setEditPlanCustomBomTouched] = useState(false);
  const [editProdCustomBoms, setEditProdCustomBoms] = useState<
    Record<string, { touched: boolean; customBom: OrderBomItem[] | undefined }>
  >({});
  const [editError, setEditError] = useState<string | null>(null);

  // Release to Production — empty cells by default
  const [releasingPlanId, setReleasingPlanId] = useState<string | null>(null);
  const [releaseQty, setReleaseQty] = useState('');
  const [releaseDate, setReleaseDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [releaseRemarks, setReleaseRemarks] = useState('');
  const [releaseCustomBom, setReleaseCustomBom] = useState<OrderBomItem[] | undefined>(undefined);
  const [releaseCustomBomTouched, setReleaseCustomBomTouched] = useState(false);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [bomModalTarget, setBomModalTarget] = useState<BomModalTarget | null>(null);
  const [lastReleasedBanner, setLastReleasedBanner] = useState<{
    prodOrderNumber: string;
    planOrderNumber: string;
    qty: number;
    unit: string;
  } | null>(null);

  // Exclude COMPLETED orders from MD04 (completed orders are monitored in COOIS)
  const activePlans = useMemo(() => {
    return plannedOrders
      .map((plan) => ({
        plan,
        metrics: computePlannedOrderMetrics(plan, productionOrders, fgConfirmations),
      }))
      .filter(({ metrics }) => metrics.status !== 'COMPLETED');
  }, [plannedOrders, productionOrders, fgConfirmations]);

  const kpis = useMemo(() => {
    let totalPlanned = 0;
    let totalReleased = 0;
    let totalPendingRelease = 0;
    let openForRelease = 0;

    activePlans.forEach(({ plan, metrics }) => {
      totalPlanned += plan.plannedQty;
      totalReleased += metrics.releasedQty;
      totalPendingRelease += metrics.pendingReleaseQty;
      if (metrics.pendingReleaseQty > 0) openForRelease += 1;
    });

    return {
      totalCount: activePlans.length,
      openForRelease,
      totalPlanned,
      totalReleased,
      totalPendingRelease,
    };
  }, [activePlans]);

  const filteredPlans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activePlans.filter(({ plan, metrics }) => {
      if (statusFilter === 'PENDING_RELEASE' && metrics.pendingReleaseQty <= 0) return false;
      if (statusFilter === 'FULLY_RELEASED' && metrics.status !== 'FULLY_RELEASED') return false;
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
  }, [activePlans, searchQuery, statusFilter]);

  const lookupFgMaterials = useMemo(() => {
    const byId = new Map<string, RawMaterial>();
    fgMaterials.forEach((m) => byId.set(m.id, m));
    activePlans.forEach(({ plan }) => {
      if (!byId.has(plan.materialId)) {
        const existingMat = materials.find((m) => m.id === plan.materialId);
        if (existingMat) {
          byId.set(existingMat.id, existingMat);
        } else {
          byId.set(plan.materialId, {
            id: plan.materialId,
            sku: plan.sku,
            name: plan.materialName,
            grade: '',
            materialCategory: 'FG',
            currentStock: 0,
            qualityInspectionQty: 0,
            blocLocQty: 0,
            unit: plan.unit,
            binLocation: '',
            unitPrice: 0,
            lastUpdatedBy: '',
            lastUpdatedAt: '',
          });
        }
      }
    });
    return Array.from(byId.values()).sort((a, b) => a.sku.localeCompare(b.sku));
  }, [fgMaterials, activePlans, materials]);

  const activeSkusSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        materialId: string;
        sku: string;
        materialName: string;
        unit: string;
        orderCount: number;
        totalPlanned: number;
        dateCount: number;
        dates: Set<string>;
      }
    >();

    activePlans.forEach(({ plan, metrics }) => {
      if (statusFilter === 'PENDING_RELEASE' && metrics.pendingReleaseQty <= 0) return;
      if (statusFilter === 'FULLY_RELEASED' && metrics.status !== 'FULLY_RELEASED') return;
      const key = plan.sku.toUpperCase();
      const schedDate = plan.plannedDate || plan.soDeliveryDate || 'Unscheduled';
      const existing = map.get(key);
      if (existing) {
        existing.orderCount += 1;
        existing.totalPlanned = Number((existing.totalPlanned + plan.plannedQty).toFixed(2));
        existing.dates.add(schedDate);
        existing.dateCount = existing.dates.size;
      } else {
        const dates = new Set<string>([schedDate]);
        map.set(key, {
          materialId: plan.materialId,
          sku: plan.sku,
          materialName: plan.materialName,
          unit: plan.unit,
          orderCount: 1,
          totalPlanned: Number(plan.plannedQty.toFixed(2)),
          dateCount: 1,
          dates,
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => a.sku.localeCompare(b.sku));
  }, [activePlans, statusFilter]);

  const selectedLookupMaterial = useMemo(() => {
    if (!activeLookupSku) return null;
    const key = activeLookupSku.toUpperCase();
    return (
      lookupFgMaterials.find((m) => m.sku.toUpperCase() === key) ||
      activePlans.find(({ plan }) => plan.sku.toUpperCase() === key)?.plan ||
      null
    );
  }, [activeLookupSku, lookupFgMaterials, activePlans]);

  const selectedSkuSchedule = useMemo(() => {
    const planQuery = activeLookupPlanQuery.trim().toLowerCase();
    if (!activeLookupSku && !planQuery) return null;
    const key = activeLookupSku.toUpperCase();
    const matchingEntries = activePlans
      .filter(({ plan, metrics }) => {
        if (planQuery && !plan.planOrderNumber.toLowerCase().includes(planQuery)) return false;
        if (key && plan.sku.toUpperCase() !== key) return false;
        if (statusFilter === 'PENDING_RELEASE' && metrics.pendingReleaseQty <= 0) return false;
        if (statusFilter === 'FULLY_RELEASED' && metrics.status !== 'FULLY_RELEASED') return false;
        return true;
      })
      .sort((a, b) => {
        const dateA = a.plan.plannedDate || a.plan.soDeliveryDate || '9999-12-31';
        const dateB = b.plan.plannedDate || b.plan.soDeliveryDate || '9999-12-31';
        if (dateA !== dateB) return dateA.localeCompare(dateB);
        const soDateA = a.plan.soDeliveryDate || '9999-12-31';
        const soDateB = b.plan.soDeliveryDate || '9999-12-31';
        if (soDateA !== soDateB) return soDateA.localeCompare(soDateB);
        return a.plan.planOrderNumber.localeCompare(b.plan.planOrderNumber);
      });

    const dateMap = new Map<
      string,
      {
        date: string;
        entries: typeof matchingEntries;
        totalPlanned: number;
        totalIssued: number;
        totalPending: number;
        overdue: boolean;
      }
    >();

    const customerSet = new Set<string>();
    const skuSet = new Set<string>();
    let totalPlanned = 0;
    let totalIssued = 0;
    let totalPending = 0;

    matchingEntries.forEach((entry) => {
      const schedDate = entry.plan.plannedDate || entry.plan.soDeliveryDate || 'Unscheduled';
      customerSet.add((entry.plan.customer || 'MTS / Stock').trim());
      skuSet.add(entry.plan.sku.toUpperCase());
      totalPlanned += entry.plan.plannedQty;
      totalIssued += entry.metrics.releasedQty;
      totalPending += entry.metrics.pendingReleaseQty;

      const entryOverdue = isDateOverdue(
        entry.plan.soDeliveryDate || entry.plan.plannedDate,
        false
      );
      const bucket = dateMap.get(schedDate);
      if (bucket) {
        bucket.entries.push(entry);
        bucket.totalPlanned = Number((bucket.totalPlanned + entry.plan.plannedQty).toFixed(2));
        bucket.totalIssued = Number((bucket.totalIssued + entry.metrics.releasedQty).toFixed(2));
        bucket.totalPending = Number(
          (bucket.totalPending + entry.metrics.pendingReleaseQty).toFixed(2)
        );
        bucket.overdue = bucket.overdue || entryOverdue;
      } else {
        dateMap.set(schedDate, {
          date: schedDate,
          entries: [entry],
          totalPlanned: Number(entry.plan.plannedQty.toFixed(2)),
          totalIssued: Number(entry.metrics.releasedQty.toFixed(2)),
          totalPending: Number(entry.metrics.pendingReleaseQty.toFixed(2)),
          overdue: entryOverdue,
        });
      }
    });

    const firstPlan = matchingEntries[0]?.plan;
    const isMultiSkuPlanSearch = Boolean(planQuery) && !key && skuSet.size > 1;
    const matInfo = key
      ? lookupFgMaterials.find((m) => m.sku.toUpperCase() === key)
      : firstPlan && !isMultiSkuPlanSearch
        ? lookupFgMaterials.find((m) => m.sku.toUpperCase() === firstPlan.sku.toUpperCase())
        : undefined;

    return {
      sku: isMultiSkuPlanSearch
        ? `Plan # "${activeLookupPlanQuery.trim()}"`
        : matInfo?.sku || firstPlan?.sku || activeLookupSku || activeLookupPlanQuery.trim(),
      materialName: isMultiSkuPlanSearch
        ? `${skuSet.size} Matching FG SKUs`
        : matInfo?.name || firstPlan?.materialName || '',
      unit: isMultiSkuPlanSearch ? 'Nos' : matInfo?.unit || firstPlan?.unit || 'Nos',
      isMultiSkuPlanSearch,
      planQueryFilter: activeLookupPlanQuery.trim(),
      entries: matchingEntries,
      dateBuckets: Array.from(dateMap.values()),
      customerCount: customerSet.size,
      totalPlanned: Number(totalPlanned.toFixed(2)),
      totalIssued: Number(totalIssued.toFixed(2)),
      totalPending: Number(totalPending.toFixed(2)),
    };
  }, [activeLookupSku, activeLookupPlanQuery, activePlans, statusFilter, lookupFgMaterials]);

  const handleSelectLookupMaterial = (matId: string) => {
    setLookupDraftMaterialId(matId);
    setLookupPlanNumberInput('');
    setActiveLookupPlanQuery('');
    if (!matId) {
      setActiveLookupSku('');
      return;
    }
    const mat = lookupFgMaterials.find((m) => m.id === matId);
    if (mat) {
      setActiveLookupSku(mat.sku);
    }
  };

  const handleLookupSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedPlan = lookupPlanNumberInput.trim();
    if (trimmedPlan) {
      setActiveLookupPlanQuery(trimmedPlan);
      const needle = trimmedPlan.toLowerCase();
      const matched = activePlans.filter(({ plan }) =>
        plan.planOrderNumber.toLowerCase().includes(needle)
      );
      const uniqueSkus = Array.from(new Set(matched.map(({ plan }) => plan.sku.toUpperCase())));
      if (uniqueSkus.length === 1) {
        const matchedPlan = matched[0].plan;
        setActiveLookupSku(matchedPlan.sku);
        const mat = lookupFgMaterials.find(
          (m) => m.id === matchedPlan.materialId || m.sku.toUpperCase() === matchedPlan.sku.toUpperCase()
        );
        setLookupDraftMaterialId(mat ? mat.id : '');
      } else {
        setActiveLookupSku('');
        setLookupDraftMaterialId('');
      }
      return;
    }

    setActiveLookupPlanQuery('');
    if (!lookupDraftMaterialId) {
      setActiveLookupSku('');
      return;
    }
    const mat = lookupFgMaterials.find((m) => m.id === lookupDraftMaterialId);
    if (mat) {
      setActiveLookupSku(mat.sku);
    }
  };

  const activeReleaseEntry = useMemo(
    () => activePlans.find((e) => e.plan.id === releasingPlanId) || null,
    [activePlans, releasingPlanId]
  );

  const activeEditEntry = useMemo(
    () => activePlans.find((e) => e.plan.id === editingPlanId) || null,
    [activePlans, editingPlanId]
  );

  const editProdSummary = useMemo(() => {
    if (!activeEditEntry) return { totalIssued: 0, plannedNum: 0, pendingNum: 0 };
    const totalIssued = activeEditEntry.metrics.linkedProdOrders.reduce((sum, po) => {
      const val = Number(editProdQtys[po.id] ?? po.orderQty);
      return sum + (Number.isFinite(val) && val > 0 ? val : 0);
    }, 0);
    const plannedNum = Number(editPlannedQty);
    const validPlanned = Number.isFinite(plannedNum) && plannedNum > 0 ? plannedNum : 0;
    return {
      totalIssued: Number(totalIssued.toFixed(2)),
      plannedNum: Number(validPlanned.toFixed(2)),
      pendingNum: Number(Math.max(0, validPlanned - totalIssued).toFixed(2)),
    };
  }, [activeEditEntry, editProdQtys, editPlannedQty]);

  const openReleasePanel = (plan: PlannedOrder) => {
    setEditingPlanId(null);
    setReleasingPlanId(plan.id);
    setReleaseQty('');
    setReleaseDate('');
    setDueDate('');
    setReleaseRemarks('');
    setReleaseCustomBom(plan.customBom);
    setReleaseCustomBomTouched(false);
    setReleaseError(null);
  };

  const openEditPanel = (plan: PlannedOrder, linkedProdOrders: ProductionOrder[]) => {
    setReleasingPlanId(null);
    setEditingPlanId(plan.id);
    setEditPlannedQty(String(plan.plannedQty));
    setEditPlannedDate(plan.plannedDate);
    setEditRemarks(plan.remarks);
    setEditPlanCustomBom(plan.customBom);
    setEditPlanCustomBomTouched(false);
    const initialPrdMap: Record<string, string> = {};
    const initialPrdBoms: Record<
      string,
      { touched: boolean; customBom: OrderBomItem[] | undefined }
    > = {};
    linkedProdOrders.forEach((po) => {
      initialPrdMap[po.id] = String(po.orderQty);
      initialPrdBoms[po.id] = { touched: false, customBom: po.customBom };
    });
    setEditProdQtys(initialPrdMap);
    setEditProdCustomBoms(initialPrdBoms);
    setEditError(null);
  };

  const handleManualCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setManualError(null);
    const qty = Number(manualQty);
    if (!manualMatId) {
      setManualError('Select an FG SKU.');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setManualError('Enter a valid quantity.');
      return;
    }
    if (!manualDate) {
      setManualError('Select Planned Date.');
      return;
    }
    const res = onCreatePlannedOrder({
      materialId: manualMatId,
      plannedQty: Number(qty.toFixed(2)),
      plannedDate: manualDate,
      remarks: manualRemarks.trim(),
    });
    if (!res.ok) {
      setManualError(res.error || 'Failed to create planned order.');
      return;
    }
    setManualMatId('');
    setManualQty('');
    setManualDate('');
    setManualRemarks('');
    setShowManualCreate(false);
  };

  const handleModifySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEditEntry) return;
    setEditError(null);

    const plannedQtyNum = Number(editPlannedQty);
    if (!Number.isFinite(plannedQtyNum) || plannedQtyNum <= 0) {
      setEditError('Enter a valid Planned Qty.');
      return;
    }
    if (!editPlannedDate) {
      setEditError('Select Planned Date.');
      return;
    }

    const prodOrderUpdates: ProdOrderQtyUpdate[] = [];
    let updatedTotalIssued = 0;

    for (const po of activeEditEntry.metrics.linkedProdOrders) {
      const raw = editProdQtys[po.id] ?? String(po.orderQty);
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0) {
        setEditError(`Enter a valid Issued Qty for ${po.prodOrderNumber}.`);
        return;
      }
      const poMetrics = computeProductionOrderMetrics(po, fgConfirmations);
      if (parsed < poMetrics.completedQty) {
        setEditError(
          `${po.prodOrderNumber} min allowed is ${formatNumber(poMetrics.completedQty)} (already confirmed in CO11N).`
        );
        return;
      }
      const rounded = Number(parsed.toFixed(2));
      const bomEntry = editProdCustomBoms[po.id];
      prodOrderUpdates.push({
        productionOrderId: po.id,
        orderQty: rounded,
        ...(bomEntry?.touched
          ? { hasCustomBomUpdate: true, customBom: bomEntry.customBom }
          : {}),
      });
      updatedTotalIssued = Number((updatedTotalIssued + rounded).toFixed(2));
    }

    if (plannedQtyNum < updatedTotalIssued) {
      setEditError(
        `Total Issued Qty (${formatNumber(updatedTotalIssued)}) exceeds Planned Qty (${formatNumber(plannedQtyNum)}).`
      );
      return;
    }

    const res = onUpdatePlannedOrder({
      plannedOrderId: activeEditEntry.plan.id,
      plannedQty: Number(plannedQtyNum.toFixed(2)),
      plannedDate: editPlannedDate,
      remarks: editRemarks.trim(),
      ...(editPlanCustomBomTouched
        ? { hasCustomBomUpdate: true, customBom: editPlanCustomBom }
        : {}),
      prodOrderUpdates,
    });
    if (!res.ok) {
      setEditError(res.error || 'Unable to update.');
      return;
    }
    setEditingPlanId(null);
  };

  const handleReleaseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeReleaseEntry) return;
    setReleaseError(null);
    const qty = Number(releaseQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setReleaseError('Enter release quantity.');
      return;
    }
    if (qty > activeReleaseEntry.metrics.pendingReleaseQty) {
      setReleaseError(`Exceeds pending (${activeReleaseEntry.metrics.pendingReleaseQty}).`);
      return;
    }
    if (!releaseDate) {
      setReleaseError('Select Release Date.');
      return;
    }

    const res = onReleaseToProduction({
      plannedOrderId: activeReleaseEntry.plan.id,
      releaseQty: Number(qty.toFixed(2)),
      releaseDate,
      dueDate: dueDate || activeReleaseEntry.plan.soDeliveryDate || releaseDate,
      remarks: releaseRemarks.trim(),
      hasCustomBomOverride:
        releaseCustomBomTouched || Array.isArray(releaseCustomBom),
      customBom: releaseCustomBom,
    });

    if (!res.ok) {
      setReleaseError(res.error || 'Unable to release.');
      return;
    }

    setLastReleasedBanner({
      prodOrderNumber: res.prodOrderNumber || 'PRD',
      planOrderNumber: activeReleaseEntry.plan.planOrderNumber,
      qty: Number(qty.toFixed(2)),
      unit: activeReleaseEntry.plan.unit,
    });
    setReleasingPlanId(null);
  };

  const renderStatusText = (status: PlanOrderStatus) => {
    switch (status) {
      case 'FULLY_RELEASED':
        return <span className="font-mono text-[11px] font-semibold text-indigo-700">ISSUED</span>;
      case 'PARTIAL_RELEASED':
        return <span className="font-mono text-[11px] font-semibold text-red-700">PARTIAL</span>;
      default:
        return <span className="font-mono text-[11px] font-semibold text-amber-700">OPEN</span>;
    }
  };

  const renderSoNumberWithLink = (soNumber?: string) => {
    if (!soNumber) {
      return <span className="font-mono text-[11px] font-medium text-slate-500">MTS</span>;
    }
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-red-800">
        <span>{soNumber}</span>
        {onOpenInSalesOrder && (
          <button
            type="button"
            onClick={() => onOpenInSalesOrder(soNumber)}
            title={`Open Sales Order ${soNumber}`}
            aria-label={`Open Sales Order ${soNumber}`}
            className="inline-flex items-center justify-center p-0.5 text-red-700 hover:text-red-900 hover:bg-red-50 rounded transition-colors shrink-0"
          >
            <ExternalLink className="w-3 h-3" />
          </button>
        )}
      </span>
    );
  };

  return (
    <div className="space-y-3">
      {/* Compact KPI Strip — Active MD04 Orders Only */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between">
          <span className="text-xs text-slate-500">Active Plan Orders</span>
          <span className="text-lg font-semibold font-mono tabular-nums text-slate-900">
            {kpis.totalCount}
            <span className="text-[11px] font-normal text-amber-700 ml-1.5">
              ({kpis.openForRelease} open)
            </span>
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between">
          <span className="text-xs text-slate-500">Total Planned</span>
          <span className="text-lg font-semibold font-mono tabular-nums text-slate-900">
            {formatNumber(kpis.totalPlanned)}
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between">
          <span className="text-xs text-slate-500">Issued to Prod</span>
          <span className="text-lg font-semibold font-mono tabular-nums text-indigo-700">
            {formatNumber(kpis.totalReleased)}
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between">
          <span className="text-xs text-slate-500">Pending Release</span>
          <span className="text-lg font-semibold font-mono tabular-nums text-amber-700">
            {formatNumber(kpis.totalPendingRelease)}
          </span>
        </div>
      </div>

      {/* Released Confirmation Strip */}
      {lastReleasedBanner && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-md px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-indigo-950">
            <CheckCircle2 className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
            <span>
              <strong className="font-mono">{lastReleasedBanner.planOrderNumber}</strong> →{' '}
              <strong className="font-mono text-indigo-800">
                {lastReleasedBanner.prodOrderNumber}
              </strong>{' '}
              ({formatNumber(lastReleasedBanner.qty)} {lastReleasedBanner.unit})
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenInFgEntry(lastReleasedBanner.prodOrderNumber)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-indigo-700 hover:bg-indigo-800 rounded whitespace-nowrap"
            >
              <span>CO11N FG Entry</span>
              <ArrowRight className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setLastReleasedBanner(null)}
              className="px-2 py-1 text-xs text-indigo-800 hover:bg-indigo-100 rounded"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Compact Release to Production Panel (Partial / Full) */}
      {canPlanAndRelease && activeReleaseEntry && (
        <form
          onSubmit={handleReleaseSubmit}
          className="bg-white border border-indigo-300 rounded-md overflow-visible"
        >
          <div className="px-4 py-2 bg-indigo-50/70 border-b border-indigo-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs min-w-0 flex-wrap">
              <span className="font-semibold text-slate-900">
                Release to Production · {activeReleaseEntry.plan.planOrderNumber}
              </span>
              {activeReleaseEntry.plan.soNumber &&
                renderSoNumberWithLink(activeReleaseEntry.plan.soNumber)}
              <span className="font-mono text-indigo-800">{activeReleaseEntry.plan.sku}</span>
              <span className="font-mono text-amber-700 tabular-nums">
                Pending: {formatNumber(activeReleaseEntry.metrics.pendingReleaseQty)}{' '}
                {activeReleaseEntry.plan.unit}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setReleasingPlanId(null)}
              className="p-1 text-slate-500 hover:text-slate-800"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Release Qty (Max {formatNumber(activeReleaseEntry.metrics.pendingReleaseQty)})
              </label>
              <input
                type="number"
                min="1"
                max={activeReleaseEntry.metrics.pendingReleaseQty}
                step="1"
                value={releaseQty}
                onChange={(e) => setReleaseQty(e.target.value)}
                placeholder={`Max ${activeReleaseEntry.metrics.pendingReleaseQty}`}
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-indigo-600"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Release Date
              </label>
              <input
                type="date"
                value={releaseDate}
                onChange={(e) => setReleaseDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-indigo-600"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Due Date (Optional)
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-indigo-600"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Remarks (Optional)
              </label>
              <input
                type="text"
                value={releaseRemarks}
                onChange={(e) => setReleaseRemarks(e.target.value)}
                placeholder="Optional note..."
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-indigo-600"
              />
            </div>
          </div>

          <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() =>
                  setBomModalTarget({ kind: 'release', plan: activeReleaseEntry.plan })
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-md border whitespace-nowrap transition-colors ${
                  Array.isArray(releaseCustomBom)
                    ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                    : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
                }`}
              >
                <Layers className="w-3.5 h-3.5 text-red-700" />
                <span>
                  {Array.isArray(releaseCustomBom)
                    ? `Review Order BOM · Custom (${releaseCustomBom.length} RMs)`
                    : 'Review FG BOM (Order Only)'}
                </span>
              </button>
              {releaseError && (
                <span className="text-xs text-red-700 font-medium">{releaseError}</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setReleasingPlanId(null)}
                className="px-3 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3.5 py-1 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-md whitespace-nowrap"
              >
                <Send className="w-3 h-3" />
                <span>Convert to Prod Order</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Compact Modify Planned Order & Issued Qty Panel */}
      {canPlanAndRelease && activeEditEntry && (
        <form
          onSubmit={handleModifySubmit}
          className="bg-white border border-red-300 rounded-md overflow-hidden"
        >
          <div className="px-4 py-2 bg-red-50/70 border-b border-red-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs flex-wrap">
              <span className="font-semibold text-slate-900">
                Modify MD04 · {activeEditEntry.plan.planOrderNumber} ({activeEditEntry.plan.sku})
              </span>
              {activeEditEntry.plan.soNumber &&
                renderSoNumberWithLink(activeEditEntry.plan.soNumber)}
              <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                Planned: <strong>{formatNumber(editProdSummary.plannedNum)}</strong> · Issued:{' '}
                <strong className="text-indigo-700">
                  {formatNumber(editProdSummary.totalIssued)}
                </strong>{' '}
                · Pending:{' '}
                <strong className="text-amber-700">
                  {formatNumber(editProdSummary.pendingNum)}
                </strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setEditingPlanId(null)}
              className="p-1 text-slate-500 hover:text-slate-800"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="px-4 py-3 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Planned Qty (Min {formatNumber(editProdSummary.totalIssued)})
                </label>
                <input
                  type="number"
                  min={Math.max(1, editProdSummary.totalIssued)}
                  step="1"
                  value={editPlannedQty}
                  onChange={(e) => setEditPlannedQty(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-red-600"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Planned Date
                </label>
                <input
                  type="date"
                  value={editPlannedDate}
                  onChange={(e) => setEditPlannedDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Remarks</label>
                <input
                  type="text"
                  value={editRemarks}
                  onChange={(e) => setEditRemarks(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                />
              </div>
            </div>

            {/* Editable Issued Qty per Linked Production Order */}
            <div className="border border-slate-200 rounded-md overflow-hidden">
              <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-slate-700 uppercase tracking-wider">
                  Issued Qty · Linked Production Orders ({activeEditEntry.metrics.linkedProdOrders.length})
                </span>
                {activeEditEntry.metrics.pendingReleaseQty > 0 && (
                  <button
                    type="button"
                    onClick={() => openReleasePanel(activeEditEntry.plan)}
                    className="text-indigo-700 hover:underline font-medium whitespace-nowrap"
                  >
                    + Issue New PRD
                  </button>
                )}
              </div>

              {activeEditEntry.metrics.linkedProdOrders.length === 0 ? (
                <div className="px-3 py-2.5 text-xs text-slate-500 flex items-center justify-between gap-2">
                  <span>No Production Order issued yet for this plan.</span>
                  <button
                    type="button"
                    onClick={() => openReleasePanel(activeEditEntry.plan)}
                    className="px-2.5 py-1 text-[11px] font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded whitespace-nowrap"
                  >
                    Release Qty
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {activeEditEntry.metrics.linkedProdOrders.map((po) => {
                    const poMetrics = computeProductionOrderMetrics(po, fgConfirmations);
                    const minAllowed = poMetrics.completedQty;
                    const prdBomState = editProdCustomBoms[po.id];
                    const effectivePrdBom = prdBomState
                      ? prdBomState.customBom
                      : po.customBom;
                    return (
                      <div
                        key={po.id}
                        className="px-3 py-2 grid grid-cols-1 sm:grid-cols-12 items-center gap-2 text-xs"
                      >
                        <div className="sm:col-span-3 font-mono font-semibold text-indigo-800">
                          {po.prodOrderNumber}
                        </div>
                        <div className="sm:col-span-2 font-mono text-[11px] text-slate-600 tabular-nums">
                          Rel: {po.releaseDate}
                        </div>
                        <div className="sm:col-span-2 font-mono text-[11px] text-slate-600 tabular-nums">
                          Due: {po.dueDate}
                        </div>
                        <div className="sm:col-span-2 flex items-center">
                          <button
                            type="button"
                            onClick={() =>
                              setBomModalTarget({
                                kind: 'edit_prd',
                                plan: activeEditEntry.plan,
                                prodOrder: po,
                              })
                            }
                            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border whitespace-nowrap ${
                              Array.isArray(effectivePrdBom)
                                ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            <Layers className="w-3 h-3" />
                            <span>
                              {Array.isArray(effectivePrdBom)
                                ? `BOM (${effectivePrdBom.length})`
                                : 'Order BOM'}
                            </span>
                          </button>
                        </div>
                        <div className="sm:col-span-3 flex items-center justify-end gap-2">
                          <span className="text-[10px] font-mono text-slate-500 whitespace-nowrap">
                            {minAllowed > 0 ? `Min ${formatNumber(minAllowed)}` : '0 = remove'}
                          </span>
                          <input
                            type="number"
                            min={minAllowed}
                            step="1"
                            value={editProdQtys[po.id] ?? String(po.orderQty)}
                            onChange={(e) =>
                              setEditProdQtys((prev) => ({
                                ...prev,
                                [po.id]: e.target.value,
                              }))
                            }
                            aria-label={`Issued Qty for ${po.prodOrderNumber}`}
                            className="w-24 px-2 py-1 text-xs font-mono text-right border border-slate-300 rounded tabular-nums focus:outline-none focus:border-indigo-600"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() =>
                  setBomModalTarget({ kind: 'edit_plan', plan: activeEditEntry.plan })
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-md border whitespace-nowrap ${
                  Array.isArray(editPlanCustomBom)
                    ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                    : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
                }`}
              >
                <Layers className="w-3.5 h-3.5 text-red-700" />
                <span>
                  {Array.isArray(editPlanCustomBom)
                    ? `Review Plan BOM · Custom (${editPlanCustomBom.length})`
                    : 'Review Plan BOM'}
                </span>
              </button>
              <span className="text-xs text-red-700 font-medium">{editError || ''}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditingPlanId(null)}
                className="px-3 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-1 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md"
              >
                Save Changes
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Compact Manual Planned Order Form (All Cells Empty) */}
      {canPlanAndRelease && showManualCreate && (
        <form
          onSubmit={handleManualCreateSubmit}
          className="bg-white border border-slate-300 rounded-md overflow-visible"
        >
          <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900">
              New Manual Planned Order (MD04)
            </span>
            <button
              type="button"
              onClick={() => setShowManualCreate(false)}
              className="p-1 text-slate-500 hover:text-slate-800"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Item Code</label>
              <MaterialSearchSelect
                materials={fgMaterials}
                value={manualMatId}
                onChange={setManualMatId}
                field="sku"
                compact
                label="Item Code"
                placeholder="Enter FG item code"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Item Description
              </label>
              <MaterialSearchSelect
                materials={fgMaterials}
                value={manualMatId}
                onChange={setManualMatId}
                field="name"
                compact
                label="Item Description"
                placeholder="Enter FG description"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Planned Qty
              </label>
              <input
                type="number"
                min="1"
                step="1"
                value={manualQty}
                onChange={(e) => setManualQty(e.target.value)}
                placeholder="Qty"
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-red-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Planned Date
              </label>
              <input
                type="date"
                value={manualDate}
                onChange={(e) => setManualDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Remarks (Optional)
              </label>
              <input
                type="text"
                value={manualRemarks}
                onChange={(e) => setManualRemarks(e.target.value)}
                placeholder="Optional note..."
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
              />
            </div>
          </div>
          <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
            <span className="text-xs text-red-700 font-medium">{manualError || ''}</span>
            <button
              type="submit"
              className="px-3.5 py-1 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md"
            >
              Create Plan Order
            </button>
          </div>
        </form>
      )}

      {/* Compact MD04 — SAP Single-SKU Lookup & Flat List View */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">MD04 · Planned Orders</h2>
            <span className="font-mono text-[11px] text-slate-500">
              {activeSkusSummary.length} {activeSkusSummary.length === 1 ? 'SKU' : 'SKUs'} ·{' '}
              {activePlans.length} active
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {viewMode === 'flat' && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Plan, SO, Customer, SKU..."
                  className="pl-8 pr-2.5 py-1 text-xs border border-slate-300 rounded-md w-52 focus:outline-none focus:border-red-600"
                />
              </div>
            )}
            <div
              className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs"
              role="group"
              aria-label="MD04 view mode"
            >
              <button
                type="button"
                onClick={() => setViewMode('sku_schedule')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 font-medium whitespace-nowrap ${
                  viewMode === 'sku_schedule'
                    ? 'bg-red-700 text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-50'
                }`}
                title="SAP MD04 single FG SKU lookup by Code & Description"
              >
                <CalendarDays className="w-3.5 h-3.5" />
                <span>By SKU</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('flat')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 font-medium whitespace-nowrap ${
                  viewMode === 'flat'
                    ? 'bg-red-700 text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-50'
                }`}
                title="Show all planned orders in a single flat list"
              >
                <LayoutList className="w-3.5 h-3.5" />
                <span>List</span>
              </button>
            </div>
            <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'PENDING_RELEASE', label: 'Pending' },
                  { id: 'FULLY_RELEASED', label: 'Issued' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 font-medium whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            {canPlanAndRelease && (
              <button
                type="button"
                onClick={() => setShowManualCreate((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Manual Plan</span>
              </button>
            )}
          </div>
        </div>

        {viewMode === 'sku_schedule' ? (
          <div>
            {/* SAP-Style Single FG Material Selection Screen */}
            <form
              onSubmit={handleLookupSearchSubmit}
              className="p-4 bg-slate-50/70 border-b border-slate-200 space-y-3"
            >
              <div className="max-w-3xl bg-white border border-slate-300 rounded-md overflow-hidden shadow-2xs">
                <div className="px-3.5 py-1.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between text-[11px] font-semibold text-slate-700">
                  <span>MD04 · Stock / Requirements Selection Criteria</span>
                  <span className="font-normal text-slate-500">
                    Enter Plan Order #, FG Code or Description &amp; press Enter
                  </span>
                </div>
                <div className="p-3.5 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                    <label
                      htmlFor="md04-plan-order-input"
                      className="sm:col-span-3 text-xs font-medium text-slate-700"
                    >
                      Plan Order Number
                    </label>
                    <div className="sm:col-span-9">
                      <input
                        id="md04-plan-order-input"
                        type="text"
                        list="md04-plan-order-numbers"
                        value={lookupPlanNumberInput}
                        onChange={(e) => setLookupPlanNumberInput(e.target.value)}
                        placeholder="Type Plan Order # (e.g. PLN-...) and press Enter"
                        autoComplete="off"
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                      />
                      <datalist id="md04-plan-order-numbers">
                        {activePlans.map(({ plan }) => (
                          <option
                            key={plan.id}
                            value={plan.planOrderNumber}
                          >{`${plan.planOrderNumber} · ${plan.sku} (${plan.plannedDate})`}</option>
                        ))}
                      </datalist>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                    <label className="sm:col-span-3 text-xs font-medium text-slate-700">
                      FG Material Code
                    </label>
                    <div className="sm:col-span-9">
                      <MaterialSearchSelect
                        materials={lookupFgMaterials}
                        value={lookupDraftMaterialId}
                        onChange={handleSelectLookupMaterial}
                        field="sku"
                        compact
                        label="FG Material Code"
                        placeholder="Type FG code (e.g. FG-...) and press Enter"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                    <label className="sm:col-span-3 text-xs font-medium text-slate-700">
                      FG Description
                    </label>
                    <div className="sm:col-span-9">
                      <MaterialSearchSelect
                        materials={lookupFgMaterials}
                        value={lookupDraftMaterialId}
                        onChange={handleSelectLookupMaterial}
                        field="name"
                        compact
                        label="FG Description"
                        placeholder="Type FG description and press Enter"
                      />
                    </div>
                  </div>
                  <div className="pt-1 flex items-center gap-2">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md whitespace-nowrap"
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>Search</span>
                    </button>
                    {(lookupDraftMaterialId ||
                      activeLookupSku ||
                      lookupPlanNumberInput ||
                      activeLookupPlanQuery) && (
                      <button
                        type="button"
                        onClick={() => {
                          setLookupDraftMaterialId('');
                          setActiveLookupSku('');
                          setLookupPlanNumberInput('');
                          setActiveLookupPlanQuery('');
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Quick-Pick Active SKUs Strip */}
              {activeSkusSummary.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mr-1">
                    Active FG SKUs:
                  </span>
                  {activeSkusSummary.map((item) => {
                    const isSelected =
                      !activeLookupPlanQuery &&
                      activeLookupSku.toUpperCase() === item.sku.toUpperCase();
                    return (
                      <button
                        key={item.sku}
                        type="button"
                        onClick={() => {
                          setLookupPlanNumberInput('');
                          setActiveLookupPlanQuery('');
                          setLookupDraftMaterialId(item.materialId);
                          setActiveLookupSku(item.sku);
                        }}
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border font-mono transition-colors ${
                          isSelected
                            ? 'bg-red-700 text-white border-red-700 font-semibold'
                            : 'bg-white text-slate-700 border-slate-300 hover:border-red-400 hover:bg-red-50/50'
                        }`}
                        title={`${item.sku} — ${item.materialName}`}
                      >
                        <span>{item.sku}</span>
                        <span
                          className={`text-[10px] ${
                            isSelected ? 'text-red-100' : 'text-slate-500'
                          }`}
                        >
                          ({item.dateCount}d · {formatNumber(item.totalPlanned)})
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </form>

            {/* Single-SKU / Plan Order Chronological Schedule Result */}
            {(!activeLookupSku && !activeLookupPlanQuery) || !selectedSkuSchedule ? (
              <div className="py-10 px-4 text-center text-xs text-slate-500">
                Enter a <strong>Plan Order Number</strong>, <strong>FG Material Code</strong>, or{' '}
                <strong>FG Description</strong> above and press <strong>Enter</strong> (or click an
                active FG SKU) to view scheduled planned quantities by date and Sales Order links.
              </div>
            ) : (
              <div>
                {/* Selected Single-SKU / Plan Search Header Summary */}
                <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-sm font-bold text-slate-900">
                        {selectedSkuSchedule.sku}
                      </span>
                      <span className="text-xs font-medium text-slate-700 truncate">
                        {selectedSkuSchedule.materialName ||
                          (selectedLookupMaterial && 'name' in selectedLookupMaterial
                            ? selectedLookupMaterial.name
                            : '')}
                      </span>
                      {selectedSkuSchedule.planQueryFilter && (
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-mono bg-red-50 text-red-800 border border-red-200 rounded">
                          <span>Plan #: {selectedSkuSchedule.planQueryFilter}</span>
                          {activeLookupSku && (
                            <button
                              type="button"
                              onClick={() => {
                                setLookupPlanNumberInput('');
                                setActiveLookupPlanQuery('');
                              }}
                              className="text-[10px] font-sans font-semibold underline hover:text-red-950"
                            >
                              Show all dates
                            </button>
                          )}
                        </span>
                      )}
                      <span className="font-mono text-[11px] text-slate-500">
                        · {selectedSkuSchedule.entries.length}{' '}
                        {selectedSkuSchedule.entries.length === 1 ? 'Order' : 'Orders'} ·{' '}
                        {selectedSkuSchedule.customerCount}{' '}
                        {selectedSkuSchedule.customerCount === 1 ? 'Customer' : 'Customers'} ·{' '}
                        {selectedSkuSchedule.dateBuckets.length}{' '}
                        {selectedSkuSchedule.dateBuckets.length === 1 ? 'Date' : 'Dates'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 text-xs font-mono tabular-nums shrink-0">
                    <div className="text-right">
                      <div className="text-[10px] font-sans uppercase tracking-wider text-slate-500">
                        Total Planned
                      </div>
                      <div className="font-semibold text-slate-900">
                        {formatNumber(selectedSkuSchedule.totalPlanned)}{' '}
                        <span className="text-[10px] font-normal text-slate-500">
                          {selectedSkuSchedule.unit}
                        </span>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] font-sans uppercase tracking-wider text-slate-500">
                        Issued
                      </div>
                      <div className="font-semibold text-indigo-700">
                        {formatNumber(selectedSkuSchedule.totalIssued)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] font-sans uppercase tracking-wider text-slate-500">
                        Pending
                      </div>
                      <div
                        className={`font-semibold ${
                          selectedSkuSchedule.totalPending > 0
                            ? 'text-amber-700'
                            : 'text-slate-400'
                        }`}
                      >
                        {formatNumber(selectedSkuSchedule.totalPending)}
                      </div>
                    </div>
                  </div>
                </div>

                {selectedSkuSchedule.entries.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">
                    No active planned orders found for{' '}
                    <span className="font-mono font-semibold text-slate-700">
                      {selectedSkuSchedule.sku}
                    </span>
                    .
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                          <th className="py-2 px-3 whitespace-nowrap">Scheduled Date</th>
                          <th className="py-2 px-2.5 text-right whitespace-nowrap">Planned Qty</th>
                          <th className="py-2 px-2.5 whitespace-nowrap">Sales Order</th>
                          <th className="py-2 px-2.5">Customer</th>
                          <th className="py-2 px-2.5 whitespace-nowrap">Plan #</th>
                          <th className="py-2 px-2.5 text-right whitespace-nowrap">Issued</th>
                          <th className="py-2 px-2.5 text-right whitespace-nowrap">Pending</th>
                          <th className="py-2 px-2.5 whitespace-nowrap">Prod Orders</th>
                          <th className="py-2 px-2.5 whitespace-nowrap">Status</th>
                          <th className="py-2 px-3 text-right whitespace-nowrap">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="text-xs">
                        {selectedSkuSchedule.dateBuckets.map((bucket, bucketIdx) =>
                          bucket.entries.map(({ plan, metrics }, entryIdx) => {
                            const overdue = isDateOverdue(
                              plan.soDeliveryDate || plan.plannedDate,
                              false
                            );
                            const isFirstInDateBucket = entryIdx === 0;
                            const rowBorderClass =
                              isFirstInDateBucket && bucketIdx > 0
                                ? 'border-t-2 border-slate-200'
                                : entryIdx > 0
                                  ? 'border-t border-slate-100'
                                  : '';

                            return (
                              <tr
                                key={plan.id}
                                className={`hover:bg-slate-50/80 ${rowBorderClass}`}
                              >
                                <td className="py-2 px-3 whitespace-nowrap font-mono tabular-nums text-[11px] align-top">
                                  <div
                                    className={
                                      overdue
                                        ? 'text-red-700 font-semibold'
                                        : 'text-slate-900 font-medium'
                                    }
                                  >
                                    <Calendar className="w-3 h-3 inline mr-1" />
                                    {plan.plannedDate}
                                  </div>
                                  {plan.soDeliveryDate && (
                                    <div className="text-[10px] text-slate-500">
                                      SO: {plan.soDeliveryDate}
                                    </div>
                                  )}
                                  {isFirstInDateBucket && bucket.entries.length > 1 && (
                                    <div className="text-[10px] font-medium text-indigo-700 mt-0.5">
                                      Date Total: {formatNumber(bucket.totalPlanned)}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap align-top">
                                  {formatNumber(plan.plannedQty)}{' '}
                                  <span className="text-[10px] font-normal text-slate-500">
                                    {plan.unit}
                                  </span>
                                </td>
                                <td className="py-2 px-2.5 whitespace-nowrap align-top">
                                  {renderSoNumberWithLink(plan.soNumber)}
                                </td>
                                <td className="py-2 px-2.5 text-slate-700 max-w-[190px] truncate align-top">
                                  {plan.customer || 'Stock / MTS'}
                                </td>
                                <td className="py-2 px-2.5 whitespace-nowrap align-top">
                                  <div className="font-mono font-semibold text-slate-900">
                                    {plan.planOrderNumber}
                                  </div>
                                  {selectedSkuSchedule.isMultiSkuPlanSearch && (
                                    <div className="text-[10px] font-mono text-slate-500">
                                      {plan.sku}
                                    </div>
                                  )}
                                  {Array.isArray(plan.customBom) && (
                                    <span className="inline-block mt-0.5 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-amber-800 bg-amber-100 rounded">
                                      Custom BOM
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono font-semibold text-indigo-700 tabular-nums align-top">
                                  {formatNumber(metrics.releasedQty)}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono font-semibold tabular-nums align-top">
                                  <span
                                    className={
                                      metrics.pendingReleaseQty > 0
                                        ? 'text-amber-700'
                                        : 'text-slate-400'
                                    }
                                  >
                                    {formatNumber(metrics.pendingReleaseQty)}
                                  </span>
                                </td>
                                <td className="py-2 px-2.5 whitespace-nowrap align-top">
                                  {metrics.linkedProdOrders.length === 0 ? (
                                    <span className="text-slate-400">—</span>
                                  ) : (
                                    <div className="space-y-0.5">
                                      {metrics.linkedProdOrders.map((po) => (
                                        <button
                                          key={po.id}
                                          type="button"
                                          onClick={() => onOpenInFgEntry(po.prodOrderNumber)}
                                          className="block font-mono text-[11px] text-indigo-700 hover:underline text-left"
                                        >
                                          {po.prodOrderNumber} ({formatNumber(po.orderQty)})
                                          {Array.isArray(po.customBom) ? ' ★BOM' : ''}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 px-2.5 whitespace-nowrap align-top">
                                  {renderStatusText(metrics.status)}
                                </td>
                                <td className="py-2 px-3 text-right whitespace-nowrap align-top">
                                  {canPlanAndRelease ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setBomModalTarget({ kind: 'quick_plan', plan })
                                        }
                                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border whitespace-nowrap ${
                                          Array.isArray(plan.customBom)
                                            ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                                        }`}
                                        title="Review & edit FG BOM for this order only (Master BOM unchanged)"
                                      >
                                        <Layers className="w-3 h-3" />
                                        <span>BOM</span>
                                      </button>
                                      {metrics.pendingReleaseQty > 0 && (
                                        <button
                                          type="button"
                                          onClick={() => openReleasePanel(plan)}
                                          className="px-2 py-0.5 text-[11px] font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded whitespace-nowrap"
                                        >
                                          Release
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openEditPanel(plan, metrics.linkedProdOrders)
                                        }
                                        className="px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                                      >
                                        Edit
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="text-[11px] text-slate-400">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : filteredPlans.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            No active planned orders found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                  <th className="py-2 px-3 whitespace-nowrap">Plan #</th>
                  <th className="py-2 px-2.5 whitespace-nowrap">SO / Customer</th>
                  <th className="py-2 px-2.5">FG SKU</th>
                  <th className="py-2 px-2.5 whitespace-nowrap">Plan / SO Date</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">Planned</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">Issued</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">Pending</th>
                  <th className="py-2 px-2.5 whitespace-nowrap">Prod Orders</th>
                  <th className="py-2 px-2.5 whitespace-nowrap">Status</th>
                  <th className="py-2 px-3 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredPlans.map(({ plan, metrics }) => {
                  const overdue = isDateOverdue(plan.soDeliveryDate || plan.plannedDate, false);
                  return (
                    <tr key={plan.id} className="hover:bg-slate-50/80">
                      <td className="py-2 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {plan.planOrderNumber}
                      </td>
                      <td className="py-2 px-2.5 max-w-[180px]">
                        <div>{renderSoNumberWithLink(plan.soNumber)}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {plan.customer || 'Stock'}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 max-w-[200px]">
                        <div className="font-mono font-medium text-slate-900 flex items-center gap-1.5 flex-wrap">
                          <span>{plan.sku}</span>
                          {Array.isArray(plan.customBom) && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold text-amber-800 bg-amber-100 rounded">
                              Custom BOM
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {plan.materialName}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap font-mono tabular-nums text-[11px]">
                        <div className={overdue ? 'text-red-700 font-semibold' : 'text-slate-800'}>
                          <Calendar className="w-3 h-3 inline mr-1" />
                          {plan.plannedDate}
                        </div>
                        {plan.soDeliveryDate && (
                          <div className="text-[10px] text-slate-500">
                            SO: {plan.soDeliveryDate}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {formatNumber(plan.plannedQty)}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono font-semibold text-indigo-700 tabular-nums">
                        {formatNumber(metrics.releasedQty)}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono font-semibold tabular-nums">
                        <span
                          className={
                            metrics.pendingReleaseQty > 0 ? 'text-amber-700' : 'text-slate-400'
                          }
                        >
                          {formatNumber(metrics.pendingReleaseQty)}
                        </span>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        {metrics.linkedProdOrders.length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <div className="space-y-0.5">
                            {metrics.linkedProdOrders.map((po) => (
                              <button
                                key={po.id}
                                type="button"
                                onClick={() => onOpenInFgEntry(po.prodOrderNumber)}
                                className="block font-mono text-[11px] text-indigo-700 hover:underline text-left"
                              >
                                {po.prodOrderNumber} ({formatNumber(po.orderQty)})
                                {Array.isArray(po.customBom) ? ' ★BOM' : ''}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        {renderStatusText(metrics.status)}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        {canPlanAndRelease ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setBomModalTarget({ kind: 'quick_plan', plan })}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border whitespace-nowrap ${
                                Array.isArray(plan.customBom)
                                  ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                              }`}
                              title="Review & edit FG BOM for this order only (Master BOM unchanged)"
                            >
                              <Layers className="w-3 h-3" />
                              <span>BOM</span>
                            </button>
                            {metrics.pendingReleaseQty > 0 && (
                              <button
                                type="button"
                                onClick={() => openReleasePanel(plan)}
                                className="px-2 py-0.5 text-[11px] font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded whitespace-nowrap"
                              >
                                Release
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditPanel(plan, metrics.linkedProdOrders)}
                              className="px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                            >
                              Edit
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Order-Specific BOM Review Modal (Master BOM Never Modified) */}
      {bomModalTarget && (() => {
        const plan = bomModalTarget.plan;
        let title = 'Review Order BOM';
        let contextLabel = `${plan.planOrderNumber}${plan.soNumber ? ` · ${plan.soNumber}` : ''}`;
        let orderQty = plan.plannedQty;
        let initialCustomBom: OrderBomItem[] | undefined = plan.customBom;

        if (bomModalTarget.kind === 'release') {
          title = 'Review Production Order BOM · Before Release';
          const parsedRel = Number(releaseQty);
          const pendingQty =
            activeReleaseEntry?.metrics.pendingReleaseQty || plan.plannedQty;
          orderQty =
            Number.isFinite(parsedRel) && parsedRel > 0 ? parsedRel : pendingQty;
          contextLabel = `New PRD from ${plan.planOrderNumber}${plan.soNumber ? ` (${plan.soNumber})` : ''}`;
          initialCustomBom = releaseCustomBom;
        } else if (bomModalTarget.kind === 'edit_plan') {
          title = 'Review Planned Order BOM (MD04)';
          const parsedPlan = Number(editPlannedQty);
          orderQty =
            Number.isFinite(parsedPlan) && parsedPlan > 0
              ? parsedPlan
              : plan.plannedQty;
          initialCustomBom = editPlanCustomBom;
        } else if (bomModalTarget.kind === 'edit_prd') {
          const po = bomModalTarget.prodOrder;
          title = `Review Production Order BOM · ${po.prodOrderNumber}`;
          const parsedPrd = Number(editProdQtys[po.id] ?? po.orderQty);
          orderQty =
            Number.isFinite(parsedPrd) && parsedPrd > 0 ? parsedPrd : po.orderQty;
          contextLabel = `${po.prodOrderNumber}${po.soNumber ? ` · ${po.soNumber}` : ''}`;
          initialCustomBom = editProdCustomBoms[po.id]
            ? editProdCustomBoms[po.id].customBom
            : po.customBom;
        } else if (bomModalTarget.kind === 'quick_plan') {
          title = `Review Order BOM · ${plan.planOrderNumber}`;
          orderQty = plan.plannedQty;
          initialCustomBom = plan.customBom;
        }

        return (
          <OrderBomReviewModal
            isOpen={true}
            title={title}
            contextLabel={contextLabel}
            fgMaterial={{
              id: plan.materialId,
              sku: plan.sku,
              name: plan.materialName,
              unit: plan.unit,
            }}
            orderQty={orderQty}
            materials={materials}
            masterBomItems={bomItems}
            initialCustomBom={initialCustomBom}
            onSave={(nextCustomBom) => {
              if (bomModalTarget.kind === 'release') {
                setReleaseCustomBom(nextCustomBom);
                setReleaseCustomBomTouched(true);
              } else if (bomModalTarget.kind === 'edit_plan') {
                setEditPlanCustomBom(nextCustomBom);
                setEditPlanCustomBomTouched(true);
              } else if (bomModalTarget.kind === 'edit_prd') {
                const poId = bomModalTarget.prodOrder.id;
                setEditProdCustomBoms((prev) => ({
                  ...prev,
                  [poId]: { touched: true, customBom: nextCustomBom },
                }));
              } else if (bomModalTarget.kind === 'quick_plan') {
                onUpdatePlannedOrder({
                  plannedOrderId: plan.id,
                  plannedQty: plan.plannedQty,
                  plannedDate: plan.plannedDate,
                  remarks: plan.remarks,
                  hasCustomBomUpdate: true,
                  customBom: nextCustomBom,
                });
              }
            }}
            onClose={() => setBomModalTarget(null)}
          />
        );
      })()}
    </div>
  );
};
