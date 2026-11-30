import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  CheckCircle2,
  ClipboardCheck,
  Factory,
  Flame,
  Lock,
  Plus,
  Trash2,
  Truck,
  Undo2,
  X,
} from 'lucide-react';
import { APPROVED_CUSTOMERS, APPROVED_SUPPLIERS, PRODUCTION_LINES } from '../data/publicSeedData';
import {
  FactoryLocationCode,
  PurchaseOrder,
  RawMaterial,
  Role,
  SalesOrder,
  Transaction,
} from '../types/inventory';
import { hasRole, resolveRoles } from '../utils/accessControl';
import { getLocationQty, isFinishedGood } from '../utils/locations';
import { CompactSlipPrefix, generateCompactSlipNumber } from '../utils/orderNumbers';
import { formatCurrencyINR, formatNumber } from '../utils/storage';
import { buildLatestFgSalesPriceMap, resolveMaterialUnitPrice } from '../utils/valuation';
import { MaterialSearchSelect } from './MaterialSearchSelect';
import { QualityApprovalPayload } from './QualityApprovalModal';
import { SuggestionInput } from './SuggestionInput';

export type StoreMovementMode =
  | 'inward'
  | 'quality_approval'
  | 'outward'
  | 'fg_transfer'
  | 'warehouse_ops'
  | 'internal_bloc'
  | 'supplier_return'
  | 'scrap';

export interface InwardOutwardLineInput {
  materialId: string;
  quantity: number;
  rejectedQty?: number;
  invoiceUnitPrice?: number;
  batchOrLot?: string;
  poId?: string;
  poNumber?: string;
  poUnitPrice?: number;
}

export interface InwardOutwardBatchPayload {
  type: 'INWARD' | 'OUTWARD';
  reverse?: boolean;
  reference: string;
  counterparty: string;
  date: string;
  remarks: string;
  items: InwardOutwardLineInput[];
}

export interface FgMovementPayload {
  action: '131' | '311';
  materialId: string;
  quantity: number;
  reference: string;
  batchOrLot: string;
  date: string;
  remarks: string;
}

export interface WarehouseMovementPayload {
  action: '601' | '651';
  source?: 'UNRESTRICTED' | 'RESERVE';
  materialId: string;
  quantity: number;
  customer: string;
  reference: string;
  batchOrLot: string;
  date: string;
  remarks: string;
}

interface UnifiedRowDraft {
  rowId: string;
  materialId: string;
  quantity: string;
  secondaryQty: string; // Bloc Loc (101) or Rejected Qty (321/350)
  unitPrice: string;
  batchOrLot: string;
  poId?: string; // '' = auto-match open PO, 'NONE' = explicit Without PO, or PO id
}

interface OpenPoMatch {
  po: PurchaseOrder;
  orderedQty: number;
  receivedQty: number;
  pendingQty: number;
  unitPrice: number;
  unit: string;
}

interface StoreMovementWorkflowProps {
  role: Role;
  roles?: Role[];
  canApproveQuality: boolean;
  materials: RawMaterial[];
  purchaseOrders: PurchaseOrder[];
  salesOrders?: SalesOrder[];
  transactions: Transaction[];
  preselectedMaterialId?: string;
  initialQualityLocation?: 'MPKS' | 'MPKP';
  prefilledPo?: PurchaseOrder | null;
  onClearPrefills?: () => void;
  mode: StoreMovementMode;
  onModeChange: (mode: StoreMovementMode) => void;
  onSubmitInwardOutward: (payload: InwardOutwardBatchPayload) => { ok: boolean; error?: string };
  onSubmitQualityApproval: (payload: QualityApprovalPayload) => { ok: boolean; error?: string };
  onSubmitFgMovement: (payload: FgMovementPayload) => { ok: boolean; error?: string };
  onSubmitWarehouseMovement: (payload: WarehouseMovementPayload) => { ok: boolean; error?: string };
  onSubmitInternalMove: (payload: {
    materialId: string;
    location: FactoryLocationCode;
    quantity: number;
    reference: string;
    holdCategory: string;
    date: string;
    remarks: string;
    direction?: 'to_bloc' | 'to_store';
    fromReturn?: boolean;
  }) => { ok: boolean; error?: string };
  onSubmitSupplierReturn: (payload: {
    materialId: string;
    quantity: number;
    supplier: string;
    reference: string;
    batchOrLot: string;
    date: string;
    remarks: string;
  }) => { ok: boolean; error?: string };
  onSubmitScrap: (payload: {
    materialId: string;
    location: FactoryLocationCode;
    quantity: number;
    source: 'store' | 'bloc';
    reference: string;
    costCenter: string;
    date: string;
    remarks: string;
  }) => { ok: boolean; error?: string };
}

const HOLD_CATEGORIES = [
  'Incoming QC Rejection',
  'In-Process Deviation Form',
  'In-Store / Warehouse Damage',
  'Surface / Gauge Defect',
  'Customer Return Inspection Hold',
  'Dimensional Non-Conformance',
];

const RELEASE_CATEGORIES = [
  'QC Re-Inspection Cleared',
  'Rework / Sorting Passed',
  'Customer Return Cleared to Resale',
  'Wrongly Quarantined — Reversal',
  'Vendor Concession Approved',
];

const SCRAP_COST_CENTERS = [
  'CC-101 · Deep Drawing & Hydraulic Press',
  'CC-102 · Annealing, Buffing & Polishing',
  'CC-103 · Final Assembly & Fitting',
  'CC-104 · Hydro / Burst Test & QC Lab',
  'CC-105 · Material Handling & Store Damage',
  'CC-106 · Warehouse Transit & Return Damage',
];

const ALLOWED_MODES_BY_ROLE: Record<Role, StoreMovementMode[]> = {
  admin: [
    'inward',
    'quality_approval',
    'outward',
    'fg_transfer',
    'warehouse_ops',
    'internal_bloc',
    'supplier_return',
    'scrap',
  ],
  store: ['inward', 'outward', 'internal_bloc', 'supplier_return'],
  quality: ['quality_approval', 'internal_bloc', 'scrap'],
  production: ['outward', 'fg_transfer', 'internal_bloc', 'scrap'],
  warehouse: ['fg_transfer', 'warehouse_ops', 'internal_bloc', 'scrap'],
  planning: [],
  viewer: [],
};

const MODE_CONFIG: Array<{
  id: StoreMovementMode;
  label: string;
  activeClass: string;
  submitClass: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'inward',
    label: '101 · Inward (MPKS)',
    activeClass: 'bg-emerald-700 text-white',
    submitClass: 'bg-emerald-700 hover:bg-emerald-800',
    icon: <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />,
  },
  {
    id: 'quality_approval',
    label: '321/350 · Quality Gate',
    activeClass: 'bg-teal-700 text-white',
    submitClass: 'bg-teal-700 hover:bg-teal-800',
    icon: <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />,
  },
  {
    id: 'outward',
    label: '261/262 · MPKS ↔ MPKP',
    activeClass: 'bg-red-700 text-white',
    submitClass: 'bg-red-700 hover:bg-red-800',
    icon: <ArrowUpFromLine className="w-3.5 h-3.5 shrink-0" />,
  },
  {
    id: 'fg_transfer',
    label: '131/311 · FG & MPKW',
    activeClass: 'bg-indigo-700 text-white',
    submitClass: 'bg-indigo-700 hover:bg-indigo-800',
    icon: <Factory className="w-3.5 h-3.5 shrink-0" />,
  },
  {
    id: 'warehouse_ops',
    label: '601/651 · Warehouse (MPKW)',
    activeClass: 'bg-emerald-800 text-white',
    submitClass: 'bg-emerald-800 hover:bg-emerald-900',
    icon: <Truck className="w-3.5 h-3.5 shrink-0" />,
  },
  {
    id: 'internal_bloc',
    label: '344/343 · Bloc Loc',
    activeClass: 'bg-amber-700 text-white',
    submitClass: 'bg-amber-700 hover:bg-amber-800',
    icon: <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />,
  },
  {
    id: 'supplier_return',
    label: '122 · Vendor Return',
    activeClass: 'bg-rose-700 text-white',
    submitClass: 'bg-rose-700 hover:bg-rose-800',
    icon: <Undo2 className="w-3.5 h-3.5 shrink-0" />,
  },
  {
    id: 'scrap',
    label: '551 · Scrap Write-Off',
    activeClass: 'bg-rose-800 text-white',
    submitClass: 'bg-rose-800 hover:bg-rose-900',
    icon: <Flame className="w-3.5 h-3.5 shrink-0" />,
  },
];

