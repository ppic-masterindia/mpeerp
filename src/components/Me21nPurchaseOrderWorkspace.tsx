import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CalendarClock,
  CheckCircle2,
  Download,
  FileText,
  Lock,
  MapPin,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { APPROVED_SUPPLIERS } from '../data/publicSeedData';
import {
  GstCategory,
  GstTaxTemplate,
  PoDeliveryScheduleLine,
  PurchaseOrder,
  RawMaterial,
  SupplierProfile,
} from '../types/inventory';
import {
  COMMON_COOKWARE_HSN,
  computeOrderTaxes,
  DEFAULT_COMPANY_ADDRESS,
  detectStateFromGstin,
  GST_CATEGORIES,
  GST_RATE_SUGGESTIONS,
  INDIAN_STATES,
  isValidGstinFormat,
  resolveTaxTemplateFromSupply,
} from '../utils/gstUtils';
import { downloadPurchaseOrderPdf } from '../utils/poPdfGenerator';
import {
  DEFAULT_PO_RETENTION_MONTHS,
  formatCurrencyINR,
  formatNumber,
  getPoRetentionCutoffIso,
} from '../utils/storage';
import { MaterialSearchSelect } from './MaterialSearchSelect';
import { SuggestionInput, SuggestionOption } from './SuggestionInput';

export interface CreatePoLineInput {
  materialId: string;
  orderedQty: number;
  unitPrice: number;
  dueDate: string;
  hsnCode: string;
  discountPercent: number;
  gstRate: number;
  taxableAmount: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
  totalTaxAmount: number;
  grandTotal: number;
}

export interface CreatePoPayload {
  poNumber: string;
  referenceNo: string;
  supplier: string;
  orderDate: string;
  expectedDate: string;
  paymentTerms: string;
  dispatchedThrough: string;
  destination: string;
  termsOfDelivery: string;
  remarks: string;
  taxTemplate: GstTaxTemplate;
  discountPercent: number;
  discountAmount: number;
  taxableTotal: number;
  totalCgst: number;
  totalSgst: number;
  totalIgst: number;
  totalTaxAmount: number;
  grandTotal: number;
  roundingAdjustment: number;
  roundedTotal: number;
  amountInWords: string;
  supplierAddressName: string;
  supplierAddress: string;
  supplierPhone: string;
  supplierGstin: string;
  supplierGstCategory: GstCategory;
  supplierState: string;
  companyName: string;
  companyAddressName: string;
  companyAddress: string;
  companyPhone: string;
  companyEmail: string;
  companyGstin: string;
  companyState: string;
  companyCin: string;
  companyPan: string;
  deliverySchedule: PoDeliveryScheduleLine[];
  items: CreatePoLineInput[];
  syncMasterUnitPrice?: boolean;
}

export interface SaveSupplierProfilePayload {
  id?: string;
  supplierName: string;
  addressName: string;
  address: string;
  phone: string;
  gstin: string;
  gstCategory: GstCategory;
  stateNameAndCode: string;
}

interface Me21nPurchaseOrderWorkspaceProps {
  materials: RawMaterial[];
  purchaseOrders: PurchaseOrder[];
  supplierProfiles: SupplierProfile[];
  initialMaterialIds?: string[];
  editingPo?: PurchaseOrder | null;
  poRetentionMonths?: number;
  onBack: () => void;
  onCreatePo: (
    payload: CreatePoPayload
  ) => { ok: boolean; error?: string; createdPo?: PurchaseOrder };
  onUpdatePo?: (
    poId: string,
    payload: CreatePoPayload
  ) => { ok: boolean; error?: string; updatedPo?: PurchaseOrder };
  onShortClosePo?: (
    poId: string,
    options?: { note?: string }
  ) => { ok: boolean; error?: string; updatedPo?: PurchaseOrder };
  onDeletePo?: (poId: string) => void;
  onSaveSupplierProfile: (
    payload: SaveSupplierProfilePayload
  ) => { ok: boolean; error?: string; profile?: SupplierProfile };
  onDeleteSupplierProfile: (profileId: string) => void;
  onPoSaved: (createdPo: PurchaseOrder) => void;
}

interface DraftPoLine {
  id: string;
  materialId: string;
  hsnCode: string;
  dueDate: string;
  orderedQty: string;
  unitPrice: string;
  discountPercent: string;
  gstRate: string;
  receivedQty?: number;
}

interface DraftScheduleRow {
  id: string;
  materialId: string;
  itemCode: string;
  itemName: string;
  deliveryDate: string;
  scheduledQty: string;
}

function createEmptyPoLine(materialId = ''): DraftPoLine {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    materialId,
    hsnCode: '',
    dueDate: '',
    orderedQty: '',
    unitPrice: '',
    discountPercent: '',
    gstRate: '',
  };
}

function createEmptyScheduleRow(): DraftScheduleRow {
  return {
    id: `sch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    materialId: '',
    itemCode: '',
    itemName: '',
    deliveryDate: '',
    scheduledQty: '',
  };
}

function addDaysIso(isoDate: string, days: number): string {
  if (!isoDate) return '';
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setDate(d.getDate() + days);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function suggestNextPoNumber(existing: PurchaseOrder[]): string {
  const year = new Date().getFullYear();
  let maxSeq = 146;
  existing.forEach((po) => {
    const match = po.poNumber.match(/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (!Number.isNaN(n) && n > maxSeq) maxSeq = n;
    }
  });
  return `PUR-ORD-${year}-${String(maxSeq + 1).padStart(5, '0')}`;
}

type Me21nSubTab = 'details' | 'schedule' | 'address' | 'suppliers';

const PAYMENT_TERM_SUGGESTIONS = [
  '30 Days Credit',
  '45 Days Credit',
  '60 Days Credit',
  'Immediate / NEFT',
  '50% Advance, 50% on Delivery',
];

const DISPATCH_SUGGESTIONS = [
  'Road Transport',
  'Supplier Vehicle',
  'TCI Freight / VRL Logistics',
  'Courier / Air Cargo',
  'Self Pickup',
];

const DESTINATION_SUGGESTIONS = [
  'Attibele Industrial Area, Bangalore',
  'MPKS Raw Material Store, Bangalore',
  'MPee Kitchenette Plant - Bangalore',
];

const DELIVERY_TERM_SUGGESTIONS = [
  'F.O.R. Bangalore Plant',
  'As per Delivery Schedule Addendum',
  'Ex-Works Supplier Plant',
  'CIF Attibele Plant',
];

const COMMON_PO_HSN: Array<{ value: string; label: string; meta: string }> = [
  { value: '39269099', label: '39269099', meta: 'Bakelite / Plastic Handles & Moulded Parts (18%)' },
  { value: '76061200', label: '76061200', meta: 'Aluminium Circles & Sheets (18%)' },
  { value: '72193400', label: '72193400', meta: 'Stainless Steel Circles / Coils (18%)' },
  { value: '40169320', label: '40169320', meta: 'Nitrile / Silicone Rubber Gaskets (18%)' },
  { value: '48191010', label: '48191010', meta: 'Corrugated Master Cartons & Boxes (12% / 18%)' },
  { value: '73181500', label: '73181500', meta: 'SS Rivets, Screws & Fasteners (18%)' },
  ...COMMON_COOKWARE_HSN,
];

export const Me21nPurchaseOrderWorkspace: React.FC<Me21nPurchaseOrderWorkspaceProps> = ({
  materials,
  purchaseOrders,
  supplierProfiles,
  initialMaterialIds,
  editingPo,
  poRetentionMonths = DEFAULT_PO_RETENTION_MONTHS,
  onBack,
  onCreatePo,
  onUpdatePo,
  onShortClosePo,
  onDeletePo,
  onSaveSupplierProfile,
  onDeleteSupplierProfile,
  onPoSaved,
}) => {
  const isEditMode = Boolean(editingPo);
  const retentionCutoffIso = useMemo(
    () => getPoRetentionCutoffIso(poRetentionMonths),
    [poRetentionMonths]
  );
  const matById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const matBySku = useMemo(
    () => new Map(materials.map((m) => [m.sku.trim().toUpperCase(), m])),
    [materials]
  );
  const nextPoHint = useMemo(() => suggestNextPoNumber(purchaseOrders), [purchaseOrders]);

  // Index latest PO prices per material (overall & per supplier) from materials + historical POs
  const poPriceHistoryByMatId = useMemo(() => {
    const overallMap = new Map<
      string,
      { price: number; poNumber: string; orderDate: string; supplier: string }
    >();
    const bySupplierMap = new Map<
      string,
      { price: number; poNumber: string; orderDate: string; supplier: string }
    >();

    // Sort POs newest first
    const sortedPos = [...purchaseOrders]
      .filter((po) => !editingPo || po.id !== editingPo.id)
      .sort(
        (a, b) =>
          (b.orderDate || '').localeCompare(a.orderDate || '') ||
          (b.createdAt || '').localeCompare(a.createdAt || '')
      );

    sortedPos.forEach((po) => {
      const supKey = po.supplier.trim().toLowerCase();
      po.items.forEach((it) => {
        if (!Number.isFinite(it.unitPrice) || it.unitPrice < 0) return;
        if (!overallMap.has(it.materialId)) {
          overallMap.set(it.materialId, {
            price: it.unitPrice,
            poNumber: po.poNumber,
            orderDate: po.orderDate,
            supplier: po.supplier,
          });
        }
        const combinedKey = `${it.materialId}::${supKey}`;
        if (supKey && !bySupplierMap.has(combinedKey)) {
          bySupplierMap.set(combinedKey, {
            price: it.unitPrice,
            poNumber: po.poNumber,
            orderDate: po.orderDate,
            supplier: po.supplier,
          });
        }
      });
    });

    // Respect explicit mat.lastPoPrice if set (e.g. if earlier PO was deleted or updated)
    materials.forEach((m) => {
      if (typeof m.lastPoPrice === 'number' && !Number.isNaN(m.lastPoPrice)) {
        const existing = overallMap.get(m.id);
        if (!existing || (m.lastPoDate && m.lastPoDate >= existing.orderDate)) {
          overallMap.set(m.id, {
            price: m.lastPoPrice,
            poNumber: m.lastPoNumber || 'Last PO',
            orderDate: m.lastPoDate || '',
            supplier: m.lastPoSupplier || '',
          });
        }
      }
    });

    return { overallMap, bySupplierMap };
  }, [purchaseOrders, materials, editingPo]);

  const [activeSubTab, setActiveSubTab] = useState<Me21nSubTab>('details');

  // Header state
  const [poNumber, setPoNumber] = useState(() => editingPo?.poNumber || '');
  const [referenceNo, setReferenceNo] = useState(() => editingPo?.referenceNo || '');
  const [supplier, setSupplier] = useState(() => editingPo?.supplier || '');
  const [orderDate, setOrderDate] = useState(
    () => editingPo?.orderDate || new Date().toISOString().slice(0, 10)
  );
  const [expectedDate, setExpectedDate] = useState(() => editingPo?.expectedDate || '');
  const [paymentTerms, setPaymentTerms] = useState(() => editingPo?.paymentTerms || '');
  const [dispatchedThrough, setDispatchedThrough] = useState(
    () => editingPo?.dispatchedThrough || ''
  );
  const [destination, setDestination] = useState(() => editingPo?.destination || '');
  const [termsOfDelivery, setTermsOfDelivery] = useState(() => editingPo?.termsOfDelivery || '');
  const [remarks, setRemarks] = useState(() => editingPo?.remarks || '');

  // Helper to resolve noted initial unit price for a material
  const getInitialRateForMaterial = (matId: string, supplierName = supplier): string => {
    const mat = matById.get(matId);
    const supKey = supplierName.trim().toLowerCase();
    const supMatch = supKey
      ? poPriceHistoryByMatId.bySupplierMap.get(`${matId}::${supKey}`)
      : undefined;
    const overallMatch = poPriceHistoryByMatId.overallMap.get(matId);
    if (supMatch) return String(supMatch.price);
    if (overallMatch) return String(overallMatch.price);
    if (mat && mat.unitPrice > 0) return String(mat.unitPrice);
    return '';
  };

  // Line items
  const [lines, setLines] = useState<DraftPoLine[]>(() => {
    if (editingPo && editingPo.items.length > 0) {
      return editingPo.items.map((it, idx) => ({
        id: `edit-line-${idx}-${it.materialId}`,
        materialId: it.materialId,
        hsnCode: it.hsnCode || '',
        dueDate: it.dueDate || editingPo.expectedDate || '',
        orderedQty: String(it.orderedQty),
        unitPrice: String(it.unitPrice),
        discountPercent:
          typeof it.discountPercent === 'number' && it.discountPercent > 0
            ? String(it.discountPercent)
            : '',
        gstRate: typeof it.gstRate === 'number' ? String(it.gstRate) : '',
        receivedQty: it.receivedQty,
      }));
    }
    if (initialMaterialIds && initialMaterialIds.length > 0) {
      return initialMaterialIds.map((id) => {
        const mat = materials.find((m) => m.id === id);
        const noted =
          typeof mat?.lastPoPrice === 'number'
            ? String(mat.lastPoPrice)
            : mat && mat.unitPrice > 0
              ? String(mat.unitPrice)
              : '';
        return {
          ...createEmptyPoLine(id),
          hsnCode: mat?.hsnCode || '',
          unitPrice: noted,
          gstRate: typeof mat?.gstRate === 'number' ? String(mat.gstRate) : '',
        };
      });
    }
    return [createEmptyPoLine()];
  });

  // Delivery schedule rows (Page 2 Addendum)
  const [scheduleRows, setScheduleRows] = useState<DraftScheduleRow[]>(() => {
    if (editingPo && editingPo.deliverySchedule && editingPo.deliverySchedule.length > 0) {
      return editingPo.deliverySchedule.map((s, idx) => {
        const matchedMat = materials.find(
          (m) => m.sku.trim().toUpperCase() === s.itemCode.trim().toUpperCase()
        );
        return {
          id: s.id || `edit-sch-${idx}`,
          materialId: matchedMat?.id || '',
          itemCode: s.itemCode,
          itemName: s.itemName,
          deliveryDate: s.deliveryDate,
          scheduledQty: String(s.scheduledQty),
        };
      });
    }
    return [];
  });

  // Tax & discount state
  const [taxTemplate, setTaxTemplate] = useState<GstTaxTemplate>(
    () => editingPo?.taxTemplate || 'OUT_STATE'
  );
  const [discountPercent, setDiscountPercent] = useState(() =>
    typeof editingPo?.discountPercent === 'number' && editingPo.discountPercent > 0
      ? String(editingPo.discountPercent)
      : ''
  );
  const [disableRoundedTotal, setDisableRoundedTotal] = useState(() =>
    Boolean(editingPo && editingPo.roundingAdjustment === 0 && editingPo.grandTotal !== editingPo.roundedTotal)
  );
  const [syncMasterUnitPrice, setSyncMasterUnitPrice] = useState(false);

  // Confirmation dialogs (Short-close & Delete)
  const [isShortCloseConfirmOpen, setIsShortCloseConfirmOpen] = useState(false);
  const [shortCloseNote, setShortCloseNote] = useState('');
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);

  // Supplier (Bill from) Address & Contact state
  const [editingProfileId, setEditingProfileId] = useState<string | undefined>(undefined);
  const [supplierAddressName, setSupplierAddressName] = useState(
    () => editingPo?.supplierAddressName || ''
  );
  const [supplierAddress, setSupplierAddress] = useState(() => editingPo?.supplierAddress || '');
  const [supplierPhone, setSupplierPhone] = useState(() => editingPo?.supplierPhone || '');
  const [supplierGstin, setSupplierGstin] = useState(() => editingPo?.supplierGstin || '');
  const [supplierGstCategory, setSupplierGstCategory] = useState<GstCategory>(
    () => editingPo?.supplierGstCategory || 'Registered Regular'
  );
  const [supplierState, setSupplierState] = useState(() => editingPo?.supplierState || '');

  // Company (Invoice To) Address (editable)
  const [companyName, setCompanyName] = useState(
    () => editingPo?.companyName || DEFAULT_COMPANY_ADDRESS.companyName || 'Your Company'
  );
  const [companyAddressName, setCompanyAddressName] = useState(
    () => editingPo?.companyAddressName || DEFAULT_COMPANY_ADDRESS.addressName || 'Head Office'
  );
  const [companyAddress, setCompanyAddress] = useState(
    () => editingPo?.companyAddress || DEFAULT_COMPANY_ADDRESS.address || ''
  );
  const [companyPhone, setCompanyPhone] = useState(
    () => editingPo?.companyPhone || DEFAULT_COMPANY_ADDRESS.phone || ''
  );
  const [companyEmail, setCompanyEmail] = useState(
    () => editingPo?.companyEmail || DEFAULT_COMPANY_ADDRESS.email || ''
  );
  const [companyGstin, setCompanyGstin] = useState(
    () => editingPo?.companyGstin || DEFAULT_COMPANY_ADDRESS.gstin || ''
  );
  const [companyState, setCompanyState] = useState(
    () => editingPo?.companyState || DEFAULT_COMPANY_ADDRESS.stateCode || ''
  );
  const [companyCin, setCompanyCin] = useState(
    () => editingPo?.companyCin || DEFAULT_COMPANY_ADDRESS.cin || ''
  );
  const [companyPan, setCompanyPan] = useState(
    () => editingPo?.companyPan || DEFAULT_COMPANY_ADDRESS.pan || ''
  );

  // Saved suppliers search & notices
  const [supplierSearch, setSupplierSearch] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [addressNotice, setAddressNotice] = useState<string | null>(null);

  // Re-sync if editingPo changes while mounted
  useEffect(() => {
    if (!editingPo) return;
    setPoNumber(editingPo.poNumber || '');
    setReferenceNo(editingPo.referenceNo || '');
    setSupplier(editingPo.supplier || '');
    setOrderDate(editingPo.orderDate || new Date().toISOString().slice(0, 10));
    setExpectedDate(editingPo.expectedDate || '');
    setPaymentTerms(editingPo.paymentTerms || '');
    setDispatchedThrough(editingPo.dispatchedThrough || '');
    setDestination(editingPo.destination || '');
    setTermsOfDelivery(editingPo.termsOfDelivery || '');
    setRemarks(editingPo.remarks || '');
    setTaxTemplate(editingPo.taxTemplate || 'OUT_STATE');
    setDiscountPercent(
      typeof editingPo.discountPercent === 'number' && editingPo.discountPercent > 0
        ? String(editingPo.discountPercent)
        : ''
    );
    setSupplierAddressName(editingPo.supplierAddressName || '');
    setSupplierAddress(editingPo.supplierAddress || '');
    setSupplierPhone(editingPo.supplierPhone || '');
    setSupplierGstin(editingPo.supplierGstin || '');
    setSupplierGstCategory(editingPo.supplierGstCategory || 'Registered Regular');
    setSupplierState(editingPo.supplierState || '');
    setLines(
      editingPo.items.map((it, idx) => ({
        id: `edit-line-${idx}-${it.materialId}`,
        materialId: it.materialId,
        hsnCode: it.hsnCode || '',
        dueDate: it.dueDate || editingPo.expectedDate || '',
        orderedQty: String(it.orderedQty),
        unitPrice: String(it.unitPrice),
        discountPercent:
          typeof it.discountPercent === 'number' && it.discountPercent > 0
            ? String(it.discountPercent)
            : '',
        gstRate: typeof it.gstRate === 'number' ? String(it.gstRate) : '',
        receivedQty: it.receivedQty,
      }))
    );
    if (editingPo.deliverySchedule && editingPo.deliverySchedule.length > 0) {
      setScheduleRows(
        editingPo.deliverySchedule.map((s, idx) => {
          const matchedMat = matBySku.get(s.itemCode.trim().toUpperCase());
          return {
            id: s.id || `edit-sch-${idx}`,
            materialId: matchedMat?.id || '',
            itemCode: s.itemCode,
            itemName: s.itemName,
            deliveryDate: s.deliveryDate,
            scheduledQty: String(s.scheduledQty),
          };
        })
      );
    } else {
      setScheduleRows([]);
    }
    setFormError(null);
    setAddressNotice(null);
  }, [editingPo?.id, matBySku]);

  const supplierSuggestions = useMemo<SuggestionOption[]>(() => {
    const profileOpts: SuggestionOption[] = supplierProfiles.map((p) => ({
      value: p.supplierName,
      label: p.supplierName,
      meta: `${p.gstin || p.gstCategory} · ${p.stateNameAndCode || 'No state'}`,
    }));
    const existingNames = new Set(supplierProfiles.map((p) => p.supplierName.toLowerCase()));
    const extraOpts: SuggestionOption[] = APPROVED_SUPPLIERS.filter(
      (s) => !existingNames.has(s.toLowerCase())
    ).map((s) => ({ value: s, label: s }));
    return [...profileOpts, ...extraOpts];
  }, [supplierProfiles]);

  const matchedSupplierProfile = useMemo(() => {
    const q = supplier.trim().toLowerCase();
    if (!q) return null;
    return supplierProfiles.find((p) => p.supplierName.toLowerCase() === q) || null;
  }, [supplier, supplierProfiles]);

  const applySupplierProfile = (profile: SupplierProfile) => {
    setSupplier(profile.supplierName);
    setEditingProfileId(profile.id);
    setSupplierAddressName(profile.addressName);
    setSupplierAddress(profile.address);
    setSupplierPhone(profile.phone);
    setSupplierGstin(profile.gstin);
    setSupplierGstCategory(profile.gstCategory);
    setSupplierState(profile.stateNameAndCode);
    const compState =
      detectStateFromGstin(companyGstin) || companyState || DEFAULT_COMPANY_ADDRESS.stateCode;
    setTaxTemplate(
      resolveTaxTemplateFromSupply(profile.stateNameAndCode, compState, profile.gstCategory)
    );
    setAddressNotice(`Loaded saved address & GSTIN for ${profile.supplierName}.`);
  };

  const handleSupplierStateChange = (val: string) => {
    setSupplierState(val);
    const compState =
      detectStateFromGstin(companyGstin) || companyState || DEFAULT_COMPANY_ADDRESS.stateCode;
    if (val.trim().length >= 2) {
      setTaxTemplate(resolveTaxTemplateFromSupply(val, compState, supplierGstCategory));
    }
  };

  const handleSupplierGstinChange = (val: string) => {
    const clean = val.toUpperCase();
    setSupplierGstin(clean);
    const detected = detectStateFromGstin(clean);
    if (detected && !supplierState.trim()) {
      handleSupplierStateChange(detected);
    }
  };

  const handleSaveSupplierAddressClick = () => {
    setFormError(null);
    setAddressNotice(null);
    if (!supplier.trim()) {
      setFormError('Enter Supplier Name before saving supplier address profile.');
      return;
    }
    if (!supplierAddress.trim()) {
      setFormError('Enter Supplier Address before saving supplier profile.');
      return;
    }
    if (supplierGstin.trim() && !isValidGstinFormat(supplierGstin)) {
      setFormError('Supplier GSTIN format looks invalid (expected 15 characters).');
      return;
    }

    const res = onSaveSupplierProfile({
      id: editingProfileId || matchedSupplierProfile?.id,
      supplierName: supplier.trim(),
      addressName: supplierAddressName.trim() || `${supplier.trim()}-Billing-1`,
      address: supplierAddress.trim(),
      phone: supplierPhone.trim(),
      gstin: supplierGstin.trim().toUpperCase(),
      gstCategory: supplierGstCategory,
      stateNameAndCode: supplierState.trim(),
    });

    if (!res.ok) {
      setFormError(res.error || 'Unable to save supplier profile.');
      return;
    }
    if (res.profile) {
      setEditingProfileId(res.profile.id);
    }
    setAddressNotice(`Saved supplier address & GSTIN for "${supplier.trim()}".`);
  };

  const handleLineChange = (lineId: string, patch: Partial<DraftPoLine>) => {
    setLines((prev) =>
      prev.map((line) => (line.id === lineId ? { ...line, ...patch } : line))
    );
    setFormError(null);
  };

  const handleSelectMaterialForLine = (lineId: string, newMatId: string) => {
    const mat = matById.get(newMatId);
    const notedRate = newMatId ? getInitialRateForMaterial(newMatId) : '';
    setLines((prev) =>
      prev.map((line) => {
        if (line.id !== lineId) return line;
        const changingMat = line.materialId !== newMatId;
        return {
          ...line,
          materialId: newMatId,
          unitPrice: changingMat || line.unitPrice.trim() === '' ? notedRate : line.unitPrice,
          hsnCode: changingMat || line.hsnCode.trim() === '' ? mat?.hsnCode || '' : line.hsnCode,
          gstRate:
            changingMat || line.gstRate.trim() === ''
              ? typeof mat?.gstRate === 'number'
                ? String(mat.gstRate)
                : ''
              : line.gstRate,
        };
      })
    );
    setFormError(null);
  };

  // Ordered qty summary by material from PO Items (used for multi-day delivery schedule auto-rest)
  const orderedSummaryByMatId = useMemo(() => {
    const map = new Map<
      string,
      { materialId: string; sku: string; name: string; unit: string; orderedQty: number; dueDate: string }
    >();
    lines.forEach((l) => {
      const mat = matById.get(l.materialId);
      if (!mat) return;
      const qty = Number(l.orderedQty);
      const safeQty = Number.isFinite(qty) && qty > 0 ? qty : 0;
      const prev = map.get(mat.id);
      if (prev) {
        prev.orderedQty = Number((prev.orderedQty + safeQty).toFixed(2));
        if (!prev.dueDate && (l.dueDate || expectedDate || orderDate)) {
          prev.dueDate = l.dueDate || expectedDate || orderDate;
        }
      } else {
        map.set(mat.id, {
          materialId: mat.id,
          sku: mat.sku,
          name: mat.name,
          unit: mat.unit,
          orderedQty: Number(safeQty.toFixed(2)),
          dueDate: l.dueDate || expectedDate || orderDate,
        });
      }
    });
    return map;
  }, [lines, matById, expectedDate, orderDate]);

  const scheduleAllocationByMat = useMemo(() => {
    const list: Array<{
      materialId: string;
      sku: string;
      name: string;
      unit: string;
      orderedQty: number;
      scheduledQty: number;
      remainingQty: number;
      lastDate: string;
    }> = [];
    orderedSummaryByMatId.forEach((info, matId) => {
      const matchingRows = scheduleRows.filter(
        (r) =>
          r.materialId === matId ||
          (r.itemCode && r.itemCode.trim().toUpperCase() === info.sku.trim().toUpperCase())
      );
      const scheduledQty = Number(
        matchingRows
          .reduce((s, r) => {
            const q = Number(r.scheduledQty);
            return s + (Number.isFinite(q) && q > 0 ? q : 0);
          }, 0)
          .toFixed(2)
      );
      const remainingQty = Number((info.orderedQty - scheduledQty).toFixed(2));
      const lastDate =
        matchingRows.reduce((latest, r) => (r.deliveryDate > latest ? r.deliveryDate : latest), '') ||
        info.dueDate;
      list.push({
        ...info,
        scheduledQty,
        remainingQty,
        lastDate,
      });
    });
    return list;
  }, [orderedSummaryByMatId, scheduleRows]);

  const handleAutoFillSchedule = (silent = false) => {
    const generated: DraftScheduleRow[] = [];
    lines.forEach((l) => {
      const mat = matById.get(l.materialId);
      if (!mat) return;
      generated.push({
        id: `sch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        materialId: mat.id,
        itemCode: mat.sku,
        itemName: mat.name,
        deliveryDate: l.dueDate || expectedDate || orderDate,
        scheduledQty: l.orderedQty || '',
      });
    });
    if (generated.length === 0) {
      if (!silent) {
        setFormError('Select at least one material in Details & GST before auto-filling schedule.');
      }
      return;
    }
    setScheduleRows(generated);
    setFormError(null);
    if (!silent) {
      setAddressNotice(`Populated ${generated.length} delivery schedule row(s) from PO items.`);
    }
  };

  // Multi-day delivery schedule: entering partial qty (e.g. 1000 out of 2000) automatically shows remaining qty on the next row
  const handleScheduleQtyChange = (rowId: string, nextVal: string) => {
    setScheduleRows((prev) => {
      const idx = prev.findIndex((r) => r.id === rowId);
      if (idx === -1) return prev;
      const next = prev.map((r) => (r.id === rowId ? { ...r, scheduledQty: nextVal } : r));
      const targetRow = next[idx];
      const matchedMat =
        (targetRow.materialId ? matById.get(targetRow.materialId) : undefined) ||
        (targetRow.itemCode ? matBySku.get(targetRow.itemCode.trim().toUpperCase()) : undefined);
      const matId = matchedMat?.id || targetRow.materialId;
      if (!matId) return next;
      const poInfo = orderedSummaryByMatId.get(matId);
      if (!poInfo || poInfo.orderedQty <= 0) return next;

      if (nextVal.trim() === '') return next;
      const typedQty = Number(nextVal);
      if (!Number.isFinite(typedQty) || typedQty <= 0) return next;

      const matIndices: number[] = [];
      next.forEach((r, rIdx) => {
        const rMatId =
          r.materialId || (r.itemCode ? matBySku.get(r.itemCode.trim().toUpperCase())?.id : undefined);
        if (rMatId === matId) matIndices.push(rIdx);
      });

      const posInMat = matIndices.indexOf(idx);
      if (posInMat === -1) return next;

      let sumUpToHere = 0;
      for (let k = 0; k <= posInMat; k += 1) {
        const q = Number(next[matIndices[k]].scheduledQty);
        if (Number.isFinite(q) && q > 0) sumUpToHere += q;
      }
      sumUpToHere = Number(sumUpToHere.toFixed(2));
      const remainingAfterHere = Number((poInfo.orderedQty - sumUpToHere).toFixed(2));

      if (posInMat === matIndices.length - 1) {
        // Last row for this material: if partial qty entered, automatically add next row with remaining qty
        if (remainingAfterHere > 0) {
          const nextRow: DraftScheduleRow = {
            id: `sch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            materialId: matId,
            itemCode: targetRow.itemCode || poInfo.sku,
            itemName: targetRow.itemName || poInfo.name,
            deliveryDate: targetRow.deliveryDate ? addDaysIso(targetRow.deliveryDate, 1) : '',
            scheduledQty: String(remainingAfterHere),
          };
          next.splice(idx + 1, 0, nextRow);
        }
        return next;
      }

      // There is already one or more rows after this row for the same material
      const nextRowIdx = matIndices[posInMat + 1];
      let sumLaterAfterNext = 0;
      for (let k = posInMat + 2; k < matIndices.length; k += 1) {
        const q = Number(next[matIndices[k]].scheduledQty);
        if (Number.isFinite(q) && q > 0) sumLaterAfterNext += q;
      }
      sumLaterAfterNext = Number(sumLaterAfterNext.toFixed(2));
      const nextTargetQty = Number((poInfo.orderedQty - sumUpToHere - sumLaterAfterNext).toFixed(2));

      if (nextTargetQty > 0) {
        next[nextRowIdx] = {
          ...next[nextRowIdx],
          scheduledQty: String(nextTargetQty),
        };
      } else if (remainingAfterHere > 0) {
        // Adjust the final row for this material to absorb the remainder if intermediate rows already sum over
        const lastRowIdx = matIndices[matIndices.length - 1];
        let sumWithoutLast = 0;
        for (let k = 0; k < matIndices.length - 1; k += 1) {
          const q = Number(next[matIndices[k]].scheduledQty);
          if (Number.isFinite(q) && q > 0) sumWithoutLast += q;
        }
        const lastTargetQty = Number((poInfo.orderedQty - sumWithoutLast).toFixed(2));
        if (lastTargetQty > 0) {
          next[lastRowIdx] = { ...next[lastRowIdx], scheduledQty: String(lastTargetQty) };
        }
      } else if (remainingAfterHere <= 0) {
        // Full quantity reached by this row — remove any trailing rows after idx for this material
        const removeSet = new Set(matIndices.slice(posInMat + 1));
        return next.filter((_, rIdx) => !removeSet.has(rIdx));
      }

      return next;
    });
  };

  const handleAddScheduleRow = (targetMaterialId?: string) => {
    const candidate = targetMaterialId
      ? scheduleAllocationByMat.find((a) => a.materialId === targetMaterialId)
      : scheduleAllocationByMat.find((a) => a.remainingQty > 0);
    if (candidate) {
      const qtyToFill = candidate.remainingQty > 0 ? String(candidate.remainingQty) : '';
      const nextDate = candidate.lastDate ? addDaysIso(candidate.lastDate, 1) : expectedDate || orderDate;
      setScheduleRows((prev) => [
        ...prev,
        {
          id: `sch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          materialId: candidate.materialId,
          itemCode: candidate.sku,
          itemName: candidate.name,
          deliveryDate: nextDate,
          scheduledQty: qtyToFill,
        },
      ]);
      return;
    }
    setScheduleRows((prev) => [...prev, createEmptyScheduleRow()]);
  };

  const taxSummary = useMemo(() => {
    const parsed = lines.map((l) => {
      const mat = matById.get(l.materialId);
      const qty = Number(l.orderedQty);
      const price = l.unitPrice.trim() !== '' ? Number(l.unitPrice) : mat?.unitPrice || 0;
      const lineDisc = l.discountPercent.trim() !== '' ? Number(l.discountPercent) : 0;
      const gst = l.gstRate.trim() !== '' ? Number(l.gstRate) : mat?.gstRate ?? 18;
      const hsn = l.hsnCode.trim() || mat?.hsnCode || '39269099';
      return {
        hsnCode: hsn,
        quantity: Number.isFinite(qty) && qty > 0 ? qty : 0,
        unitPrice: Number.isFinite(price) && price >= 0 ? price : 0,
        discountPercent: Number.isFinite(lineDisc) && lineDisc > 0 ? lineDisc : 0,
        gstRate: Number.isFinite(gst) && gst >= 0 ? gst : 0,
      };
    });
    const disc = discountPercent.trim() === '' ? 0 : Number(discountPercent);
    return computeOrderTaxes(parsed, taxTemplate, disc, disableRoundedTotal, 'INPUT');
  }, [lines, matById, taxTemplate, discountPercent, disableRoundedTotal]);

  const handleClearAll = () => {
    setPoNumber('');
    setReferenceNo('');
    setSupplier('');
    setExpectedDate('');
    setPaymentTerms('');
    setDispatchedThrough('');
    setDestination('');
    setTermsOfDelivery('');
    setRemarks('');
    setLines([createEmptyPoLine()]);
    setScheduleRows([]);
    setDiscountPercent('');
    setDisableRoundedTotal(false);
    setEditingProfileId(undefined);
    setSupplierAddressName('');
    setSupplierAddress('');
    setSupplierPhone('');
    setSupplierGstin('');
    setSupplierGstCategory('Registered Regular');
    setSupplierState('');
    setFormError(null);
    setAddressNotice(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!poNumber.trim()) {
      setFormError('Voucher / Purchase Order # is required.');
      setActiveSubTab('details');
      return;
    }
    if (!supplier.trim()) {
      setFormError('Supplier Name is required.');
      setActiveSubTab('details');
      return;
    }
    if (supplierGstin.trim() && !isValidGstinFormat(supplierGstin)) {
      setFormError('Supplier GSTIN must be a valid 15-character GSTIN.');
      setActiveSubTab('address');
      return;
    }

    const parsedItems: CreatePoLineInput[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const l = lines[i];
      const mat = matById.get(l.materialId);
      const qty = Number(l.orderedQty);
      const price = l.unitPrice.trim() === '' ? mat?.unitPrice || 0 : Number(l.unitPrice);
      const lineDisc = l.discountPercent.trim() === '' ? 0 : Number(l.discountPercent);
      const gst = l.gstRate.trim() === '' ? mat?.gstRate ?? 18 : Number(l.gstRate);
      const hsn = l.hsnCode.trim() || mat?.hsnCode || '39269099';
      const due = l.dueDate || expectedDate;

      if (!mat) {
        setFormError(`Row ${i + 1}: Select a material / item.`);
        setActiveSubTab('details');
        return;
      }
      if (!Number.isFinite(qty) || qty <= 0) {
        setFormError(`Row ${i + 1} (${mat.sku}): Enter a valid order quantity.`);
        setActiveSubTab('details');
        return;
      }
      if (isEditMode && typeof l.receivedQty === 'number' && qty < l.receivedQty) {
        setFormError(
          `Row ${i + 1} (${mat.sku}): Ordered Qty (${qty}) cannot be less than already received 101 Qty (${l.receivedQty}). Use Short-Close PO to close at ${l.receivedQty}.`
        );
        setActiveSubTab('details');
        return;
      }
      if (!Number.isFinite(price) || price < 0) {
        setFormError(`Row ${i + 1} (${mat.sku}): Enter a valid PO rate.`);
        setActiveSubTab('details');
        return;
      }
      if (!due) {
        setFormError(`Row ${i + 1} (${mat.sku}): Select Due Date (or header Expected Delivery Date).`);
        setActiveSubTab('details');
        return;
      }
      if (!Number.isFinite(lineDisc) || lineDisc < 0 || lineDisc > 100) {
        setFormError(`Row ${i + 1} (${mat.sku}): Discount % must be between 0 and 100.`);
        setActiveSubTab('details');
        return;
      }
      if (!Number.isFinite(gst) || gst < 0 || gst > 100) {
        setFormError(`Row ${i + 1} (${mat.sku}): Enter a valid GST % (0–100).`);
        setActiveSubTab('details');
        return;
      }

      const lt = taxSummary.lineTaxes[i];
      const fallbackTaxable = Number((qty * price * (1 - lineDisc / 100)).toFixed(2));
      parsedItems.push({
        materialId: mat.id,
        orderedQty: Number(qty.toFixed(2)),
        unitPrice: Number(price.toFixed(2)),
        dueDate: due,
        hsnCode: hsn,
        discountPercent: Number(lineDisc.toFixed(2)),
        gstRate: Number(gst.toFixed(2)),
        taxableAmount: lt?.taxableAmount ?? fallbackTaxable,
        cgstRate: lt?.cgstRate ?? 0,
        cgstAmount: lt?.cgstAmount ?? 0,
        sgstRate: lt?.sgstRate ?? 0,
        sgstAmount: lt?.sgstAmount ?? 0,
        igstRate: lt?.igstRate ?? 0,
        igstAmount: lt?.igstAmount ?? 0,
        totalTaxAmount: lt?.totalTaxAmount ?? 0,
        grandTotal: lt?.grandTotal ?? fallbackTaxable,
      });
    }

    // Build delivery schedule rows (custom if entered, else auto-generated from PO lines)
    const parsedSchedule: PoDeliveryScheduleLine[] = [];
    const filledCustomSchedule = scheduleRows.filter(
      (r) => r.itemCode.trim() || r.itemName.trim() || r.scheduledQty.trim()
    );
    if (filledCustomSchedule.length > 0) {
      for (let i = 0; i < filledCustomSchedule.length; i += 1) {
        const s = filledCustomSchedule[i];
        const qty = Number(s.scheduledQty);
        if (!s.itemCode.trim() || !s.itemName.trim()) {
          setFormError(`Delivery Schedule Row ${i + 1}: Select or enter Item Code & Item Name.`);
          setActiveSubTab('schedule');
          return;
        }
        if (!s.deliveryDate) {
          setFormError(`Delivery Schedule Row ${i + 1}: Select a Delivery Date.`);
          setActiveSubTab('schedule');
          return;
        }
        if (!Number.isFinite(qty) || qty <= 0) {
          setFormError(`Delivery Schedule Row ${i + 1}: Enter a valid Scheduled Quantity.`);
          setActiveSubTab('schedule');
          return;
        }
        const linkedMat = s.materialId ? matById.get(s.materialId) : undefined;
        parsedSchedule.push({
          id: s.id,
          itemCode: s.itemCode.trim(),
          itemName: s.itemName.trim(),
          deliveryDate: s.deliveryDate,
          scheduledQty: Number(qty.toFixed(2)),
          unit: linkedMat?.unit,
        });
      }
    } else {
      parsedItems.forEach((it, idx) => {
        const mat = matById.get(it.materialId);
        if (!mat) return;
        parsedSchedule.push({
          id: `auto-sch-${Date.now()}-${idx}`,
          itemCode: mat.sku,
          itemName: mat.name,
          deliveryDate: it.dueDate,
          scheduledQty: it.orderedQty,
          unit: mat.unit,
        });
      });
    }

    // Auto-save/update supplier profile if user entered address details
    if (supplierAddress.trim()) {
      onSaveSupplierProfile({
        id: editingProfileId || matchedSupplierProfile?.id,
        supplierName: supplier.trim(),
        addressName: supplierAddressName.trim() || `${supplier.trim()}-Billing-1`,
        address: supplierAddress.trim(),
        phone: supplierPhone.trim(),
        gstin: supplierGstin.trim().toUpperCase(),
        gstCategory: supplierGstCategory,
        stateNameAndCode: supplierState.trim(),
      });
    }

    const resolvedExpectedDate = expectedDate || parsedItems[0]?.dueDate || orderDate;
    const savedPoNum = poNumber.trim().toUpperCase();

    const payload: CreatePoPayload = {
      poNumber: savedPoNum,
      referenceNo: referenceNo.trim() || savedPoNum,
      supplier: supplier.trim(),
      orderDate,
      expectedDate: resolvedExpectedDate,
      paymentTerms: paymentTerms.trim(),
      dispatchedThrough: dispatchedThrough.trim(),
      destination: destination.trim(),
      termsOfDelivery: termsOfDelivery.trim(),
      remarks: remarks.trim(),
      taxTemplate,
      discountPercent: taxSummary.discountPercent,
      discountAmount: taxSummary.discountAmount,
      taxableTotal: taxSummary.taxableTotal,
      totalCgst: taxSummary.totalCgst,
      totalSgst: taxSummary.totalSgst,
      totalIgst: taxSummary.totalIgst,
      totalTaxAmount: taxSummary.totalTax,
      grandTotal: taxSummary.grandTotal,
      roundingAdjustment: taxSummary.roundingAdjustment,
      roundedTotal: taxSummary.roundedTotal,
      amountInWords: taxSummary.amountInWords,
      supplierAddressName: supplierAddressName.trim() || supplier.trim(),
      supplierAddress: supplierAddress.trim(),
      supplierPhone: supplierPhone.trim(),
      supplierGstin: supplierGstin.trim().toUpperCase(),
      supplierGstCategory,
      supplierState: supplierState.trim(),
      companyName: companyName.trim() || DEFAULT_COMPANY_ADDRESS.companyName || 'Your Company',
      companyAddressName: companyAddressName.trim() || DEFAULT_COMPANY_ADDRESS.addressName,
      companyAddress: companyAddress.trim() || DEFAULT_COMPANY_ADDRESS.address,
      companyPhone: companyPhone.trim(),
      companyEmail: companyEmail.trim(),
      companyGstin: companyGstin.trim().toUpperCase(),
      companyState: companyState.trim(),
      companyCin: companyCin.trim().toUpperCase(),
      companyPan: companyPan.trim().toUpperCase(),
      deliverySchedule: parsedSchedule,
      items: parsedItems,
      syncMasterUnitPrice,
    };

    if (isEditMode && editingPo && onUpdatePo) {
      const res = onUpdatePo(editingPo.id, payload);
      if (!res.ok || !res.updatedPo) {
        setFormError(res.error || 'Unable to update Purchase Order.');
        return;
      }
      if (res.updatedPo.approvalStatus !== 'PENDING_ADMIN') {
        void downloadPurchaseOrderPdf(res.updatedPo);
      }
      onPoSaved(res.updatedPo);
      return;
    }

    const res = onCreatePo(payload);

    if (!res.ok || !res.createdPo) {
      setFormError(res.error || 'Unable to save Purchase Order.');
      return;
    }

    // PDF is generated only after Admin approves the PO
    onPoSaved(res.createdPo);
  };

  const filteredSupplierProfiles = useMemo(() => {
    const q = supplierSearch.trim().toLowerCase();
    if (!q) return supplierProfiles;
    return supplierProfiles.filter(
      (p) =>
        p.supplierName.toLowerCase().includes(q) ||
        p.gstin.toLowerCase().includes(q) ||
        p.stateNameAndCode.toLowerCase().includes(q) ||
        p.address.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q)
    );
  }, [supplierProfiles, supplierSearch]);

  const gstinValid = isValidGstinFormat(supplierGstin);
  const canShortCloseEditingPo = Boolean(
    isEditMode &&
      editingPo &&
      editingPo.items.some((it) => it.receivedQty > 0 && it.orderedQty > it.receivedQty)
  );
  const totalReceivedOnEditingPo = editingPo
    ? editingPo.items.reduce((s, it) => s + (it.receivedQty || 0), 0)
    : 0;

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {/* Top Action & Sub-Tab Header */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>PO Register</span>
            </button>
            <h2 className="text-sm font-semibold text-slate-900 truncate">
              {isEditMode ? 'ME22N · Edit Purchase Order' : 'ME21N · Create Purchase Order'}
            </h2>
            {poNumber.trim() && (
              <span className="font-mono text-xs font-semibold text-red-700">
                {poNumber.trim().toUpperCase()}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="hidden sm:inline font-mono text-xs font-semibold text-slate-900 tabular-nums">
              {formatCurrencyINR(taxSummary.roundedTotal)}
            </span>
            {canShortCloseEditingPo && onShortClosePo && (
              <button
                type="button"
                onClick={() => {
                  setShortCloseNote('');
                  setIsShortCloseConfirmOpen(true);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-md whitespace-nowrap"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Close PO at Recd Qty</span>
              </button>
            )}
            {isEditMode && editingPo && onDeletePo && (
              <button
                type="button"
                onClick={() => setIsDeleteConfirmOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete PO</span>
              </button>
            )}
            {!isEditMode && (
              <button
                type="button"
                onClick={handleClearAll}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md whitespace-nowrap"
              >
                Clear
              </button>
            )}
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md whitespace-nowrap"
            >
              {isEditMode && editingPo?.approvalStatus !== 'PENDING_ADMIN' ? (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>Update PO &amp; Generate PDF</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {isEditMode ? 'Update PO (Awaiting Admin)' : 'Submit PO for Admin Approval'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Sub-Tabs mirroring VA01 + Delivery Schedule Addendum */}
        <div className="px-4 bg-slate-50 border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
          {(
            [
              { id: 'details', label: 'Details & GST', icon: FileText },
              {
                id: 'schedule',
                label:
                  scheduleRows.length > 0
                    ? `Delivery Schedule (${scheduleRows.length})`
                    : 'Delivery Schedule',
                icon: CalendarClock,
              },
              {
                id: 'address',
                label: supplierAddress.trim() ? 'Address & Contact ✓' : 'Address & Contact',
                icon: MapPin,
              },
              {
                id: 'suppliers',
                label: `Saved Suppliers (${supplierProfiles.length})`,
                icon: Users,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveSubTab(tab.id);
                  if (tab.id === 'schedule' && scheduleRows.length === 0) {
                    handleAutoFillSchedule(true);
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-red-700 text-red-800 bg-white'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {canShortCloseEditingPo && editingPo && (
          <div className="mx-4 mt-3 px-3 py-2 bg-amber-50 border border-amber-200 rounded text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong>Partial Delivery Received:</strong> You can edit quantities (cannot be less than 101 received qty), or click{' '}
              <strong>Close PO at Recd Qty</strong> to short-close pending quantities and adjust PO ordered qty to arrived qty.
            </div>
          </div>
        )}

        {formError && (
          <div className="mx-4 mt-3 px-3 py-2 bg-red-50 border border-red-200 rounded text-xs text-red-800">
            {formError}
          </div>
        )}
        {addressNotice && (
          <div className="mx-4 mt-3 px-3 py-2 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-900 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              {addressNotice}
            </span>
            <button
              type="button"
              onClick={() => setAddressNotice(null)}
              className="text-[11px] text-emerald-800 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* TAB 1: DETAILS & GST */}
        {activeSubTab === 'details' && (
          <div className="p-4 space-y-4">
            {/* Compact 4-Column PO Header */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Voucher / PO # <span className="text-red-600">*</span>
                </label>
                <SuggestionInput
                  value={poNumber}
                  onChange={setPoNumber}
                  suggestions={[nextPoHint]}
                  placeholder={nextPoHint}
                  mono
                  required
                  ariaLabel="Voucher or PO Number"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-medium text-slate-600">
                    Supplier (Bill from) <span className="text-red-600">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('address')}
                    className="text-[11px] font-medium text-red-700 hover:underline whitespace-nowrap"
                  >
                    {supplierAddress.trim() ? 'Edit Address' : '+ Add Address'}
                  </button>
                </div>
                <SuggestionInput
                  value={supplier}
                  onChange={(val) => {
                    setSupplier(val);
                    setFormError(null);
                  }}
                  suggestions={supplierSuggestions}
                  onSelectOption={(opt) => {
                    const prof = supplierProfiles.find(
                      (p) => p.supplierName.toLowerCase() === opt.value.toLowerCase()
                    );
                    if (prof) applySupplierProfile(prof);
                  }}
                  placeholder="Type supplier name"
                  required
                  ariaLabel="Supplier Name"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  PO Date (Dated) <span className="text-red-600">*</span>
                </label>
                <input
                  type="date"
                  value={orderDate}
                  onChange={(e) => setOrderDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                  required
                />
                {orderDate && orderDate < retentionCutoffIso && (
                  <p className="mt-1 text-[10px] text-amber-700 leading-tight">
                    Older than {poRetentionMonths} months (cutoff {retentionCutoffIso}) — subject to
                    auto-delete for cloud space.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Due / Delivery Date
                </label>
                <input
                  type="date"
                  value={expectedDate}
                  onChange={(e) => {
                    const nextDate = e.target.value;
                    setExpectedDate(nextDate);
                    if (nextDate) {
                      setLines((prev) =>
                        prev.map((l) => (l.dueDate ? l : { ...l, dueDate: nextDate }))
                      );
                    }
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Reference No. &amp; Date
                </label>
                <input
                  type="text"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder={poNumber.trim() || nextPoHint}
                  autoComplete="off"
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Mode/Terms of Payment
                </label>
                <SuggestionInput
                  value={paymentTerms}
                  onChange={setPaymentTerms}
                  suggestions={PAYMENT_TERM_SUGGESTIONS}
                  placeholder="e.g., 30 Days Credit"
                  ariaLabel="Mode or Terms of Payment"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Dispatched through
                </label>
                <SuggestionInput
                  value={dispatchedThrough}
                  onChange={setDispatchedThrough}
                  suggestions={DISPATCH_SUGGESTIONS}
                  placeholder="e.g., Road Transport"
                  ariaLabel="Dispatched through"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Destination
                </label>
                <SuggestionInput
                  value={destination}
                  onChange={setDestination}
                  suggestions={DESTINATION_SUGGESTIONS}
                  placeholder="e.g., Attibele, Bangalore"
                  ariaLabel="Destination"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Terms of Delivery
                </label>
                <SuggestionInput
                  value={termsOfDelivery}
                  onChange={setTermsOfDelivery}
                  suggestions={DELIVERY_TERM_SUGGESTIONS}
                  placeholder="e.g., F.O.R. Bangalore Plant"
                  ariaLabel="Terms of Delivery"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Remarks (Optional)
                </label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Material specification / inspection notes"
                  autoComplete="off"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                />
              </div>
            </div>

            {/* Compact Supplier Address & GSTIN Summary Strip */}
            {(supplierAddress.trim() || supplierGstin.trim() || supplierState.trim()) && (
              <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-md flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700">
                  <span>
                    <strong className="text-slate-500 font-medium">GSTIN:</strong>{' '}
                    <span className="font-mono font-semibold text-slate-900">
                      {supplierGstin || 'Unregistered'}
                    </span>
                  </span>
                  <span>
                    <strong className="text-slate-500 font-medium">State:</strong>{' '}
                    <span className="font-mono text-slate-900">{supplierState || '—'}</span>
                  </span>
                  {supplierPhone && (
                    <span>
                      <strong className="text-slate-500 font-medium">Phone:</strong>{' '}
                      <span className="font-mono text-slate-900">{supplierPhone}</span>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('address')}
                  className="text-[11px] font-medium text-red-700 hover:underline whitespace-nowrap"
                >
                  Open Address &amp; Contact
                </button>
              </div>
            )}

            {/* ITEMS TABLE with HSN, Due on, Qty, Rate, Disc %, GST % */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                  ITEMS ({lines.length})
                </span>
                <button
                  type="button"
                  onClick={() => setLines((prev) => [...prev, createEmptyPoLine()])}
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
                      <th className="py-2 px-2 w-8 text-center">#</th>
                      <th className="py-2 px-2 min-w-[140px] whitespace-nowrap">Item Code</th>
                      <th className="py-2 px-2 min-w-[200px] whitespace-nowrap">Item Description</th>
                      <th className="py-2 px-2 min-w-[108px] whitespace-nowrap">HSN / SAC</th>
                      <th className="py-2 px-2 min-w-[132px] whitespace-nowrap">Due on</th>
                      <th className="py-2 px-2 min-w-[86px] text-right whitespace-nowrap">Quantity</th>
                      <th className="py-2 px-2 min-w-[92px] text-right whitespace-nowrap">Rate (₹)</th>
                      <th className="py-2 px-2 min-w-[72px] text-right whitespace-nowrap">Disc. %</th>
                      <th className="py-2 px-2 min-w-[82px] text-right whitespace-nowrap">GST %</th>
                      <th className="py-2 px-2 min-w-[100px] text-right whitespace-nowrap">Amount (₹)</th>
                      <th className="py-2 px-1.5 w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {lines.map((line, index) => {
                      const mat = matById.get(line.materialId);
                      const qty = Number(line.orderedQty);
                      const rate =
                        line.unitPrice.trim() !== '' ? Number(line.unitPrice) : mat?.unitPrice || 0;
                      const discPct =
                        line.discountPercent.trim() !== '' ? Number(line.discountPercent) : 0;
                      const safeDisc =
                        Number.isFinite(discPct) && discPct > 0 ? Math.min(100, discPct) : 0;
                      const amt =
                        Number.isFinite(qty) && qty > 0 && Number.isFinite(rate) && rate >= 0
                          ? qty * rate * (1 - safeDisc / 100)
                          : 0;

                      const hsnOptions: SuggestionOption[] = [
                        ...(mat?.hsnCode
                          ? [
                              {
                                value: mat.hsnCode,
                                label: mat.hsnCode,
                                meta: `SKU Master (${mat.sku})`,
                              },
                            ]
                          : []),
                        ...COMMON_PO_HSN.filter((h) => h.value !== mat?.hsnCode),
                      ];

                      const gstOptions: SuggestionOption[] = [
                        ...(typeof mat?.gstRate === 'number'
                          ? [
                              {
                                value: String(mat.gstRate),
                                label: `${mat.gstRate}%`,
                                meta: `SKU Master (${mat.sku})`,
                              },
                            ]
                          : []),
                        ...GST_RATE_SUGGESTIONS.filter(
                          (g) => g !== (typeof mat?.gstRate === 'number' ? String(mat.gstRate) : '')
                        ).map((g) => ({ value: g, label: `${g}%` })),
                      ];

                      const supKey = supplier.trim().toLowerCase();
                      const supLastPrice =
                        mat && supKey
                          ? poPriceHistoryByMatId.bySupplierMap.get(`${mat.id}::${supKey}`)
                          : undefined;
                      const overallLastPrice = mat
                        ? poPriceHistoryByMatId.overallMap.get(mat.id)
                        : undefined;
                      const notedPoInfo = supLastPrice || overallLastPrice;
                      const baselinePrice = notedPoInfo ? notedPoInfo.price : mat?.unitPrice || 0;
                      const enteredRate =
                        line.unitPrice.trim() !== '' ? Number(line.unitPrice) : null;
                      const rateUpdatedFromBaseline =
                        mat &&
                        enteredRate !== null &&
                        Number.isFinite(enteredRate) &&
                        Math.abs(enteredRate - baselinePrice) > 0.001;

                      return (
                        <tr key={line.id} className="bg-white align-top">
                          <td className="py-2 px-2 text-center font-mono text-slate-500 tabular-nums">
                            {index + 1}
                          </td>
                          <td className="py-1.5 px-2">
                            <MaterialSearchSelect
                              materials={materials}
                              value={line.materialId}
                              onChange={(id) => handleSelectMaterialForLine(line.id, id)}
                              field="sku"
                              compact
                              label={`Row ${index + 1} Item Code`}
                              placeholder="Enter item code"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <MaterialSearchSelect
                              materials={materials}
                              value={line.materialId}
                              onChange={(id) => handleSelectMaterialForLine(line.id, id)}
                              field="name"
                              compact
                              label={`Row ${index + 1} Item Description`}
                              placeholder="Enter item description"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <SuggestionInput
                              value={line.hsnCode}
                              onChange={(val) => handleLineChange(line.id, { hsnCode: val })}
                              suggestions={hsnOptions}
                              placeholder={mat?.hsnCode || '39269099'}
                              mono
                              ariaLabel={`Row ${index + 1} HSN`}
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="date"
                              value={line.dueDate}
                              onChange={(e) =>
                                handleLineChange(line.id, { dueDate: e.target.value })
                              }
                              className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="number"
                              min={
                                isEditMode && typeof line.receivedQty === 'number' && line.receivedQty > 0
                                  ? line.receivedQty
                                  : 0.01
                              }
                              step="0.01"
                              value={line.orderedQty}
                              onChange={(e) =>
                                handleLineChange(line.id, { orderedQty: e.target.value })
                              }
                              placeholder={mat ? mat.unit : 'Qty'}
                              className="w-full px-2 py-1 text-xs font-mono text-right border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-red-600"
                            />
                            {isEditMode && typeof line.receivedQty === 'number' && line.receivedQty > 0 && (
                              <div className="text-[10px] font-mono text-emerald-700 text-right mt-0.5 tabular-nums">
                                Recd: {formatNumber(line.receivedQty)}
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={line.unitPrice}
                              onChange={(e) =>
                                handleLineChange(line.id, { unitPrice: e.target.value })
                              }
                              placeholder={
                                notedPoInfo
                                  ? `${notedPoInfo.price}`
                                  : mat
                                    ? `${mat.unitPrice}`
                                    : 'Rate'
                              }
                              className="w-full px-2 py-1 text-xs font-mono text-right border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-red-600"
                            />
                            {notedPoInfo && (
                              <div
                                className="text-[10px] font-mono text-red-700 text-right mt-0.5 whitespace-nowrap"
                                title={`Noted from ${notedPoInfo.poNumber}${
                                  notedPoInfo.orderDate ? ` on ${notedPoInfo.orderDate}` : ''
                                }${notedPoInfo.supplier ? ` (${notedPoInfo.supplier})` : ''}`}
                              >
                                Last PO: {formatCurrencyINR(notedPoInfo.price)}
                              </div>
                            )}
                            {rateUpdatedFromBaseline && (
                              <div className="text-[10px] font-mono text-emerald-700 text-right mt-0.5 whitespace-nowrap">
                                Noted for next PO
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.1"
                              value={line.discountPercent}
                              onChange={(e) =>
                                handleLineChange(line.id, { discountPercent: e.target.value })
                              }
                              placeholder="0"
                              className="w-full px-2 py-1 text-xs font-mono text-right border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-red-600"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <SuggestionInput
                              value={line.gstRate}
                              onChange={(val) => handleLineChange(line.id, { gstRate: val })}
                              suggestions={gstOptions}
                              placeholder={
                                typeof mat?.gstRate === 'number' ? `${mat.gstRate}%` : '18%'
                              }
                              mono
                              ariaLabel={`Row ${index + 1} GST Rate`}
                            />
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {amt > 0 ? formatCurrencyINR(amt) : '—'}
                          </td>
                          <td className="py-1.5 px-1.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                lines.length > 1 &&
                                !(line.receivedQty && line.receivedQty > 0) &&
                                setLines((prev) => prev.filter((l) => l.id !== line.id))
                              }
                              disabled={lines.length <= 1 || Boolean(line.receivedQty && line.receivedQty > 0)}
                              className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-30"
                              aria-label="Remove row"
                              title={
                                line.receivedQty && line.receivedQty > 0
                                  ? 'Cannot remove line with 101 receipts; use Short-Close PO instead'
                                  : 'Remove row'
                              }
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

              {/* Total Qty & Net Total Strip */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-md flex items-center justify-between text-xs">
                  <span className="text-slate-500">Total Quantity</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatNumber(taxSummary.totalQty)}
                  </span>
                </div>
                <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-md flex items-center justify-between text-xs">
                  <span className="text-slate-500">Subtotal (INR)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatCurrencyINR(taxSummary.netTotal)}
                  </span>
                </div>
              </div>
            </div>

            {/* TAXES SECTION (Input GST) */}
            <div className="pt-3 border-t border-slate-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                  Taxes &amp; Charges (Input GST)
                </span>
                <div className="flex items-center gap-2">
                  <label className="text-[11px] text-slate-600 whitespace-nowrap">
                    Tax Template:
                  </label>
                  <select
                    value={taxTemplate}
                    onChange={(e) => setTaxTemplate(e.target.value as GstTaxTemplate)}
                    className="px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-red-600"
                  >
                    <option value="IN_STATE">Input GST In-state (SGST + CGST)</option>
                    <option value="OUT_STATE">Input GST Out-of-state (IGST)</option>
                    <option value="ZERO_RATED">Import / Zero-Rated (0%)</option>
                  </select>
                </div>
              </div>

              <div className="border border-slate-200 rounded-md overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                      <th className="py-1.5 px-2.5 w-10">No.</th>
                      <th className="py-1.5 px-2.5">Type</th>
                      <th className="py-1.5 px-2.5">Account Head</th>
                      <th className="py-1.5 px-2.5 text-right">Tax Rate</th>
                      <th className="py-1.5 px-2.5 text-right">Amount (INR)</th>
                      <th className="py-1.5 px-2.5 text-right">Total (INR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                    {taxSummary.taxChargeRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-3 px-3 text-center font-sans text-slate-500">
                          Zero-Rated / Import — 0% GST applicable
                        </td>
                      </tr>
                    ) : (
                      taxSummary.taxChargeRows.map((row) => (
                        <tr key={row.no}>
                          <td className="py-1.5 px-2.5 text-slate-500">{row.no}</td>
                          <td className="py-1.5 px-2.5 font-sans text-slate-700">{row.type}</td>
                          <td className="py-1.5 px-2.5 font-sans font-medium text-slate-900">
                            {row.accountHead}
                          </td>
                          <td className="py-1.5 px-2.5 text-right text-slate-700">
                            {row.rate.toFixed(3)}%
                          </td>
                          <td className="py-1.5 px-2.5 text-right text-slate-900">
                            {formatCurrencyINR(row.amount)}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-semibold text-slate-900">
                            {formatCurrencyINR(row.cumulativeTotal)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* ADDITIONAL DISCOUNT & GRAND TOTALS */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Additional Discount &amp; Rounding
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      Discount (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      value={discountPercent}
                      onChange={(e) => setDiscountPercent(e.target.value)}
                      placeholder="0"
                      className="w-full px-2.5 py-1 text-xs font-mono text-right bg-white border border-slate-300 rounded tabular-nums focus:outline-none focus:border-red-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      Discount Amount (INR)
                    </label>
                    <div className="px-2.5 py-1 text-xs font-mono text-right bg-white border border-slate-200 rounded tabular-nums text-slate-700">
                      {formatCurrencyINR(taxSummary.discountAmount)}
                    </div>
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={disableRoundedTotal}
                      onChange={(e) => setDisableRoundedTotal(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>Disable Rounded Total</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncMasterUnitPrice}
                      onChange={(e) => setSyncMasterUnitPrice(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>Also sync updated PO rates to Inventory Master Rate</span>
                  </label>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Total Taxes and Charges (INR)</span>
                  <span className="font-mono font-medium text-slate-900 tabular-nums">
                    {formatCurrencyINR(taxSummary.totalTax)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Grand Total (INR)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatCurrencyINR(taxSummary.grandTotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Rounding Adjustment (INR)</span>
                  <span className="font-mono text-slate-700 tabular-nums">
                    {formatCurrencyINR(taxSummary.roundingAdjustment)}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1.5 border-t border-slate-200">
                  <span className="font-semibold text-slate-900">Rounded Total (INR)</span>
                  <span className="font-mono text-sm font-bold text-red-800 tabular-nums">
                    {formatCurrencyINR(taxSummary.roundedTotal)}
                  </span>
                </div>
                <div className="pt-1 text-[11px] text-slate-600">
                  <span className="text-slate-500">Amount Chargeable (in words): </span>
                  <span className="font-medium text-slate-800">
                    Indian Rupees {taxSummary.amountInWords}
                  </span>
                </div>
              </div>
            </div>

            {/* HSN / SAC GST BREAKUP TABLE */}
            {taxSummary.hsnBreakup.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-slate-200">
                <span className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                  GST Breakup (HSN / SAC)
                </span>
                <div className="border border-slate-200 rounded-md overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                        <th className="py-1.5 px-2.5">HSN / SAC</th>
                        <th className="py-1.5 px-2.5 text-right">Taxable Amount</th>
                        {taxTemplate === 'OUT_STATE' ? (
                          <th className="py-1.5 px-2.5 text-right">IGST</th>
                        ) : (
                          <>
                            <th className="py-1.5 px-2.5 text-right">CGST</th>
                            <th className="py-1.5 px-2.5 text-right">SGST</th>
                          </>
                        )}
                        <th className="py-1.5 px-2.5 text-right">Total Tax</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                      {taxSummary.hsnBreakup.map((row, idx) => (
                        <tr key={`${row.hsnCode}-${idx}`}>
                          <td className="py-1.5 px-2.5 font-semibold text-slate-900">
                            {row.hsnCode}
                          </td>
                          <td className="py-1.5 px-2.5 text-right text-slate-900">
                            {formatCurrencyINR(row.taxableAmount)}
                          </td>
                          {taxTemplate === 'OUT_STATE' ? (
                            <td className="py-1.5 px-2.5 text-right text-slate-800">
                              ({row.igstRate}%) {formatCurrencyINR(row.igstAmount)}
                            </td>
                          ) : (
                            <>
                              <td className="py-1.5 px-2.5 text-right text-slate-800">
                                ({row.cgstRate}%) {formatCurrencyINR(row.cgstAmount)}
                              </td>
                              <td className="py-1.5 px-2.5 text-right text-slate-800">
                                ({row.sgstRate}%) {formatCurrencyINR(row.sgstAmount)}
                              </td>
                            </>
                          )}
                          <td className="py-1.5 px-2.5 text-right font-semibold text-slate-900">
                            {formatCurrencyINR(row.totalTax)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: DELIVERY SCHEDULE ADDENDUM (PDF PAGE 2) */}
        {activeSubTab === 'schedule' && (
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <div className="text-xs text-slate-700 font-medium">
                Page 2 · Delivery Schedule Addendum — enter partial qty on a day and the next row auto-calculates the remaining qty
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAutoFillSchedule(false)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-800 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Auto-Fill from PO Items</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddScheduleRow()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-md whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Schedule Row</span>
                </button>
              </div>
            </div>

            {scheduleAllocationByMat.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {scheduleAllocationByMat.map((alloc) => {
                  const balanced = Math.abs(alloc.remainingQty) <= 0.005;
                  const over = alloc.remainingQty < -0.005;
                  return (
                    <div
                      key={alloc.materialId}
                      className={`px-2.5 py-1.5 rounded-md border text-[11px] flex items-center gap-2 ${
                        balanced
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : over
                            ? 'bg-red-50 border-red-200 text-red-900'
                            : 'bg-amber-50 border-amber-200 text-amber-900'
                      }`}
                    >
                      <span className="font-mono font-semibold">{alloc.sku}</span>
                      <span className="font-mono tabular-nums">
                        PO: {formatNumber(alloc.orderedQty)} · Sched: {formatNumber(alloc.scheduledQty)} ·{' '}
                        {balanced
                          ? 'Balanced ✓'
                          : over
                            ? `Over by ${formatNumber(Math.abs(alloc.remainingQty))}`
                            : `Remaining: ${formatNumber(alloc.remainingQty)} ${alloc.unit}`}
                      </span>
                      {alloc.remainingQty > 0.005 && (
                        <button
                          type="button"
                          onClick={() => handleAddScheduleRow(alloc.materialId)}
                          className="px-1.5 py-0.5 text-[10px] font-semibold bg-white border border-amber-300 hover:bg-amber-100 rounded text-amber-900"
                        >
                          + Split Day
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {scheduleRows.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-md">
                No split schedule rows added. On save, Page 2 will auto-populate from your PO items, or click <strong>Auto-Fill from PO Items</strong> to split dates.
              </div>
            ) : (
              <div className="border border-slate-200 rounded-md overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                      <th className="py-2 px-2 w-8 text-center">#</th>
                      <th className="py-2 px-2 min-w-[160px]">Item Code</th>
                      <th className="py-2 px-2 min-w-[230px]">Item Description</th>
                      <th className="py-2 px-2 min-w-[136px]">Delivery Date</th>
                      <th className="py-2 px-2 min-w-[130px] text-right">Scheduled Qty</th>
                      <th className="py-2 px-1.5 w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {scheduleRows.map((row, idx) => {
                      const handleSelectScheduleMaterial = (id: string) => {
                        const mat = matById.get(id);
                        const poInfo = orderedSummaryByMatId.get(id);
                        setScheduleRows((prev) => {
                          let otherScheduled = 0;
                          let latestDate = '';
                          prev.forEach((other) => {
                            if (other.id === row.id) return;
                            const otherMatId =
                              other.materialId ||
                              (other.itemCode
                                ? matBySku.get(other.itemCode.trim().toUpperCase())?.id
                                : undefined);
                            if (otherMatId === id) {
                              const q = Number(other.scheduledQty);
                              if (Number.isFinite(q) && q > 0) otherScheduled += q;
                              if (other.deliveryDate > latestDate) latestDate = other.deliveryDate;
                            }
                          });
                          const remaining = poInfo
                            ? Math.max(0, Number((poInfo.orderedQty - otherScheduled).toFixed(2)))
                            : 0;
                          const suggestedDate = latestDate
                            ? addDaysIso(latestDate, 1)
                            : poInfo?.dueDate || expectedDate || orderDate;
                          return prev.map((r) =>
                            r.id === row.id
                              ? {
                                  ...r,
                                  materialId: id,
                                  itemCode: mat?.sku || '',
                                  itemName: mat?.name || '',
                                  deliveryDate: r.deliveryDate || suggestedDate,
                                  scheduledQty:
                                    r.scheduledQty.trim() !== ''
                                      ? r.scheduledQty
                                      : remaining > 0
                                        ? String(remaining)
                                        : poInfo && poInfo.orderedQty > 0
                                          ? String(poInfo.orderedQty)
                                          : '',
                                }
                              : r
                          );
                        });
                      };

                      return (
                        <tr key={row.id} className="bg-white align-top">
                          <td className="py-2 px-2 text-center font-mono text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="py-1.5 px-2">
                            <MaterialSearchSelect
                              materials={materials}
                              value={row.materialId}
                              onChange={handleSelectScheduleMaterial}
                              field="sku"
                              compact
                              label={`Schedule Row ${idx + 1} Item Code`}
                              placeholder="Enter item code"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <MaterialSearchSelect
                              materials={materials}
                              value={row.materialId}
                              onChange={handleSelectScheduleMaterial}
                              field="name"
                              compact
                              label={`Schedule Row ${idx + 1} Item Description`}
                              placeholder="Enter item description"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="date"
                              value={row.deliveryDate}
                              onChange={(e) =>
                                setScheduleRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id ? { ...r, deliveryDate: e.target.value } : r
                                  )
                                )
                              }
                              className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={row.scheduledQty}
                              onChange={(e) => handleScheduleQtyChange(row.id, e.target.value)}
                              placeholder="Qty"
                              className="w-full px-2 py-1 text-xs font-mono text-right border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-red-600"
                            />
                          </td>
                          <td className="py-1.5 px-1.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setScheduleRows((prev) => prev.filter((r) => r.id !== row.id))
                              }
                              className="p-1 text-slate-400 hover:text-red-600"
                              aria-label="Remove schedule row"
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
            )}
          </div>
        )}

        {/* TAB 3: ADDRESS & CONTACT (Supplier Bill From + Company Invoice To) */}
        {activeSubTab === 'address' && (
          <div className="p-4 space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 pb-3 border-b border-slate-200 items-end">
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Supplier Name <span className="text-red-600">*</span>
                </label>
                <SuggestionInput
                  value={supplier}
                  onChange={setSupplier}
                  suggestions={supplierSuggestions}
                  onSelectOption={(opt) => {
                    const prof = supplierProfiles.find(
                      (p) => p.supplierName.toLowerCase() === opt.value.toLowerCase()
                    );
                    if (prof) applySupplierProfile(prof);
                  }}
                  placeholder="Type supplier name or pick saved profile"
                  ariaLabel="Supplier Name for Address"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleSaveSupplierAddressClick}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Supplier Address</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* SUPPLIER (BILL FROM) */}
              <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <span className="text-xs font-semibold text-slate-900">
                    Supplier (Bill from)
                  </span>
                  {supplierGstin.trim() && (
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        gstinValid ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {gstinValid ? 'Valid GSTIN' : 'Check 15-char GSTIN'}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Address Label
                    </label>
                    <input
                      type="text"
                      value={supplierAddressName}
                      onChange={(e) => setSupplierAddressName(e.target.value)}
                      placeholder="e.g., Sample Supplier - Main Site"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Phone
                    </label>
                    <input
                      type="text"
                      value={supplierPhone}
                      onChange={(e) => setSupplierPhone(e.target.value)}
                      placeholder="Enter supplier phone"
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Supplier Address
                  </label>
                  <textarea
                    rows={4}
                    value={supplierAddress}
                    onChange={(e) => setSupplierAddress(e.target.value)}
                    placeholder="Survey / Plot No, Industrial Estate, City, State, PIN"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600 resize-y"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Supplier GSTIN / UIN
                    </label>
                    <input
                      type="text"
                      value={supplierGstin}
                      onChange={(e) => handleSupplierGstinChange(e.target.value)}
                      placeholder="Enter GSTIN if registered"
                      maxLength={15}
                      className="w-full px-2.5 py-1.5 text-xs font-mono uppercase border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      GST Category
                    </label>
                    <select
                      value={supplierGstCategory}
                      onChange={(e) => {
                        const cat = e.target.value as GstCategory;
                        setSupplierGstCategory(cat);
                        const compState =
                          detectStateFromGstin(companyGstin) ||
                          companyState ||
                          DEFAULT_COMPANY_ADDRESS.stateCode;
                        setTaxTemplate(resolveTaxTemplateFromSupply(supplierState, compState, cat));
                      }}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-red-600"
                    >
                      {GST_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    State Name &amp; Code
                  </label>
                  <SuggestionInput
                    value={supplierState}
                    onChange={handleSupplierStateChange}
                    suggestions={INDIAN_STATES}
                    placeholder="Type state code or name (e.g. 26-Dadra and Nagar Haveli...)"
                    mono
                    ariaLabel="Supplier State Name and Code"
                  />
                </div>
              </div>

              {/* COMPANY (INVOICE TO) */}
              <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5 bg-slate-50/50">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <div className="flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-slate-600" />
                    <span className="text-xs font-semibold text-slate-900">
                      Company (Invoice To)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCompanyName(DEFAULT_COMPANY_ADDRESS.companyName || 'Your Company');
                      setCompanyAddressName(DEFAULT_COMPANY_ADDRESS.addressName || 'Head Office');
                      setCompanyAddress(DEFAULT_COMPANY_ADDRESS.address || '');
                      setCompanyPhone(DEFAULT_COMPANY_ADDRESS.phone || '');
                      setCompanyEmail(DEFAULT_COMPANY_ADDRESS.email || '');
                      setCompanyGstin(DEFAULT_COMPANY_ADDRESS.gstin || '');
                      setCompanyState(DEFAULT_COMPANY_ADDRESS.stateCode || '');
                      setCompanyCin(DEFAULT_COMPANY_ADDRESS.cin || '');
                      setCompanyPan(DEFAULT_COMPANY_ADDRESS.pan || '');
                    }}
                    className="text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:underline"
                  >
                    Reset Default
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Company Name
                    </label>
                    <input
                      type="text"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Phone No.
                    </label>
                    <input
                      type="text"
                      value={companyPhone}
                      onChange={(e) => setCompanyPhone(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Company Address
                  </label>
                  <textarea
                    rows={3}
                    value={companyAddress}
                    onChange={(e) => setCompanyAddress(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-600 resize-y"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Company GSTIN / UIN
                    </label>
                    <input
                      type="text"
                      value={companyGstin}
                      onChange={(e) => setCompanyGstin(e.target.value.toUpperCase())}
                      maxLength={15}
                      className="w-full px-2.5 py-1.5 text-xs font-mono uppercase bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Company State
                    </label>
                    <SuggestionInput
                      value={companyState}
                      onChange={setCompanyState}
                      suggestions={INDIAN_STATES}
                      mono
                      ariaLabel="Company State"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      CIN
                    </label>
                    <input
                      type="text"
                      value={companyCin}
                      onChange={(e) => setCompanyCin(e.target.value.toUpperCase())}
                      className="w-full px-2.5 py-1.5 text-xs font-mono uppercase bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Company PAN
                    </label>
                    <input
                      type="text"
                      value={companyPan}
                      onChange={(e) => setCompanyPan(e.target.value.toUpperCase())}
                      maxLength={10}
                      className="w-full px-2.5 py-1.5 text-xs font-mono uppercase bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    E-Mail
                  </label>
                  <input
                    type="email"
                    value={companyEmail}
                    onChange={(e) => setCompanyEmail(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: SAVED SUPPLIER ADDRESS DIRECTORY */}
        {activeSubTab === 'suppliers' && (
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={supplierSearch}
                  onChange={(e) => setSupplierSearch(e.target.value)}
                  placeholder="Search supplier, GSTIN, state..."
                  className="pl-8 pr-2.5 py-1.5 text-xs border border-slate-300 rounded-md w-64 focus:outline-none focus:border-red-600"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingProfileId(undefined);
                  setSupplier('');
                  setSupplierAddressName('');
                  setSupplierAddress('');
                  setSupplierPhone('');
                  setSupplierGstin('');
                  setSupplierGstCategory('Registered Regular');
                  setSupplierState('');
                  setActiveSubTab('address');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Supplier Address</span>
              </button>
            </div>

            {filteredSupplierProfiles.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 border border-slate-200 rounded-md">
                No saved supplier profiles match your search.
              </div>
            ) : (
              <div className="border border-slate-200 rounded-md overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                      <th className="py-2 px-3">Supplier</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">GSTIN / Category</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">State</th>
                      <th className="py-2 px-2.5">Address &amp; Phone</th>
                      <th className="py-2 px-3 text-right whitespace-nowrap">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredSupplierProfiles.map((prof) => (
                      <tr key={prof.id} className="hover:bg-slate-50/80 align-top">
                        <td className="py-2 px-3 font-medium text-slate-900 whitespace-nowrap">
                          <div>{prof.supplierName}</div>
                          <div className="text-[11px] text-slate-500 font-normal">
                            {prof.addressName}
                          </div>
                        </td>
                        <td className="py-2 px-2.5 whitespace-nowrap">
                          <div className="font-mono font-semibold text-slate-800">
                            {prof.gstin || '—'}
                          </div>
                          <div className="text-[11px] text-slate-500">{prof.gstCategory}</div>
                        </td>
                        <td className="py-2 px-2.5 font-mono text-slate-700 whitespace-nowrap">
                          {prof.stateNameAndCode || '—'}
                        </td>
                        <td className="py-2 px-2.5 text-[11px] text-slate-600 max-w-[260px] whitespace-pre-line">
                          <div>{prof.address}</div>
                          {prof.phone && (
                            <div className="font-mono text-slate-500 mt-0.5">
                              Ph: {prof.phone}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                applySupplierProfile(prof);
                                setActiveSubTab('details');
                              }}
                              className="px-2 py-1 text-[11px] font-medium text-white bg-red-700 hover:bg-red-800 rounded"
                            >
                              Use in PO
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                applySupplierProfile(prof);
                                setActiveSubTab('address');
                              }}
                              className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteSupplierProfile(prof.id)}
                              className="p-1 text-slate-400 hover:text-red-600"
                              aria-label={`Delete ${prof.supplierName}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Short-Close Confirmation Modal */}
      {isShortCloseConfirmOpen && editingPo && onShortClosePo && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-700" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Short-Close PO · {editingPo.poNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsShortCloseConfirmOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <p className="text-slate-700">
                Adjust PO ordered quantities down to the actual <strong>101 Received Qty</strong>{' '}
                and mark this Purchase Order as <strong>RECEIVED (Short-Closed)</strong>:
              </p>
              <div className="border border-slate-200 rounded overflow-hidden">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-1.5 px-2.5">Material</th>
                      <th className="py-1.5 px-2 text-right">Ordered</th>
                      <th className="py-1.5 px-2 text-right">Arrived (101)</th>
                      <th className="py-1.5 px-2 text-right">Cancelled</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {editingPo.items.map((it, i) => {
                      const cancelled = Math.max(0, Number((it.orderedQty - it.receivedQty).toFixed(2)));
                      return (
                        <tr key={`${it.materialId}-${i}`}>
                          <td className="py-1.5 px-2.5 font-sans">
                            <span className="font-mono font-semibold">{it.sku}</span> · {it.materialName}
                          </td>
                          <td className="py-1.5 px-2 text-right">{formatNumber(it.orderedQty)}</td>
                          <td className="py-1.5 px-2 text-right font-semibold text-emerald-700">
                            {formatNumber(it.receivedQty)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-semibold text-amber-700">
                            -{formatNumber(cancelled)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Short-Close Reason / Remarks (Optional)
                </label>
                <input
                  type="text"
                  value={shortCloseNote}
                  onChange={(e) => setShortCloseNote(e.target.value)}
                  placeholder="e.g., Balance 10 Nos unavailable from supplier; closing PO"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                />
              </div>
            </div>
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsShortCloseConfirmOpen(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const res = onShortClosePo(editingPo.id, { note: shortCloseNote.trim() });
                  setIsShortCloseConfirmOpen(false);
                  if (!res.ok || !res.updatedPo) {
                    setFormError(res.error || 'Unable to short-close Purchase Order.');
                    return;
                  }
                  onPoSaved(res.updatedPo);
                }}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-md"
              >
                Confirm Short-Close PO
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete PO Confirmation Modal */}
      {isDeleteConfirmOpen && editingPo && onDeletePo && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-4 h-4" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Delete Purchase Order · {editingPo.poNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsDeleteConfirmOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2.5 text-xs text-slate-700">
              <p>
                Permanently delete Purchase Order <strong className="font-mono">{editingPo.poNumber}</strong>{' '}
                for <strong>{editingPo.supplier}</strong>?
              </p>
              {totalReceivedOnEditingPo > 0 && (
                <div className="px-3 py-2 bg-amber-50 border border-amber-200 rounded text-amber-900">
                  Note: This PO already has <strong>{formatNumber(totalReceivedOnEditingPo)}</strong>{' '}
                  total qty inwarded via 101 receipts. Deleting the PO removes the Purchase Order record while keeping your store stock and ledger transactions intact.
                </div>
              )}
            </div>
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsDeleteConfirmOpen(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsDeleteConfirmOpen(false);
                  onDeletePo(editingPo.id);
                  onBack();
                }}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md"
              >
                Delete PO
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
};