function createEmptyRow(materialId = ''): UnifiedRowDraft {
  return {
    rowId: `row-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    materialId,
    quantity: '',
    secondaryQty: '',
    unitPrice: '',
    batchOrLot: '',
    poId: '',
  };
}

function allowedLocationsForRoles(userRoles: Role[]): FactoryLocationCode[] {
  if (hasRole(userRoles, 'admin', 'quality', 'planning', 'viewer')) {
    return ['MPKS', 'MPKP', 'MPKW'];
  }
  const locs: FactoryLocationCode[] = [];
  if (hasRole(userRoles, 'store')) locs.push('MPKS');
  if (hasRole(userRoles, 'production')) locs.push('MPKP');
  if (hasRole(userRoles, 'warehouse')) locs.push('MPKW');
  return locs.length > 0 ? locs : ['MPKS', 'MPKP', 'MPKW'];
}

export const StoreMovementWorkflow: React.FC<StoreMovementWorkflowProps> = ({
  role,
  roles,
  canApproveQuality,
  materials,
  purchaseOrders,
  salesOrders = [],
  transactions,
  preselectedMaterialId,
  initialQualityLocation = 'MPKS',
  prefilledPo,
  onClearPrefills,
  mode,
  onModeChange,
  onSubmitInwardOutward,
  onSubmitQualityApproval,
  onSubmitFgMovement,
  onSubmitWarehouseMovement,
  onSubmitInternalMove,
  onSubmitSupplierReturn,
  onSubmitScrap,
}) => {
  const userRoles = useMemo(() => resolveRoles(role, roles), [role, roles]);
  const roleKey = userRoles.join(',');

  const allowedModes = useMemo(() => {
    const modeSet = new Set<StoreMovementMode>();
    userRoles.forEach((r) => {
      (ALLOWED_MODES_BY_ROLE[r] || []).forEach((m) => modeSet.add(m));
    });
    const ordered = MODE_CONFIG.map((c) => c.id).filter((id) => modeSet.has(id));
    return canApproveQuality ? ordered : ordered.filter((m) => m !== 'quality_approval');
  }, [userRoles, canApproveQuality]);

  const roleLocations = useMemo(() => allowedLocationsForRoles(userRoles), [userRoles]);
  const isProductionOnlyReturn =
    hasRole(userRoles, 'production') && !hasRole(userRoles, 'admin', 'store');
  const isWarehouseOnlyTransfer =
    hasRole(userRoles, 'warehouse') && !hasRole(userRoles, 'admin', 'production');

  // Sub-mode toggles
  const [qualityLocation, setQualityLocation] = useState<'MPKS' | 'MPKP'>(initialQualityLocation);
  const [outwardReverse, setOutwardReverse] = useState(() => isProductionOnlyReturn);
  const [fgAction, setFgAction] = useState<'131' | '311'>(() =>
    isWarehouseOnlyTransfer ? '311' : '131'
  );
  const [warehouseAction, setWarehouseAction] = useState<'601' | '651'>('601');
  const [warehouseDispatchSource, setWarehouseDispatchSource] = useState<
    'UNRESTRICTED' | 'RESERVE'
  >('UNRESTRICTED');
  const [blocLocation, setBlocLocation] = useState<FactoryLocationCode>(() => roleLocations[0]);
  const [blocReverse, setBlocReverse] = useState(false);
  const [blocFromReturn, setBlocFromReturn] = useState(false);
  const [scrapLocation, setScrapLocation] = useState<FactoryLocationCode>(() => roleLocations[0]);
  const [scrapSource, setScrapSource] = useState<'store' | 'bloc'>(() =>
    hasRole(userRoles, 'quality') && !hasRole(userRoles, 'admin', 'store', 'production', 'warehouse')
      ? 'bloc'
      : 'store'
  );

  // Unified 4 header fields — ALL text fields start EMPTY
  const [reference, setReference] = useState('');
  const [secondField, setSecondField] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [remarks, setRemarks] = useState('');

  // Unified multi-row table — starts with 1 empty row
  const [rows, setRows] = useState<UnifiedRowDraft[]>(() => [
    createEmptyRow(preselectedMaterialId || ''),
  ]);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const materialsById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const fgMaterials = useMemo(() => materials.filter((m) => isFinishedGood(m)), [materials]);
  const fgSalesPriceMap = useMemo(
    () => buildLatestFgSalesPriceMap(salesOrders),
    [salesOrders]
  );

  // Index all open/partial PO lines by materialId for 101 Inward sideline display
  const openPoMatchesByMaterialId = useMemo(() => {
    const map = new Map<string, OpenPoMatch[]>();
    purchaseOrders.forEach((po) => {
      if (po.status === 'RECEIVED' || po.approvalStatus === 'PENDING_ADMIN') return;
      po.items.forEach((item) => {
        const pendingQty = Math.max(0, Number((item.orderedQty - item.receivedQty).toFixed(2)));
        if (pendingQty <= 0) return;
        const list = map.get(item.materialId) || [];
        list.push({
          po,
          orderedQty: item.orderedQty,
          receivedQty: item.receivedQty,
          pendingQty,
          unitPrice: item.unitPrice,
          unit: item.unit,
        });
        map.set(item.materialId, list);
      });
    });
    // Sort FIFO by PO orderDate then PO number
    map.forEach((list) => {
      list.sort(
        (a, b) =>
          (a.po.orderDate || '').localeCompare(b.po.orderDate || '') ||
          a.po.poNumber.localeCompare(b.po.poNumber)
      );
    });
    return map;
  }, [purchaseOrders]);

  const resolveRowPoMatch = (row: UnifiedRowDraft): OpenPoMatch | null => {
    if (!row.materialId || row.poId === 'NONE') return null;
    const matches = openPoMatchesByMaterialId.get(row.materialId) || [];
    if (matches.length === 0) return null;
    if (row.poId) {
      return matches.find((m) => m.po.id === row.poId) || null;
    }
    const supplierNeedle = secondField.trim().toLowerCase();
    if (supplierNeedle) {
      const supplierMatch = matches.find(
        (m) => m.po.supplier.trim().toLowerCase() === supplierNeedle
      );
      if (supplierMatch) return supplierMatch;
    }
    return matches[0];
  };

  const hasWithoutPoInwardRow = useMemo(() => {
    if (mode !== 'inward') return false;
    return rows.some((r) => Boolean(r.materialId) && !resolveRowPoMatch(r));
  }, [mode, rows, openPoMatchesByMaterialId, secondField]);

  const existingTransactionRefs = useMemo(
    () => transactions.map((t) => t.reference),
    [transactions]
  );

  const autoSlipPrefix: CompactSlipPrefix | null =
    mode === 'quality_approval'
      ? 'QCS'
      : mode === 'fg_transfer' && fgAction === '311'
        ? 'TRF'
        : mode === 'scrap'
          ? 'SCP'
          : null;

  const nextAutoSlipNumber = useMemo(
    () => (autoSlipPrefix ? generateCompactSlipNumber(autoSlipPrefix, existingTransactionRefs) : ''),
    [autoSlipPrefix, existingTransactionRefs]
  );

  const qualityQueueStats = useMemo(() => {
    const mpksByUnit = new Map<string, number>();
    const mpkpByUnit = new Map<string, number>();
    let mpksSkuCount = 0;
    let mpksTotalQty = 0;
    let mpkpSkuCount = 0;
    let mpkpTotalQty = 0;

    materials.forEach((m) => {
      const rmQi = Number(m.qualityInspectionQty || 0);
      if (rmQi > 0) {
        mpksSkuCount += 1;
        mpksTotalQty = Number((mpksTotalQty + rmQi).toFixed(2));
        mpksByUnit.set(m.unit, Number(((mpksByUnit.get(m.unit) || 0) + rmQi).toFixed(2)));
      }
      const fgQi = isFinishedGood(m) ? Number(m.mpkpQualInsQty || 0) : 0;
      if (fgQi > 0) {
        mpkpSkuCount += 1;
        mpkpTotalQty = Number((mpkpTotalQty + fgQi).toFixed(2));
        mpkpByUnit.set(m.unit, Number(((mpkpByUnit.get(m.unit) || 0) + fgQi).toFixed(2)));
      }
    });

    const formatBreakdown = (unitMap: Map<string, number>) =>
      Array.from(unitMap.entries())
        .map(([unit, qty]) => `${formatNumber(qty)} ${unit}`)
        .join(' · ');

    return {
      mpks: {
        skuCount: mpksSkuCount,
        totalQty: mpksTotalQty,
        breakdown: formatBreakdown(mpksByUnit),
      },
      mpkp: {
        skuCount: mpkpSkuCount,
        totalQty: mpkpTotalQty,
        breakdown: formatBreakdown(mpkpByUnit),
      },
    };
  }, [materials]);

  const totalPendingQiCount = useMemo(
    () =>
      materials.filter((m) => (m.qualityInspectionQty || 0) > 0 || (m.mpkpQualInsQty || 0) > 0)
        .length,
    [materials]
  );

  useEffect(() => {
    setQualityLocation(initialQualityLocation);
  }, [initialQualityLocation]);

  useEffect(() => {
    if (!roleLocations.includes(blocLocation)) {
      setBlocLocation(roleLocations[0]);
      setBlocFromReturn(false);
    }
    if (!roleLocations.includes(scrapLocation)) {
      setScrapLocation(roleLocations[0]);
    }
  }, [roleLocations, blocLocation, scrapLocation]);

  useEffect(() => {
    if (allowedModes.length > 0 && !allowedModes.includes(mode)) {
      onModeChange(allowedModes[0]);
    }
  }, [allowedModes, mode, onModeChange]);

  useEffect(() => {
    if (isProductionOnlyReturn) setOutwardReverse(true);
    if (isWarehouseOnlyTransfer) setFgAction('311');
  }, [isProductionOnlyReturn, isWarehouseOnlyTransfer]);

  useEffect(() => {
    if (preselectedMaterialId && materials.some((m) => m.id === preselectedMaterialId)) {
      setRows([createEmptyRow(preselectedMaterialId)]);
    }
  }, [preselectedMaterialId, materials]);

  useEffect(() => {
    if (prefilledPo && mode === 'inward') {
      setError(null);
      setSuccessMsg(null);
      setReference(`GRN-${prefilledPo.poNumber}`);
      setSecondField(prefilledPo.supplier);
      setRemarks(prefilledPo.remarks || '');
      const pendingItems = prefilledPo.items.filter(
        (item) => Math.max(0, Number((item.orderedQty - item.receivedQty).toFixed(2))) > 0
      );
      const sourceItems = pendingItems.length > 0 ? pendingItems : prefilledPo.items;
      const poRows: UnifiedRowDraft[] = sourceItems.map((item, idx) => {
        const pendingQty = Math.max(0, Number((item.orderedQty - item.receivedQty).toFixed(2)));
        return {
          rowId: `po-row-${idx}-${Date.now().toString(36)}`,
          materialId: item.materialId,
          quantity: String(pendingQty > 0 ? pendingQty : item.orderedQty),
          secondaryQty: '',
          unitPrice: String(item.unitPrice),
          batchOrLot: '',
          poId: prefilledPo.id,
        };
      });
      setRows(poRows.length > 0 ? poRows : [createEmptyRow()]);
    }
  }, [prefilledPo, mode]);

  // Reset form cleanly when switching movement mode or action (auto-fill slip numbers for 321/350, 311, 551)
  useEffect(() => {
    setError(null);
    setSuccessMsg(null);
    if (mode === 'inward' && prefilledPo) return;
    setReference(autoSlipPrefix ? nextAutoSlipNumber : '');
    setSecondField('');
    setRemarks('');
    setOutwardReverse(isProductionOnlyReturn);
    setBlocReverse(false);
    setBlocFromReturn(false);
    setRows([createEmptyRow(preselectedMaterialId || '')]);
  }, [mode, fgAction, roleKey]);

  // If transactions update externally (e.g. posted via modal), advance auto slip if current one is now taken
  useEffect(() => {
    if (!autoSlipPrefix || !nextAutoSlipNumber) return;
    const trimmed = reference.trim().toUpperCase();
    const isAlreadyUsed =
      trimmed.length > 0 &&
      existingTransactionRefs.some((r) => (r || '').trim().toUpperCase() === trimmed);
    if (!trimmed || isAlreadyUsed) {
      setReference(nextAutoSlipNumber);
    }
  }, [autoSlipPrefix, nextAutoSlipNumber, existingTransactionRefs]);

  const visibleModes = MODE_CONFIG.filter((item) => allowedModes.includes(item.id)).map((item) => {
    if (isProductionOnlyReturn && item.id === 'outward') {
      return { ...item, label: '262 · Return (MPKP → MPKS)' };
    }
    if (isWarehouseOnlyTransfer && item.id === 'fg_transfer') {
      return { ...item, label: '311 · Receive FG (MPKW)' };
    }
    return item;
  });

  const activeConfig = visibleModes.find((c) => c.id === mode) || visibleModes[0];
  const isOutwardReturn = mode === 'outward' && outwardReverse;
  const isBlocRelease = mode === 'internal_bloc' && blocReverse;
  const effectiveBlocFromReturn = blocLocation === 'MPKW' && blocFromReturn;

  // Material pool filtered per mode
  const selectableMaterials = useMemo(() => {
    if (mode === 'quality_approval') {
      return qualityLocation === 'MPKP'
        ? materials.filter((m) => isFinishedGood(m) && (m.mpkpQualInsQty || 0) > 0)
        : materials.filter((m) => (m.qualityInspectionQty || 0) > 0);
    }
    if (mode === 'fg_transfer') return fgMaterials;
    if (mode === 'warehouse_ops') {
      return warehouseAction === '601' && warehouseDispatchSource === 'RESERVE'
        ? fgMaterials.filter((m) => (m.mpkwReserveQty || 0) > 0)
        : fgMaterials;
    }
    if (mode === 'supplier_return') return materials.filter((m) => (m.blocLocQty || 0) > 0);
    return materials;
  }, [mode, qualityLocation, warehouseAction, warehouseDispatchSource, materials, fgMaterials]);

  const getAvailableQty = (mat?: RawMaterial): number => {
    if (!mat) return 0;
    if (mode === 'inward') return getLocationQty(mat, 'MPKS', 'QUAL_INS');
    if (mode === 'quality_approval') {
      return getLocationQty(mat, qualityLocation, 'QUAL_INS');
    }
    if (mode === 'outward') {
      return isOutwardReturn
        ? getLocationQty(mat, 'MPKP', 'UNRESTRICTED')
        : getLocationQty(mat, 'MPKS', 'UNRESTRICTED');
    }
    if (mode === 'fg_transfer') {
      return fgAction === '131'
        ? getLocationQty(mat, 'MPKP', 'QUAL_INS')
        : getLocationQty(mat, 'MPKP', 'UNRESTRICTED');
    }
    if (mode === 'warehouse_ops') {
      if (warehouseAction === '601') {
        return warehouseDispatchSource === 'RESERVE'
          ? getLocationQty(mat, 'MPKW', 'RESERVE')
          : getLocationQty(mat, 'MPKW', 'UNRESTRICTED');
      }
      return getLocationQty(mat, 'MPKW', 'RETURN');
    }
    if (mode === 'internal_bloc') {
      if (effectiveBlocFromReturn) return getLocationQty(mat, 'MPKW', 'RETURN');
      return isBlocRelease
        ? getLocationQty(mat, blocLocation, 'BLOC_LOC')
        : getLocationQty(mat, blocLocation, 'UNRESTRICTED');
    }
    if (mode === 'supplier_return') return getLocationQty(mat, 'MPKS', 'BLOC_LOC');
    return getLocationQty(mat, scrapLocation, scrapSource === 'store' ? 'UNRESTRICTED' : 'BLOC_LOC');
  };

  // Header metadata field definitions (same 4-column structure across ALL 8 movements)
  const headerMeta = (() => {
    switch (mode) {
      case 'inward':
        return {
          title: '101 · Inward Receipt → MPKS / QUAL INS',
          refLabel: 'Challan / Invoice No.',
          refPlaceholder: 'Type challan or invoice #',
          secondLabel: 'Supplier Name',
          secondPlaceholder: 'Type supplier name...',
          secondSuggestions: APPROVED_SUPPLIERS,
          secondRequired: true,
          submitLabel: 'Post 101 Inward',
        };
      case 'quality_approval':
        return {
          title: `321 / 350 · Quality Gate (${qualityLocation} / QUAL INS)`,
          refLabel: 'QC Inspection Slip No.',
          refPlaceholder: 'Type QC slip #',
          secondLabel: 'Inspector / Lab Ref (Optional)',
          secondPlaceholder: 'Type lab or test ref...',
          secondSuggestions: ['IQL Raw Material Lab', 'FQC Hydrostatic Test Bay', 'BIS IS:2347 Audit'],
          secondRequired: false,
          submitLabel: `Post QC Decision (${qualityLocation})`,
        };
      case 'outward':
        return {
          title: isOutwardReturn
            ? '262 · Production Return (MPKP → MPKS)'
            : '261 · Production Issue (MPKS → MPKP)',
          refLabel: 'Work Order / Batch ID',
          refPlaceholder: 'Type WO or batch #',
          secondLabel: 'Production Line',
          secondPlaceholder: 'Type production line...',
          secondSuggestions: PRODUCTION_LINES,
          secondRequired: false,
          submitLabel: isOutwardReturn ? 'Post 262 Return' : 'Post 261 Issue',
        };
      case 'fg_transfer':
        return {
          title:
            fgAction === '131'
              ? '131 · FG Receipt → MPKP / QUAL INS'
              : '311 · FG Transfer (MPKP → MPKW)',
          refLabel: fgAction === '131' ? 'Production Order / WO #' : 'Transfer Slip No.',
          refPlaceholder: fgAction === '131' ? 'Type PRD or WO #' : 'Type transfer slip #',
          secondLabel: 'Production Line (Optional)',
          secondPlaceholder: 'Type production line...',
          secondSuggestions: PRODUCTION_LINES,
          secondRequired: false,
          submitLabel: fgAction === '131' ? 'Post 131 FG Receipt' : 'Post 311 FG Transfer',
        };
      case 'warehouse_ops':
        return {
          title:
            warehouseAction === '601'
              ? warehouseDispatchSource === 'RESERVE'
                ? '601 · Reserved Customer Dispatch (MPKW / RESERVE → Customer)'
                : '601 · Customer Dispatch (MPKW / UNRESTRICTED → Customer)'
              : '651 · Customer Return (Customer → MPKW / RETURN)',
          refLabel: warehouseAction === '601' ? 'Invoice / Dispatch Challan #' : 'Return Note / RMA #',
          refPlaceholder: warehouseAction === '601' ? 'Type invoice or challan #' : 'Type RMA or CRN #',
          secondLabel: 'Customer Name',
          secondPlaceholder: 'Type customer name...',
          secondSuggestions: APPROVED_CUSTOMERS,
          secondRequired: true,
          submitLabel: warehouseAction === '601' ? 'Post 601 Dispatch' : 'Post 651 Return',
        };
      case 'internal_bloc':
        return {
          title: isBlocRelease
            ? `343 · Release → ${blocLocation} / UNRESTRICTED`
            : `344 · Hold → ${blocLocation} / BLOC LOC`,
          refLabel: 'Reference Slip No.',
          refPlaceholder: 'Type hold or release slip #',
          secondLabel: isBlocRelease ? 'Release Reason' : 'Hold Category',
          secondPlaceholder: isBlocRelease ? 'Type release reason...' : 'Type hold category...',
          secondSuggestions: isBlocRelease ? RELEASE_CATEGORIES : HOLD_CATEGORIES,
          secondRequired: true,
          submitLabel: isBlocRelease ? `Post 343 Release (${blocLocation})` : `Post 344 Hold (${blocLocation})`,
        };
      case 'supplier_return':
        return {
          title: '122 · Vendor Return (MPKS / BLOC LOC → Vendor)',
          refLabel: 'Debit Note / Return Challan #',
          refPlaceholder: 'Type debit note #',
          secondLabel: 'Supplier Name',
          secondPlaceholder: 'Type supplier name...',
          secondSuggestions: APPROVED_SUPPLIERS,
          secondRequired: true,
          submitLabel: 'Post 122 Vendor Return',
        };
      default:
        return {
          title: `551 · Scrap Write-Off (${scrapLocation} / ${scrapSource === 'store' ? 'UNRESTRICTED' : 'BLOC LOC'})`,
          refLabel: 'Scrap Disposal Slip #',
          refPlaceholder: 'Type scrap slip #',
          secondLabel: 'Cost Center',
          secondPlaceholder: 'Type cost center...',
          secondSuggestions: SCRAP_COST_CENTERS,
          secondRequired: true,
          submitLabel: `Post 551 Scrap (${scrapLocation})`,
        };
    }
  })();

  const activeSubmitClass =
    (mode === 'outward' && isOutwardReturn) || (mode === 'internal_bloc' && isBlocRelease)
      ? 'bg-teal-700 hover:bg-teal-800'
      : mode === 'warehouse_ops' && warehouseAction === '651'
        ? 'bg-orange-700 hover:bg-orange-800'
        : activeConfig?.submitClass || 'bg-slate-900 hover:bg-slate-800';

  const handleAddRow = () => {
    setRows((prev) => [...prev, createEmptyRow()]);
    setError(null);
  };

  const handleRemoveRow = (rowId: string) => {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.rowId !== rowId)));
    setError(null);
  };

  const handleUpdateRow = (rowId: string, patch: Partial<UnifiedRowDraft>) => {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
    setError(null);
  };

  const handleClearForm = () => {
    setReference(autoSlipPrefix ? nextAutoSlipNumber : '');
    setSecondField('');
    setRemarks('');
    setRows([createEmptyRow()]);
    setError(null);
    setSuccessMsg(null);
    if (onClearPrefills) onClearPrefills();
  };

  const totals = useMemo(() => {
    let validLines = 0;
    let totalValue = 0;
    rows.forEach((r) => {
      const mat = materialsById.get(r.materialId);
      if (!mat) return;
      const q = Number(r.quantity || 0);
      const q2 = Number(r.secondaryQty || 0);
      const effectiveQty = mode === 'quality_approval' ? q + q2 : q;
      if (effectiveQty > 0) {
        validLines += 1;
        const price =
          mode === 'inward'
            ? Number(r.unitPrice || mat.unitPrice || 0)
            : resolveMaterialUnitPrice(mat, fgSalesPriceMap);
        if (!Number.isNaN(price) && price >= 0) {
          totalValue += effectiveQty * price;
        }
      }
    });
    return { validLines, totalValue };
  }, [rows, materialsById, mode, fgSalesPriceMap]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!reference.trim()) {
      setError(`${headerMeta.refLabel} is required.`);
      return;
    }
    if (headerMeta.secondRequired && !secondField.trim()) {
      setError(`${headerMeta.secondLabel} is required.`);
      return;
    }

    // Batch 101 / 261 / 262
    if (mode === 'inward' || mode === 'outward') {
      const payloadItems: InwardOutwardLineInput[] = [];
      let anyWithoutPo = false;

      for (let i = 0; i < rows.length; i += 1) {
        const r = rows[i];
        const mat = materialsById.get(r.materialId);
        if (!mat) {
          setError(`Row ${i + 1}: Select a material.`);
          return;
        }
        const q = Number(r.quantity);
        if (!Number.isFinite(q) || q <= 0) {
          setError(`Row ${i + 1} (${mat.sku}): Enter a valid quantity.`);
          return;
        }
        if (mode === 'inward') {
          const poMatch = resolveRowPoMatch(r);
          if (!poMatch) anyWithoutPo = true;

          const price =
            r.unitPrice.trim() === ''
              ? (poMatch?.unitPrice ?? mat.unitPrice)
              : Number(r.unitPrice);
          if (!Number.isFinite(price) || price < 0) {
            setError(`Row ${i + 1} (${mat.sku}): Enter a valid invoice price.`);
            return;
          }
          const rej = r.secondaryQty.trim() === '' ? 0 : Number(r.secondaryQty);
          if (!Number.isFinite(rej) || rej < 0) {
            setError(`Row ${i + 1} (${mat.sku}): Invalid Bloc Loc quantity.`);
            return;
          }
          payloadItems.push({
            materialId: mat.id,
            quantity: q,
            rejectedQty: rej,
            invoiceUnitPrice: Number(price.toFixed(2)),
            batchOrLot: r.batchOrLot.trim(),
            poId: poMatch?.po.id,
            poNumber: poMatch?.po.poNumber,
            poUnitPrice: poMatch?.unitPrice,
          });
        } else {
          payloadItems.push({ materialId: mat.id, quantity: q });
        }
      }

      if (mode === 'inward' && anyWithoutPo && !remarks.trim()) {
        setError('Remarks are mandatory when inwarding material without a Purchase Order.');
        return;
      }

      const res = onSubmitInwardOutward({
        type: mode === 'inward' ? 'INWARD' : 'OUTWARD',
        reverse: isOutwardReturn,
        reference: reference.trim(),
        counterparty:
          mode === 'inward'
            ? secondField.trim()
            : secondField.trim() ||
              (isOutwardReturn ? 'MPKP → MPKS Return' : 'MPKS → MPKP Issue'),
        date,
        remarks: remarks.trim(),
        items: payloadItems,
      });

      if (!res.ok) {
        setError(res.error || 'Unable to post movement.');
        return;
      }

      setSuccessMsg(`Posted ${payloadItems.length} item(s) under ${reference.trim()}.`);
      setReference('');
      setSecondField('');
      setRemarks('');
      setRows([createEmptyRow()]);
      return;
    }

    // For all other modes, validate all rows first (prevent duplicate materialId in same batch)
    const seenMatIds = new Set<string>();
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const mat = materialsById.get(r.materialId);
      if (!mat) {
        setError(`Row ${i + 1}: Select a material.`);
        return;
      }
      if (seenMatIds.has(mat.id)) {
        setError(`Row ${i + 1} (${mat.sku}): Combine duplicate SKU into one row.`);
        return;
      }
      seenMatIds.add(mat.id);

      const avail = getAvailableQty(mat);
      if (mode === 'quality_approval') {
        const app = r.quantity.trim() === '' ? 0 : Number(r.quantity);
        const rej = r.secondaryQty.trim() === '' ? 0 : Number(r.secondaryQty);
        if (!Number.isFinite(app) || app < 0 || !Number.isFinite(rej) || rej < 0) {
          setError(`Row ${i + 1} (${mat.sku}): Enter valid Approve / Reject quantities.`);
          return;
        }
        if (app + rej <= 0) {
          setError(`Row ${i + 1} (${mat.sku}): Enter Approved or Rejected quantity.`);
          return;
        }
        if (app + rej > avail) {
          setError(`Row ${i + 1} (${mat.sku}): Exceeds pending QI (${formatNumber(avail)} ${mat.unit}).`);
          return;
        }
      } else {
        const q = Number(r.quantity);
        if (!Number.isFinite(q) || q <= 0) {
          setError(`Row ${i + 1} (${mat.sku}): Enter a valid quantity.`);
          return;
        }
        if (
          (mode === 'fg_transfer' && fgAction === '311' && q > avail) ||
          (mode === 'warehouse_ops' && warehouseAction === '601' && q > avail) ||
          (mode === 'internal_bloc' && q > avail) ||
          (mode === 'supplier_return' && q > avail) ||
          (mode === 'scrap' && q > avail)
        ) {
          setError(`Row ${i + 1} (${mat.sku}): Exceeds available balance (${formatNumber(avail)} ${mat.unit}).`);
          return;
        }
      }
    }

    // Execute row postings
    let postedCount = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const mat = materialsById.get(r.materialId)!;
      let res: { ok: boolean; error?: string } = { ok: false, error: 'Unsupported mode.' };

      if (mode === 'quality_approval') {
        const app = r.quantity.trim() === '' ? 0 : Number(r.quantity);
        const rej = r.secondaryQty.trim() === '' ? 0 : Number(r.secondaryQty);
        res = onSubmitQualityApproval({
          materialId: mat.id,
          location: qualityLocation,
          approvedQty: app,
          rejectedQty: rej,
          reference: reference.trim(),
          date,
          remarks: [secondField.trim(), remarks.trim()].filter(Boolean).join(' · ') || 'QC cleared',
        });
      } else if (mode === 'fg_transfer') {
        res = onSubmitFgMovement({
          action: fgAction,
          materialId: mat.id,
          quantity: Number(r.quantity),
          reference: reference.trim(),
          batchOrLot: r.batchOrLot.trim() || (fgAction === '131' ? 'FG-LINE' : 'FG-TRF'),
          date,
          remarks: [secondField.trim(), remarks.trim()].filter(Boolean).join(' · ') || 'FG movement',
        });
      } else if (mode === 'warehouse_ops') {
        res = onSubmitWarehouseMovement({
          action: warehouseAction,
          source: warehouseAction === '601' ? warehouseDispatchSource : undefined,
          materialId: mat.id,
          quantity: Number(r.quantity),
          customer: secondField.trim(),
          reference: reference.trim(),
          batchOrLot: r.batchOrLot.trim() || (warehouseAction === '601' ? 'DISPATCH' : 'RETURN'),
          date,
          remarks: remarks.trim() || (warehouseAction === '601' ? 'Customer dispatch' : 'Customer return'),
        });
      } else if (mode === 'internal_bloc') {
        res = onSubmitInternalMove({
          materialId: mat.id,
          location: blocLocation,
          quantity: Number(r.quantity),
          reference: reference.trim(),
          holdCategory: secondField.trim(),
          date,
          remarks: remarks.trim() || secondField.trim(),
          direction: isBlocRelease ? 'to_store' : 'to_bloc',
          fromReturn: effectiveBlocFromReturn,
        });
      } else if (mode === 'supplier_return') {
        res = onSubmitSupplierReturn({
          materialId: mat.id,
          quantity: Number(r.quantity),
          supplier: secondField.trim(),
          reference: reference.trim(),
          batchOrLot: r.batchOrLot.trim() || 'VENDOR-RET',
          date,
          remarks: remarks.trim() || 'Rejected material return to supplier',
        });
      } else if (mode === 'scrap') {
        res = onSubmitScrap({
          materialId: mat.id,
          location: scrapLocation,
          quantity: Number(r.quantity),
          source: scrapSource,
          reference: reference.trim(),
          costCenter: secondField.trim(),
          date,
          remarks: remarks.trim() || `Scrap write-off (${secondField.trim()})`,
        });
      }

      if (!res.ok) {
        setError(`Row ${i + 1} (${mat.sku}): ${res.error || 'Failed to post.'}`);
        return;
      }
      postedCount += 1;
    }

    const postedRef = reference.trim();
    setSuccessMsg(`Posted ${postedCount} item(s) under ${postedRef}.`);
    setReference(
      autoSlipPrefix
        ? generateCompactSlipNumber(autoSlipPrefix, [...existingTransactionRefs, postedRef])
        : ''
    );
    setSecondField('');
    setRemarks('');
    setRows([createEmptyRow()]);
  };

  if (allowedModes.length === 0 || !activeConfig) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-6 max-w-xl flex items-center gap-3">
        <Lock className="w-4 h-4 text-slate-500 shrink-0" />
        <div className="text-xs text-slate-700">
          Physical ERP movements are restricted for your access (
          {userRoles.map((r) => r.toUpperCase()).join(' + ')}).
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* Compact Movement Mode Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-2 flex flex-wrap items-center gap-1.5 shadow-2xs">
        {visibleModes.map((item) => {
          const isActive = item.id === mode;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onModeChange(item.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                isActive
                  ? item.activeClass
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.id === 'quality_approval' && totalPendingQiCount > 0 && (
                <span
                  className={`font-mono text-[11px] font-semibold tabular-nums ${
                    isActive ? 'text-teal-100' : 'text-amber-700'
                  }`}
                >
                  ({totalPendingQiCount})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Unified Movement Form Card (Same Clean Layout Across ALL Movements) */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl overflow-visible shadow-2xs"
      >
        {/* Compact Title + Inline Sub-Mode Toggles */}
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm font-display font-semibold text-slate-900 truncate">
              {headerMeta.title}
            </h2>
            {prefilledPo && mode === 'inward' && (
              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                PO: {prefilledPo.poNumber}
                {onClearPrefills && (
                  <button
                    type="button"
                    onClick={handleClearForm}
                    className="text-emerald-700 hover:text-emerald-900"
                    aria-label="Clear PO"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            )}
          </div>

          {/* Inline Compact Mode Toggles */}
          <div className="flex flex-wrap items-center gap-2">
            {mode === 'quality_approval' && (
              <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs">
                {(['MPKS', 'MPKP'] as const).map((loc) => {
                  const locStats = loc === 'MPKS' ? qualityQueueStats.mpks : qualityQueueStats.mpkp;
                  const isActive = qualityLocation === loc;
                  return (
                    <button
                      key={loc}
                      type="button"
                      onClick={() => {
                        setQualityLocation(loc);
                        setRows([createEmptyRow()]);
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 font-medium whitespace-nowrap ${
                        isActive
                          ? 'bg-teal-700 text-white'
                          : 'bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span>{loc === 'MPKS' ? 'MPKS (RM)' : 'MPKP (FG Only)'}</span>
                      <span
                        className={`px-1.5 py-0.2 rounded font-mono text-[10px] font-semibold tabular-nums ${
                          isActive
                            ? 'bg-teal-800/80 text-teal-50'
                            : locStats.totalQty > 0
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {formatNumber(locStats.totalQty)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {mode === 'outward' && !isProductionOnlyReturn && (
              <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setOutwardReverse(false)}
                  className={`px-2.5 py-1 font-medium whitespace-nowrap ${
                    !outwardReverse ? 'bg-red-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  261 · MPKS → MPKP
                </button>
                <button
                  type="button"
                  onClick={() => setOutwardReverse(true)}
                  className={`px-2.5 py-1 font-medium whitespace-nowrap ${
                    outwardReverse ? 'bg-teal-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  262 · MPKP → MPKS
                </button>
              </div>
            )}

            {mode === 'fg_transfer' && !isWarehouseOnlyTransfer && (
              <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setFgAction('131')}
                  className={`px-2.5 py-1 font-medium whitespace-nowrap ${
                    fgAction === '131' ? 'bg-indigo-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  131 · FG → MPKP QI
                </button>
                <button
                  type="button"
                  onClick={() => setFgAction('311')}
                  className={`px-2.5 py-1 font-medium whitespace-nowrap ${
                    fgAction === '311' ? 'bg-indigo-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  311 · MPKP → MPKW
                </button>
              </div>
            )}

            {mode === 'warehouse_ops' && (
              <>
                <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => setWarehouseAction('601')}
                    className={`px-2.5 py-1 font-medium whitespace-nowrap ${
                      warehouseAction === '601'
                        ? 'bg-emerald-800 text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    601 · Dispatch
                  </button>
                  <button
                    type="button"
                    onClick={() => setWarehouseAction('651')}
                    className={`px-2.5 py-1 font-medium whitespace-nowrap ${
                      warehouseAction === '651'
                        ? 'bg-orange-700 text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    651 · Customer Return
                  </button>
                </div>
                {warehouseAction === '601' && (
                  <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setWarehouseDispatchSource('UNRESTRICTED');
                        setRows([createEmptyRow()]);
                      }}
                      className={`px-2.5 py-1 font-medium whitespace-nowrap ${
                        warehouseDispatchSource === 'UNRESTRICTED'
                          ? 'bg-slate-900 text-white'
                          : 'bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      From Unrestricted
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setWarehouseDispatchSource('RESERVE');
                        setRows([createEmptyRow()]);
                      }}
                      className={`px-2.5 py-1 font-medium whitespace-nowrap ${
                        warehouseDispatchSource === 'RESERVE'
                          ? 'bg-indigo-700 text-white'
                          : 'bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      From Reserve Area
                    </button>
                  </div>
                )}
              </>
            )}

            {mode === 'internal_bloc' && (
              <>
                {roleLocations.length > 1 && (
                  <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs">
                    {roleLocations.map((loc) => (
                      <button
                        key={loc}
                        type="button"
                        onClick={() => {
                          setBlocLocation(loc);
                          if (loc !== 'MPKW') setBlocFromReturn(false);
                        }}
                        className={`px-2 py-1 font-mono font-medium whitespace-nowrap ${
                          blocLocation === loc
                            ? 'bg-slate-900 text-white'
                            : 'bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {loc}
                      </button>
                    ))}
                  </div>
                )}
                <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => setBlocReverse(false)}
                    className={`px-2.5 py-1 font-medium whitespace-nowrap ${
                      !blocReverse ? 'bg-amber-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    344 · Hold
                  </button>
                  <button
                    type="button"
                    onClick={() => setBlocReverse(true)}
                    className={`px-2.5 py-1 font-medium whitespace-nowrap ${
                      blocReverse ? 'bg-teal-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    343 · Release
                  </button>
                </div>
                {blocLocation === 'MPKW' && (
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={blocFromReturn}
                      onChange={(e) => setBlocFromReturn(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>From RETURN</span>
                  </label>
                )}
              </>
            )}

            {mode === 'scrap' && (
              <>
                {roleLocations.length > 1 && (
                  <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs">
                    {roleLocations.map((loc) => (
                      <button
                        key={loc}
                        type="button"
                        onClick={() => setScrapLocation(loc)}
                        className={`px-2 py-1 font-mono font-medium whitespace-nowrap ${
                          scrapLocation === loc
                            ? 'bg-slate-900 text-white'
                            : 'bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {loc}
                      </button>
                    ))}
                  </div>
                )}
                <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => setScrapSource('bloc')}
                    className={`px-2.5 py-1 font-medium whitespace-nowrap ${
                      scrapSource === 'bloc'
                        ? 'bg-rose-800 text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    BLOC LOC
                  </button>
                  <button
                    type="button"
                    onClick={() => setScrapSource('store')}
                    className={`px-2.5 py-1 font-medium whitespace-nowrap ${
                      scrapSource === 'store'
                        ? 'bg-rose-800 text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    UNRESTRICTED
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Quality Gate Waiting Queue Summary: RM Area (MPKS) & FG Area (MPKP) */}
        {mode === 'quality_approval' && (
          <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setQualityLocation('MPKS');
                setRows([createEmptyRow()]);
              }}
              className={`text-left px-3 py-2 rounded-lg border transition-colors flex items-center justify-between gap-3 ${
                qualityLocation === 'MPKS'
                  ? 'bg-teal-50/70 border-teal-400 ring-1 ring-teal-200'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  RM Area · MPKS / QUAL INS
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                  {qualityQueueStats.mpks.skuCount > 0
                    ? `${qualityQueueStats.mpks.skuCount} RM SKU${
                        qualityQueueStats.mpks.skuCount > 1 ? 's' : ''
                      } waiting · ${qualityQueueStats.mpks.breakdown}`
                    : 'No RM quantities waiting for IQL'}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div
                  className={`text-base font-mono font-bold tabular-nums ${
                    qualityQueueStats.mpks.totalQty > 0 ? 'text-amber-700' : 'text-slate-400'
                  }`}
                >
                  {formatNumber(qualityQueueStats.mpks.totalQty)}
                </div>
                <div className="text-[10px] font-medium text-slate-500">Waiting Qty</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setQualityLocation('MPKP');
                setRows([createEmptyRow()]);
              }}
              className={`text-left px-3 py-2 rounded-lg border transition-colors flex items-center justify-between gap-3 ${
                qualityLocation === 'MPKP'
                  ? 'bg-teal-50/70 border-teal-400 ring-1 ring-teal-200'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  FG Area · MPKP / QUAL INS
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                  {qualityQueueStats.mpkp.skuCount > 0
                    ? `${qualityQueueStats.mpkp.skuCount} FG SKU${
                        qualityQueueStats.mpkp.skuCount > 1 ? 's' : ''
                      } waiting · ${qualityQueueStats.mpkp.breakdown}`
                    : 'No FG quantities waiting for FQC'}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div
                  className={`text-base font-mono font-bold tabular-nums ${
                    qualityQueueStats.mpkp.totalQty > 0 ? 'text-amber-700' : 'text-slate-400'
                  }`}
                >
                  {formatNumber(qualityQueueStats.mpkp.totalQty)}
                </div>
                <div className="text-[10px] font-medium text-slate-500">Waiting Qty</div>
              </div>
            </button>
          </div>
        )}

        {/* Unified 4-Column Header Metadata Grid (Empty by Default, Suggestions on Typing) */}
        <div className="px-4 py-3 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="block text-[11px] font-medium text-slate-600">
                {headerMeta.refLabel} <span className="text-red-600">*</span>
              </label>
              {autoSlipPrefix && (
                <button
                  type="button"
                  onClick={() => setReference(nextAutoSlipNumber)}
                  className="text-[10px] font-mono font-semibold text-red-700 hover:underline whitespace-nowrap"
                  title={`Auto-generated sequential slip (${nextAutoSlipNumber})`}
                >
                  Auto ({nextAutoSlipNumber})
                </button>
              )}
            </div>
            <input
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder={autoSlipPrefix ? nextAutoSlipNumber : headerMeta.refPlaceholder}
              autoComplete="off"
              className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {headerMeta.secondLabel}
            </label>
            <SuggestionInput
              value={secondField}
              onChange={setSecondField}
              suggestions={headerMeta.secondSuggestions}
              placeholder={headerMeta.secondPlaceholder}
              ariaLabel={headerMeta.secondLabel}
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Transaction Date
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
            />
          </div>

          <div>
            <label
              className={`block text-[11px] font-medium mb-1 ${
                hasWithoutPoInwardRow ? 'text-amber-700 font-semibold' : 'text-slate-600'
              }`}
            >
              {hasWithoutPoInwardRow ? (
                <>
                  Remarks <span className="text-red-600">*</span> (Required — Without PO)
                </>
              ) : (
                'Remarks (Optional)'
              )}
            </label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder={
                hasWithoutPoInwardRow
                  ? 'Reason for inwarding without PO...'
                  : 'Optional note...'
              }
              autoComplete="off"
              className={`w-full px-2.5 py-1.5 text-xs border rounded-md focus:outline-none ${
                hasWithoutPoInwardRow && !remarks.trim()
                  ? 'bg-amber-50/40 border-amber-400 focus:border-amber-600'
                  : 'bg-white border-slate-300 focus:border-red-600'
              }`}
            />
          </div>
        </div>

        {/* Unified Compact Material Line Table */}
        <div className="px-4 py-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              MATERIAL LIST ({rows.length})
            </span>
            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Material</span>
            </button>
          </div>

          <div className="border border-slate-200 rounded-md overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="py-2 px-2.5 w-9 text-center">#</th>
                  <th className="py-2 px-2.5 min-w-[145px] whitespace-nowrap">Item Code</th>
                  <th className="py-2 px-2.5 min-w-[215px] whitespace-nowrap">Item Description</th>

                  {mode === 'inward' && (
                    <>
                      <th className="py-2 px-2.5 min-w-[210px] whitespace-nowrap">
                        PO Sideline (PO Qty · Price)
                      </th>
                      <th className="py-2 px-2.5 w-24 text-right whitespace-nowrap">Qty → QI</th>
                      <th className="py-2 px-2.5 w-28 text-right whitespace-nowrap">Inv. Price (₹)</th>
                      <th className="py-2 px-2.5 w-28 whitespace-nowrap">
                        Batch / Lot No. <span className="font-normal text-slate-400">(Opt.)</span>
                      </th>
                      <th className="py-2 px-2.5 w-20 text-right whitespace-nowrap">Bloc Loc</th>
                      <th className="py-2 px-2.5 w-24 text-right whitespace-nowrap">Value</th>
                    </>
                  )}

                  {mode === 'quality_approval' && (
                    <>
                      <th className="py-2 px-2.5 w-24 text-right whitespace-nowrap">Pending QI</th>
                      <th className="py-2 px-2.5 w-28 text-right whitespace-nowrap">Approve (321)</th>
                      <th className="py-2 px-2.5 w-28 text-right whitespace-nowrap">Reject (350)</th>
                      <th className="py-2 px-2.5 w-24 text-right whitespace-nowrap">Bal. QI</th>
                    </>
                  )}

                  {(mode === 'outward' || mode === 'internal_bloc') && (
                    <>
                      <th className="py-2 px-2.5 w-28 text-right whitespace-nowrap">Available</th>
                      <th className="py-2 px-2.5 w-28 text-right whitespace-nowrap">Qty</th>
                      <th className="py-2 px-2.5 w-28 text-right whitespace-nowrap">Resulting</th>
                    </>
                  )}

                  {(mode === 'fg_transfer' || mode === 'warehouse_ops' || mode === 'supplier_return') && (
                    <>
                      <th className="py-2 px-2.5 w-28 text-right whitespace-nowrap">
                        {mode === 'fg_transfer' && fgAction === '131'
                          ? 'In MPKP QI'
                          : mode === 'warehouse_ops' && warehouseAction === '651'
                            ? 'In Return'
                            : 'Available'}
                      </th>
                      <th className="py-2 px-2.5 w-28 text-right whitespace-nowrap">Qty</th>
                      <th className="py-2 px-2.5 w-36 whitespace-nowrap">Batch / Lot No.</th>
                    </>
                  )}

                  {mode === 'scrap' && (
                    <>
                      <th className="py-2 px-2.5 w-28 text-right whitespace-nowrap">Available</th>
                      <th className="py-2 px-2.5 w-28 text-right whitespace-nowrap">Scrap Qty</th>
                      <th className="py-2 px-2.5 w-28 text-right whitespace-nowrap">Est. Value</th>
                    </>
                  )}

                  <th className="py-2 px-2 w-9"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {rows.map((row, idx) => {
                  const mat = materialsById.get(row.materialId);
                  const avail = getAvailableQty(mat);
                  const qNum = Number(row.quantity || 0);
                  const q2Num = Number(row.secondaryQty || 0);
                  const priceNum =
                    row.unitPrice.trim() !== ''
                      ? Number(row.unitPrice)
                      : mat
                        ? resolveMaterialUnitPrice(mat, fgSalesPriceMap)
                        : 0;
                  const lineVal = qNum > 0 && priceNum >= 0 ? qNum * priceNum : 0;

                  const balQi = Math.max(0, Number((avail - qNum - q2Num).toFixed(2)));
                  const resultingStock =
                    mode === 'outward' && isOutwardReturn
                      ? Number((avail - qNum).toFixed(2))
                      : Number((avail - qNum).toFixed(2));
                  const exceedsAvail =
                    Boolean(mat) &&
                    qNum > 0 &&
                    ((mode === 'outward' && !isOutwardReturn && qNum > avail) ||
                      (mode === 'fg_transfer' && fgAction === '311' && qNum > avail) ||
                      (mode === 'warehouse_ops' && warehouseAction === '601' && qNum > avail) ||
                      (mode === 'internal_bloc' && qNum > avail) ||
                      (mode === 'supplier_return' && qNum > avail) ||
                      (mode === 'scrap' && qNum > avail));

                  return (
                    <tr key={row.rowId} className="bg-white">
                      <td className="py-1.5 px-2.5 text-center font-mono text-slate-500 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-1.5 px-2.5">
                        <MaterialSearchSelect
                          materials={selectableMaterials}
                          value={row.materialId}
                          onChange={(matId) =>
                            handleUpdateRow(row.rowId, { materialId: matId, poId: '' })
                          }
                          field="sku"
                          compact
                          showQualityInspection={mode === 'quality_approval'}
                          prioritizeQualityInspection={mode === 'quality_approval'}
                          showBlocLoc={mode === 'internal_bloc' || mode === 'supplier_return' || mode === 'scrap'}
                          prioritizeBlocLoc={mode === 'supplier_return'}
                          label={`Row ${idx + 1} Item Code`}
                          placeholder="Enter item code"
                        />
                      </td>
                      <td className="py-1.5 px-2.5">
                        <MaterialSearchSelect
                          materials={selectableMaterials}
                          value={row.materialId}
                          onChange={(matId) =>
                            handleUpdateRow(row.rowId, { materialId: matId, poId: '' })
                          }
                          field="name"
                          compact
                          showQualityInspection={mode === 'quality_approval'}
                          prioritizeQualityInspection={mode === 'quality_approval'}
                          showBlocLoc={mode === 'internal_bloc' || mode === 'supplier_return' || mode === 'scrap'}
                          prioritizeBlocLoc={mode === 'supplier_return'}
                          label={`Row ${idx + 1} Item Description`}
                          placeholder="Enter item description"
                        />
                      </td>

                      {mode === 'inward' &&
                        (() => {
                          const openMatches = row.materialId
                            ? openPoMatchesByMaterialId.get(row.materialId) || []
                            : [];
                          const activePo = resolveRowPoMatch(row);
                          const selectVal =
                            row.poId === 'NONE'
                              ? 'NONE'
                              : activePo
                                ? activePo.po.id
                                : 'NONE';
                          const priceDiff =
                            activePo && row.unitPrice.trim() !== ''
                              ? Number((Number(row.unitPrice) - activePo.unitPrice).toFixed(2))
                              : 0;
                          const overPoQty =
                            activePo && qNum > activePo.pendingQty
                              ? Number((qNum - activePo.pendingQty).toFixed(2))
                              : 0;

                          return (
                            <>
                              <td className="py-1.5 px-2.5 align-top">
                                {!mat ? (
                                  <span className="text-[11px] text-slate-400">—</span>
                                ) : openMatches.length > 0 ? (
                                  <div className="space-y-1">
                                    <select
                                      value={selectVal}
                                      onChange={(e) => {
                                        const nextVal = e.target.value;
                                        handleUpdateRow(row.rowId, { poId: nextVal });
                                        if (nextVal !== 'NONE' && !secondField.trim()) {
                                          const picked = openMatches.find(
                                            (m) => m.po.id === nextVal
                                          );
                                          if (picked) setSecondField(picked.po.supplier);
                                        }
                                      }}
                                      aria-label={`Row ${idx + 1} Linked Purchase Order`}
                                      className={`w-full px-1.5 py-1 text-[11px] font-mono border rounded focus:outline-none ${
                                        activePo
                                          ? 'bg-red-50/70 border-red-200 text-red-900 focus:border-red-500'
                                          : 'bg-amber-50/70 border-amber-300 text-amber-900 focus:border-amber-500'
                                      }`}
                                    >
                                      {openMatches.map((m) => (
                                        <option key={m.po.id} value={m.po.id}>
                                          {m.po.poNumber} · Pend {formatNumber(m.pendingQty)}{' '}
                                          {m.unit}
                                        </option>
                                      ))}
                                      <option value="NONE">Without PO (Remarks req.)</option>
                                    </select>

                                    {activePo ? (
                                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-mono tabular-nums text-slate-700 leading-tight">
                                        <span>
                                          PO Qty:{' '}
                                          <strong className="text-slate-900">
                                            {formatNumber(activePo.orderedQty)}
                                          </strong>
                                        </span>
                                        <span className="text-red-700">
                                          Pend: <strong>{formatNumber(activePo.pendingQty)}</strong>
                                        </span>
                                        <span>
                                          PO Price:{' '}
                                          <strong className="text-emerald-700">
                                            {formatCurrencyINR(activePo.unitPrice)}
                                          </strong>
                                        </span>
                                      </div>
                                    ) : (
                                      <div className="text-[10px] font-medium text-amber-700">
                                        Direct inward · Remarks required
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <div className="px-2 py-1 rounded bg-amber-50/70 border border-amber-200 text-[10px] text-amber-800 leading-tight">
                                    <div className="font-semibold">No Open PO</div>
                                    <div className="text-amber-700">Remarks required</div>
                                  </div>
                                )}
                              </td>
                              <td className="py-1.5 px-2.5 align-top">
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={row.quantity}
                                  onChange={(e) =>
                                    handleUpdateRow(row.rowId, { quantity: e.target.value })
                                  }
                                  placeholder={mat ? mat.unit : 'Qty'}
                                  className={`w-full px-2 py-1 text-xs font-mono text-right border rounded-md tabular-nums focus:outline-none ${
                                    overPoQty > 0
                                      ? 'border-amber-400 text-amber-900 focus:border-amber-600'
                                      : 'border-slate-300 focus:border-red-600'
                                  }`}
                                />
                                {overPoQty > 0 && (
                                  <div className="text-[10px] font-mono text-amber-700 text-right mt-0.5">
                                    +{formatNumber(overPoQty)} over PO
                                  </div>
                                )}
                              </td>
                              <td className="py-1.5 px-2.5 align-top">
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={row.unitPrice}
                                  onChange={(e) =>
                                    handleUpdateRow(row.rowId, { unitPrice: e.target.value })
                                  }
                                  placeholder={
                                    activePo
                                      ? `${activePo.unitPrice}`
                                      : mat
                                        ? `${mat.unitPrice}`
                                        : 'Rate'
                                  }
                                  className={`w-full px-2 py-1 text-xs font-mono text-right border rounded-md tabular-nums focus:outline-none ${
                                    priceDiff !== 0
                                      ? 'border-amber-400 text-amber-900 focus:border-amber-600'
                                      : 'border-slate-300 focus:border-red-600'
                                  }`}
                                />
                                {priceDiff !== 0 && (
                                  <div
                                    className={`text-[10px] font-mono text-right mt-0.5 ${
                                      priceDiff > 0 ? 'text-rose-700' : 'text-emerald-700'
                                    }`}
                                  >
                                    {priceDiff > 0 ? '+' : ''}
                                    {formatCurrencyINR(priceDiff)} vs PO
                                  </div>
                                )}
                              </td>
                              <td className="py-1.5 px-2.5 align-top">
                                <input
                                  type="text"
                                  value={row.batchOrLot}
                                  onChange={(e) =>
                                    handleUpdateRow(row.rowId, { batchOrLot: e.target.value })
                                  }
                                  placeholder="Optional"
                                  className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                                />
                              </td>
                              <td className="py-1.5 px-2.5 align-top">
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={row.secondaryQty}
                                  onChange={(e) =>
                                    handleUpdateRow(row.rowId, { secondaryQty: e.target.value })
                                  }
                                  placeholder="Rej"
                                  className="w-full px-2 py-1 text-xs font-mono text-right border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-red-600"
                                />
                              </td>
                              <td className="py-1.5 px-2.5 align-top pt-2 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                                {lineVal > 0 ? formatCurrencyINR(lineVal) : '—'}
                              </td>
                            </>
                          );
                        })()}

                      {mode === 'quality_approval' && (
                        <>
                          <td className="py-1.5 px-2.5 text-right font-mono font-semibold text-amber-700 tabular-nums whitespace-nowrap">
                            {mat ? `${formatNumber(avail)} ${mat.unit}` : '—'}
                          </td>
                          <td className="py-1.5 px-2.5">
                            <input
                              type="number"
                              min="0"
                              max={avail}
                              step="any"
                              value={row.quantity}
                              onChange={(e) =>
                                handleUpdateRow(row.rowId, { quantity: e.target.value })
                              }
                              placeholder="Approve"
                              className="w-full px-2 py-1 text-xs font-mono text-right border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-teal-600"
                            />
                          </td>
                          <td className="py-1.5 px-2.5">
                            <input
                              type="number"
                              min="0"
                              max={avail}
                              step="any"
                              value={row.secondaryQty}
                              onChange={(e) =>
                                handleUpdateRow(row.rowId, { secondaryQty: e.target.value })
                              }
                              placeholder="Reject"
                              className="w-full px-2 py-1 text-xs font-mono text-right border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-rose-600"
                            />
                          </td>
                          <td
                            className={`py-1.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                              qNum + q2Num > avail ? 'text-red-600 font-semibold' : 'text-slate-600'
                            }`}
                          >
                            {mat ? formatNumber(balQi) : '—'}
                          </td>
                        </>
                      )}

                      {(mode === 'outward' || mode === 'internal_bloc') && (
                        <>
                          <td className="py-1.5 px-2.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                            {mat ? `${formatNumber(avail)} ${mat.unit}` : '—'}
                          </td>
                          <td className="py-1.5 px-2.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.quantity}
                              onChange={(e) =>
                                handleUpdateRow(row.rowId, { quantity: e.target.value })
                              }
                              placeholder={mat ? mat.unit : 'Qty'}
                              className={`w-full px-2 py-1 text-xs font-mono text-right border rounded-md tabular-nums focus:outline-none ${
                                exceedsAvail
                                  ? 'border-red-400 text-red-700 focus:border-red-600'
                                  : 'border-slate-300 focus:border-red-600'
                              }`}
                            />
                          </td>
                          <td
                            className={`py-1.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                              exceedsAvail ? 'text-red-600 font-semibold' : 'text-slate-600'
                            }`}
                          >
                            {mat && qNum > 0
                              ? `${formatNumber(Math.max(0, resultingStock))} ${mat.unit}`
                              : '—'}
                          </td>
                        </>
                      )}

                      {(mode === 'fg_transfer' || mode === 'warehouse_ops' || mode === 'supplier_return') && (
                        <>
                          <td className="py-1.5 px-2.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap align-top">
                            <div>{mat ? `${formatNumber(avail)} ${mat.unit}` : '—'}</div>
                            {mode === 'warehouse_ops' &&
                              warehouseAction === '601' &&
                              warehouseDispatchSource === 'RESERVE' &&
                              mat &&
                              (mat.mpkwReservations || []).length > 0 && (
                                <div className="text-[10px] font-sans text-indigo-700 mt-0.5 max-w-[180px] truncate ml-auto">
                                  {(mat.mpkwReservations || [])
                                    .map((r) => `${r.customer}: ${formatNumber(r.qty)}`)
                                    .join(' · ')}
                                </div>
                              )}
                          </td>
                          <td className="py-1.5 px-2.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.quantity}
                              onChange={(e) =>
                                handleUpdateRow(row.rowId, { quantity: e.target.value })
                              }
                              placeholder={mat ? mat.unit : 'Qty'}
                              className={`w-full px-2 py-1 text-xs font-mono text-right border rounded-md tabular-nums focus:outline-none ${
                                exceedsAvail
                                  ? 'border-red-400 text-red-700 focus:border-red-600'
                                  : 'border-slate-300 focus:border-red-600'
                              }`}
                            />
                          </td>
                          <td className="py-1.5 px-2.5">
                            <input
                              type="text"
                              value={row.batchOrLot}
                              onChange={(e) =>
                                handleUpdateRow(row.rowId, { batchOrLot: e.target.value })
                              }
                              placeholder="Batch / Lot #"
                              className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                            />
                          </td>
                        </>
                      )}

                      {mode === 'scrap' && (
                        <>
                          <td className="py-1.5 px-2.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                            {mat ? `${formatNumber(avail)} ${mat.unit}` : '—'}
                          </td>
                          <td className="py-1.5 px-2.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.quantity}
                              onChange={(e) =>
                                handleUpdateRow(row.rowId, { quantity: e.target.value })
                              }
                              placeholder={mat ? mat.unit : 'Qty'}
                              className={`w-full px-2 py-1 text-xs font-mono text-right border rounded-md tabular-nums focus:outline-none ${
                                exceedsAvail
                                  ? 'border-red-400 text-red-700 focus:border-red-600'
                                  : 'border-slate-300 focus:border-rose-600'
                              }`}
                            />
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono text-rose-700 tabular-nums whitespace-nowrap">
                            {lineVal > 0 ? formatCurrencyINR(lineVal) : '—'}
                          </td>
                        </>
                      )}

                      <td className="py-1.5 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(row.rowId)}
                          disabled={rows.length <= 1}
                          className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-30"
                          aria-label="Remove row"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Compact Footer Action Bar */}
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs min-w-0">
            {error ? (
              <span className="inline-flex items-center gap-1.5 text-red-700 font-medium">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{error}</span>
              </span>
            ) : successMsg ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{successMsg}</span>
              </span>
            ) : (
              <span className="font-mono text-slate-600 tabular-nums">
                {totals.validLines} ready
                {totals.totalValue > 0 ? ` · ${formatCurrencyINR(totals.totalValue)}` : ''}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleClearForm}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md whitespace-nowrap"
            >
              Clear
            </button>
            <button
              type="submit"
              className={`px-4 py-1.5 text-xs font-semibold text-white rounded-md transition-colors whitespace-nowrap ${activeSubmitClass}`}
            >
              {headerMeta.submitLabel}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
