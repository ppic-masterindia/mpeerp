import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Copy,
  FileText,
  Layers,
  MapPin,
  Plus,
  Save,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { APPROVED_CUSTOMERS } from '../data/publicSeedData';
import {
  BomItem,
  CustomerProfile,
  GstCategory,
  GstTaxTemplate,
  OrderBomItem,
  RawMaterial,
  SalesOrder,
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
import { suggestPlanDateFromDelivery } from '../utils/orderMetrics';
import { formatCurrencyINR, formatNumber } from '../utils/storage';
import { MaterialSearchSelect } from './MaterialSearchSelect';
import { OrderBomReviewModal } from './OrderBomReviewModal';
import { SuggestionInput, SuggestionOption } from './SuggestionInput';

export interface CreateSalesOrderLineInput {
  materialId: string;
  orderedQty: number;
  deliveryDate: string;
  plannedDate: string;
  unitPrice: number;
  hsnCode: string;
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
  customBom?: OrderBomItem[];
}

export interface CreateSalesOrderPayload {
  soNumber: string;
  customer: string;
  customerPoRef: string;
  orderType: string;
  sourceWarehouse: string;
  orderDate: string;
  remarks: string;
  taxTemplate: GstTaxTemplate;
  discountPercent: number;
  discountAmount: number;
  roundingAdjustment: number;
  roundedTotal: number;
  amountInWords: string;
  billingAddressName: string;
  billingAddress: string;
  billingGstin: string;
  gstCategory: GstCategory;
  placeOfSupply: string;
  shippingAddressName: string;
  shippingAddress: string;
  shippingGstin: string;
  companyAddressName: string;
  companyGstin: string;
  companyAddress: string;
  lines: CreateSalesOrderLineInput[];
}

export interface SaveCustomerProfilePayload {
  id?: string;
  customerName: string;
  billingAddressName: string;
  billingAddress: string;
  billingGstin: string;
  gstCategory: GstCategory;
  placeOfSupply: string;
  shippingAddressName: string;
  shippingAddress: string;
  shippingGstin?: string;
}

interface Va01SalesOrderWorkspaceProps {
  fgMaterials: RawMaterial[];
  allMaterials: RawMaterial[];
  bomItems: BomItem[];
  salesOrders: SalesOrder[];
  customerProfiles: CustomerProfile[];
  onBack: () => void;
  onCreateSalesOrder: (
    payload: CreateSalesOrderPayload
  ) => { ok: boolean; error?: string; createdPlanNumbers?: string[] };
  onSaveCustomerProfile: (
    payload: SaveCustomerProfilePayload
  ) => { ok: boolean; error?: string; profile?: CustomerProfile };
  onDeleteCustomerProfile: (profileId: string) => void;
  onOrderSaved: (soNumber: string, planNumbers: string[]) => void;
}

interface DraftLine {
  id: string;
  materialId: string;
  hsnCode: string;
  orderedQty: string;
  deliveryDate: string;
  plannedDate: string;
  unitPrice: string;
  gstRate: string;
  customBom?: OrderBomItem[];
}

function createEmptyLine(): DraftLine {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    materialId: '',
    hsnCode: '',
    orderedQty: '',
    deliveryDate: '',
    plannedDate: '',
    unitPrice: '',
    gstRate: '',
  };
}

function suggestNextSoNumber(existing: SalesOrder[]): string {
  const year = new Date().getFullYear();
  let maxSeq = 5000;
  existing.forEach((so) => {
    const match = so.soNumber.match(/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (!Number.isNaN(n) && n > maxSeq) maxSeq = n;
    }
  });
  return `SO-${year}-${maxSeq + 1}`;
}

type Va01SubTab = 'details' | 'address' | 'customers';

const ORDER_TYPE_SUGGESTIONS = ['Sales', 'Export', 'OEM Supply', 'Replacement'];
const WAREHOUSE_SUGGESTIONS = ['Stores - MKPL', 'MPKW · FG Dispatch', 'MPKP · Production'];

export const Va01SalesOrderWorkspace: React.FC<Va01SalesOrderWorkspaceProps> = ({
  fgMaterials,
  allMaterials,
  bomItems,
  salesOrders,
  customerProfiles,
  onBack,
  onCreateSalesOrder,
  onSaveCustomerProfile,
  onDeleteCustomerProfile,
  onOrderSaved,
}) => {
  const fgById = useMemo(() => new Map(fgMaterials.map((m) => [m.id, m])), [fgMaterials]);
  const nextSoHint = useMemo(() => suggestNextSoNumber(salesOrders), [salesOrders]);

  const [activeSubTab, setActiveSubTab] = useState<Va01SubTab>('details');

  // Header state (all text cells start empty)
  const [soNumber, setSoNumber] = useState('');
  const [customer, setCustomer] = useState('');
  const [customerPoRef, setCustomerPoRef] = useState('');
  const [orderType, setOrderType] = useState('');
  const [sourceWarehouse, setSourceWarehouse] = useState('');
  const [orderDate, setOrderDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [headerDeliveryDate, setHeaderDeliveryDate] = useState('');
  const [remarks, setRemarks] = useState('');

  // Line items
  const [lines, setLines] = useState<DraftLine[]>(() => [createEmptyLine()]);
  const [reviewingBomLineId, setReviewingBomLineId] = useState<string | null>(null);

  // Tax & discount state
  const [taxTemplate, setTaxTemplate] = useState<GstTaxTemplate>('IN_STATE');
  const [discountPercent, setDiscountPercent] = useState('');
  const [disableRoundedTotal, setDisableRoundedTotal] = useState(false);

  // Address & Contact state (empty until typed or loaded from saved customer profile)
  const [editingProfileId, setEditingProfileId] = useState<string | undefined>(undefined);
  const [billingAddressName, setBillingAddressName] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [billingGstin, setBillingGstin] = useState('');
  const [gstCategory, setGstCategory] = useState<GstCategory>('Registered Regular');
  const [placeOfSupply, setPlaceOfSupply] = useState('');
  const [shippingAddressName, setShippingAddressName] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [shippingGstin, setShippingGstin] = useState('');

  // Company address (editable)
  const [companyAddressName, setCompanyAddressName] = useState(DEFAULT_COMPANY_ADDRESS.addressName);
  const [companyGstin, setCompanyGstin] = useState(DEFAULT_COMPANY_ADDRESS.gstin);
  const [companyAddress, setCompanyAddress] = useState(DEFAULT_COMPANY_ADDRESS.address);

  // Saved customers search
  const [customerSearch, setCustomerSearch] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [addressNotice, setAddressNotice] = useState<string | null>(null);

  const customerSuggestions = useMemo<SuggestionOption[]>(() => {
    const profileOpts: SuggestionOption[] = customerProfiles.map((p) => ({
      value: p.customerName,
      label: p.customerName,
      meta: `${p.billingGstin || p.gstCategory} · ${p.placeOfSupply || 'No state'}`,
    }));
    const existingNames = new Set(customerProfiles.map((p) => p.customerName.toLowerCase()));
    const extraOpts: SuggestionOption[] = APPROVED_CUSTOMERS.filter(
      (c) => !existingNames.has(c.toLowerCase())
    ).map((c) => ({ value: c, label: c }));
    return [...profileOpts, ...extraOpts];
  }, [customerProfiles]);

  const matchedCustomerProfile = useMemo(() => {
    const q = customer.trim().toLowerCase();
    if (!q) return null;
    return customerProfiles.find((p) => p.customerName.toLowerCase() === q) || null;
  }, [customer, customerProfiles]);

  const applyCustomerProfile = (profile: CustomerProfile) => {
    setCustomer(profile.customerName);
    setEditingProfileId(profile.id);
    setBillingAddressName(profile.billingAddressName);
    setBillingAddress(profile.billingAddress);
    setBillingGstin(profile.billingGstin);
    setGstCategory(profile.gstCategory);
    setPlaceOfSupply(profile.placeOfSupply);
    setShippingAddressName(profile.shippingAddressName);
    setShippingAddress(profile.shippingAddress);
    setShippingGstin(profile.shippingGstin || '');
    const companyState =
      detectStateFromGstin(companyGstin) || DEFAULT_COMPANY_ADDRESS.stateCode;
    setTaxTemplate(
      resolveTaxTemplateFromSupply(profile.placeOfSupply, companyState, profile.gstCategory)
    );
    setAddressNotice(`Loaded saved address & GSTIN for ${profile.customerName}.`);
  };

  const handlePlaceOfSupplyChange = (val: string) => {
    setPlaceOfSupply(val);
    const companyState =
      detectStateFromGstin(companyGstin) || DEFAULT_COMPANY_ADDRESS.stateCode;
    if (val.trim().length >= 2) {
      setTaxTemplate(resolveTaxTemplateFromSupply(val, companyState, gstCategory));
    }
  };

  const handleBillingGstinChange = (val: string) => {
    const clean = val.toUpperCase();
    setBillingGstin(clean);
    const detected = detectStateFromGstin(clean);
    if (detected && !placeOfSupply.trim()) {
      handlePlaceOfSupplyChange(detected);
    }
  };

  const handleCopyBillingToShipping = () => {
    setShippingAddressName(billingAddressName);
    setShippingAddress(billingAddress);
    setShippingGstin(billingGstin);
    setAddressNotice('Copied Billing Address to Shipping Address.');
  };

  const handleSaveCustomerAddressClick = () => {
    setFormError(null);
    setAddressNotice(null);
    if (!customer.trim()) {
      setFormError('Enter Customer Name in Details (or above) before saving address profile.');
      return;
    }
    if (!billingAddress.trim()) {
      setFormError('Enter Billing Address before saving customer profile.');
      return;
    }
    if (billingGstin.trim() && !isValidGstinFormat(billingGstin)) {
      setFormError('Billing GSTIN format looks invalid (expected 15 characters).');
      return;
    }

    const res = onSaveCustomerProfile({
      id: editingProfileId || matchedCustomerProfile?.id,
      customerName: customer.trim(),
      billingAddressName: billingAddressName.trim() || `${customer.trim()}-Billing-1`,
      billingAddress: billingAddress.trim(),
      billingGstin: billingGstin.trim().toUpperCase(),
      gstCategory,
      placeOfSupply: placeOfSupply.trim(),
      shippingAddressName:
        shippingAddressName.trim() ||
        billingAddressName.trim() ||
        `${customer.trim()}-Shipping-1`,
      shippingAddress: shippingAddress.trim() || billingAddress.trim(),
      shippingGstin: shippingGstin.trim().toUpperCase(),
    });

    if (!res.ok) {
      setFormError(res.error || 'Unable to save customer address.');
      return;
    }
    if (res.profile) {
      setEditingProfileId(res.profile.id);
    }
    setAddressNotice(`Saved address & GST details for "${customer.trim()}".`);
  };

  const handleLineChange = (lineId: string, patch: Partial<DraftLine>) => {
    setLines((prev) =>
      prev.map((line) => {
        if (line.id !== lineId) return line;
        const next = { ...line, ...patch };
        if (patch.materialId !== undefined && patch.materialId !== line.materialId) {
          next.customBom = undefined;
        }
        if (patch.deliveryDate && !line.plannedDate) {
          next.plannedDate = suggestPlanDateFromDelivery(patch.deliveryDate, 3);
        }
        return next;
      })
    );
    setFormError(null);
  };

  const taxSummary = useMemo(() => {
    const parsed = lines.map((l) => {
      const fg = fgById.get(l.materialId);
      const qty = Number(l.orderedQty);
      const price = l.unitPrice.trim() !== '' ? Number(l.unitPrice) : fg?.unitPrice || 0;
      const gst = l.gstRate.trim() !== '' ? Number(l.gstRate) : fg?.gstRate ?? 0;
      const hsn = l.hsnCode.trim() || fg?.hsnCode || '73211110';
      return {
        hsnCode: hsn,
        quantity: Number.isFinite(qty) && qty > 0 ? qty : 0,
        unitPrice: Number.isFinite(price) && price >= 0 ? price : 0,
        gstRate: Number.isFinite(gst) && gst >= 0 ? gst : 0,
      };
    });
    const disc = discountPercent.trim() === '' ? 0 : Number(discountPercent);
    return computeOrderTaxes(parsed, taxTemplate, disc, disableRoundedTotal);
  }, [lines, fgById, taxTemplate, discountPercent, disableRoundedTotal]);

  const handleClearAll = () => {
    setSoNumber('');
    setCustomer('');
    setCustomerPoRef('');
    setOrderType('');
    setSourceWarehouse('');
    setHeaderDeliveryDate('');
    setRemarks('');
    setLines([createEmptyLine()]);
    setDiscountPercent('');
    setDisableRoundedTotal(false);
    setEditingProfileId(undefined);
    setBillingAddressName('');
    setBillingAddress('');
    setBillingGstin('');
    setGstCategory('Registered Regular');
    setPlaceOfSupply('');
    setShippingAddressName('');
    setShippingAddress('');
    setShippingGstin('');
    setFormError(null);
    setAddressNotice(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!soNumber.trim()) {
      setFormError('Sales Order # is required.');
      setActiveSubTab('details');
      return;
    }
    if (!customer.trim()) {
      setFormError('Customer Name is required.');
      setActiveSubTab('details');
      return;
    }
    if (billingGstin.trim() && !isValidGstinFormat(billingGstin)) {
      setFormError('Billing Address GSTIN must be a valid 15-character GSTIN.');
      setActiveSubTab('address');
      return;
    }

    const parsedLines: CreateSalesOrderLineInput[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const l = lines[i];
      const fg = fgById.get(l.materialId);
      const qty = Number(l.orderedQty);
      const price = l.unitPrice.trim() === '' ? fg?.unitPrice || 0 : Number(l.unitPrice);
      const gst = l.gstRate.trim() === '' ? fg?.gstRate ?? 0 : Number(l.gstRate);
      const hsn = l.hsnCode.trim() || fg?.hsnCode || '73211110';
      const delDate = l.deliveryDate || headerDeliveryDate;

      if (!fg) {
        setFormError(`Row ${i + 1}: Select an FG SKU.`);
        setActiveSubTab('details');
        return;
      }
      if (!Number.isFinite(qty) || qty <= 0) {
        setFormError(`Row ${i + 1}: Enter a valid quantity.`);
        setActiveSubTab('details');
        return;
      }
      if (!delDate) {
        setFormError(`Row ${i + 1}: Select Delivery Date.`);
        setActiveSubTab('details');
        return;
      }
      if (!Number.isFinite(gst) || gst < 0 || gst > 100) {
        setFormError(`Row ${i + 1}: Enter a valid GST % (0–100).`);
        setActiveSubTab('details');
        return;
      }

      const lt = taxSummary.lineTaxes[i];
      parsedLines.push({
        materialId: fg.id,
        orderedQty: Number(qty.toFixed(2)),
        deliveryDate: delDate,
        plannedDate: l.plannedDate || suggestPlanDateFromDelivery(delDate, 3),
        unitPrice: Number.isFinite(price) && price >= 0 ? Number(price.toFixed(2)) : 0,
        hsnCode: hsn,
        gstRate: Number(gst.toFixed(2)),
        taxableAmount: lt?.taxableAmount ?? Number((qty * price).toFixed(2)),
        cgstRate: lt?.cgstRate ?? 0,
        cgstAmount: lt?.cgstAmount ?? 0,
        sgstRate: lt?.sgstRate ?? 0,
        sgstAmount: lt?.sgstAmount ?? 0,
        igstRate: lt?.igstRate ?? 0,
        igstAmount: lt?.igstAmount ?? 0,
        totalTaxAmount: lt?.totalTaxAmount ?? 0,
        grandTotal: lt?.grandTotal ?? Number((qty * price).toFixed(2)),
        ...(Array.isArray(l.customBom) ? { customBom: l.customBom } : {}),
      });
    }

    // Auto-save/update customer profile if user entered address details
    if (billingAddress.trim()) {
      onSaveCustomerProfile({
        id: editingProfileId || matchedCustomerProfile?.id,
        customerName: customer.trim(),
        billingAddressName: billingAddressName.trim() || `${customer.trim()}-Billing-1`,
        billingAddress: billingAddress.trim(),
        billingGstin: billingGstin.trim().toUpperCase(),
        gstCategory,
        placeOfSupply: placeOfSupply.trim(),
        shippingAddressName:
          shippingAddressName.trim() ||
          billingAddressName.trim() ||
          `${customer.trim()}-Shipping-1`,
        shippingAddress: shippingAddress.trim() || billingAddress.trim(),
        shippingGstin: shippingGstin.trim().toUpperCase(),
      });
    }

    const savedSo = soNumber.trim().toUpperCase();
    const res = onCreateSalesOrder({
      soNumber: savedSo,
      customer: customer.trim(),
      customerPoRef: customerPoRef.trim(),
      orderType: orderType.trim() || 'Sales',
      sourceWarehouse: sourceWarehouse.trim() || 'Stores - MKPL',
      orderDate,
      remarks: remarks.trim(),
      taxTemplate,
      discountPercent: taxSummary.discountPercent,
      discountAmount: taxSummary.discountAmount,
      roundingAdjustment: taxSummary.roundingAdjustment,
      roundedTotal: taxSummary.roundedTotal,
      amountInWords: taxSummary.amountInWords,
      billingAddressName: billingAddressName.trim(),
      billingAddress: billingAddress.trim(),
      billingGstin: billingGstin.trim().toUpperCase(),
      gstCategory,
      placeOfSupply: placeOfSupply.trim(),
      shippingAddressName: shippingAddressName.trim(),
      shippingAddress: shippingAddress.trim(),
      shippingGstin: shippingGstin.trim().toUpperCase(),
      companyAddressName: companyAddressName.trim(),
      companyGstin: companyGstin.trim().toUpperCase(),
      companyAddress: companyAddress.trim(),
      lines: parsedLines,
    });

    if (!res.ok) {
      setFormError(res.error || 'Unable to save Sales Order.');
      return;
    }

    onOrderSaved(savedSo, res.createdPlanNumbers || []);
  };

  const filteredCustomerProfiles = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customerProfiles;
    return customerProfiles.filter(
      (p) =>
        p.customerName.toLowerCase().includes(q) ||
        p.billingGstin.toLowerCase().includes(q) ||
        p.placeOfSupply.toLowerCase().includes(q) ||
        p.billingAddress.toLowerCase().includes(q)
    );
  }, [customerProfiles, customerSearch]);

  const gstinValid = isValidGstinFormat(billingGstin);

  return (
    <>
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
              <span>VA05</span>
            </button>
            <h2 className="text-sm font-semibold text-slate-900 truncate">
              VA01 · Create Sales Order
            </h2>
            {soNumber.trim() && (
              <span className="font-mono text-xs font-semibold text-red-700">
                {soNumber.trim().toUpperCase()}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline font-mono text-xs font-semibold text-slate-900 tabular-nums">
              {formatCurrencyINR(taxSummary.roundedTotal)}
            </span>
            <button
              type="button"
              onClick={handleClearAll}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md whitespace-nowrap"
            >
              Clear
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save SO → MD04</span>
            </button>
          </div>
        </div>

        {/* Sub-Tabs matching reference video (Details | Address & Contact | Saved Customers) */}
        <div className="px-4 bg-slate-50 border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
          {(
            [
              { id: 'details', label: 'Details & GST', icon: FileText },
              {
                id: 'address',
                label: billingAddress.trim() ? 'Address & Contact ✓' : 'Address & Contact',
                icon: MapPin,
              },
              {
                id: 'customers',
                label: `Saved Customers (${customerProfiles.length})`,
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
                onClick={() => setActiveSubTab(tab.id)}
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
            {/* Compact 4-Column Order Header */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Sales Order # <span className="text-red-600">*</span>
                </label>
                <SuggestionInput
                  value={soNumber}
                  onChange={setSoNumber}
                  suggestions={[nextSoHint]}
                  placeholder={nextSoHint}
                  mono
                  required
                  ariaLabel="Sales Order Number"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-medium text-slate-600">
                    Customer <span className="text-red-600">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('address')}
                    className="text-[11px] font-medium text-red-700 hover:underline whitespace-nowrap"
                  >
                    {billingAddress.trim() ? 'Edit Address' : '+ Add Address'}
                  </button>
                </div>
                <SuggestionInput
                  value={customer}
                  onChange={(val) => {
                    setCustomer(val);
                    setFormError(null);
                  }}
                  suggestions={customerSuggestions}
                  onSelectOption={(opt) => {
                    const prof = customerProfiles.find(
                      (p) => p.customerName.toLowerCase() === opt.value.toLowerCase()
                    );
                    if (prof) applyCustomerProfile(prof);
                  }}
                  placeholder="Type customer name"
                  required
                  ariaLabel="Customer Name"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Order Date <span className="text-red-600">*</span>
                </label>
                <input
                  type="date"
                  value={orderDate}
                  onChange={(e) => setOrderDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Delivery Date
                </label>
                <input
                  type="date"
                  value={headerDeliveryDate}
                  onChange={(e) => {
                    const nextDate = e.target.value;
                    setHeaderDeliveryDate(nextDate);
                    if (nextDate) {
                      setLines((prev) =>
                        prev.map((l) =>
                          l.deliveryDate
                            ? l
                            : {
                                ...l,
                                deliveryDate: nextDate,
                                plannedDate: l.plannedDate || suggestPlanDateFromDelivery(nextDate, 3),
                              }
                        )
                      );
                    }
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Order Type
                </label>
                <SuggestionInput
                  value={orderType}
                  onChange={setOrderType}
                  suggestions={ORDER_TYPE_SUGGESTIONS}
                  placeholder="Sales"
                  ariaLabel="Order Type"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Source Warehouse
                </label>
                <SuggestionInput
                  value={sourceWarehouse}
                  onChange={setSourceWarehouse}
                  suggestions={WAREHOUSE_SUGGESTIONS}
                  placeholder="Stores - MKPL"
                  ariaLabel="Source Warehouse"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Customer PO Ref
                </label>
                <input
                  type="text"
                  value={customerPoRef}
                  onChange={(e) => setCustomerPoRef(e.target.value)}
                  placeholder="Optional PO #"
                  autoComplete="off"
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Remarks (Optional)
                </label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Dispatch / packing notes"
                  autoComplete="off"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                />
              </div>
            </div>

            {/* Compact Address Summary Strip (when address is loaded/entered) */}
            {(billingAddress.trim() || billingGstin.trim() || placeOfSupply.trim()) && (
              <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-md flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700">
                  <span>
                    <strong className="text-slate-500 font-medium">GSTIN:</strong>{' '}
                    <span className="font-mono font-semibold text-slate-900">
                      {billingGstin || 'Unregistered'}
                    </span>
                  </span>
                  <span>
                    <strong className="text-slate-500 font-medium">Supply:</strong>{' '}
                    <span className="font-mono text-slate-900">{placeOfSupply || '—'}</span>
                  </span>
                  <span className="truncate max-w-[360px]">
                    <strong className="text-slate-500 font-medium">Ship To:</strong>{' '}
                    {shippingAddressName || billingAddressName || '—'}
                  </span>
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

            {/* ITEMS TABLE with HSN & SKU GST % */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                  ITEMS ({lines.length})
                </span>
                <button
                  type="button"
                  onClick={() => setLines((prev) => [...prev, createEmptyLine()])}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add SKU</span>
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
                      <th className="py-2 px-2 min-w-[132px] whitespace-nowrap">Delivery Date</th>
                      <th className="py-2 px-2 min-w-[132px] whitespace-nowrap">MD04 Plan</th>
                      <th className="py-2 px-2 min-w-[82px] text-right whitespace-nowrap">Qty</th>
                      <th className="py-2 px-2 min-w-[92px] text-right whitespace-nowrap">Rate (₹)</th>
                      <th className="py-2 px-2 min-w-[82px] text-right whitespace-nowrap">GST %</th>
                      <th className="py-2 px-2 min-w-[100px] text-right whitespace-nowrap">Amount (₹)</th>
                      <th className="py-2 px-2 text-center whitespace-nowrap">Order BOM</th>
                      <th className="py-2 px-1.5 w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {lines.map((line, index) => {
                      const fg = fgById.get(line.materialId);
                      const qty = Number(line.orderedQty);
                      const rate =
                        line.unitPrice.trim() !== '' ? Number(line.unitPrice) : fg?.unitPrice || 0;
                      const amt =
                        Number.isFinite(qty) && qty > 0 && Number.isFinite(rate) && rate >= 0
                          ? qty * rate
                          : 0;

                      const hsnOptions: SuggestionOption[] = [
                        ...(fg?.hsnCode
                          ? [
                              {
                                value: fg.hsnCode,
                                label: fg.hsnCode,
                                meta: `SKU Master (${fg.sku})`,
                              },
                            ]
                          : []),
                        ...COMMON_COOKWARE_HSN.filter((h) => h.value !== fg?.hsnCode),
                      ];

                      const gstOptions: SuggestionOption[] = [
                        ...(typeof fg?.gstRate === 'number'
                          ? [
                              {
                                value: String(fg.gstRate),
                                label: `${fg.gstRate}%`,
                                meta: `SKU Master (${fg.sku})`,
                              },
                            ]
                          : []),
                        ...GST_RATE_SUGGESTIONS.filter(
                          (g) => g !== (typeof fg?.gstRate === 'number' ? String(fg.gstRate) : '')
                        ).map((g) => ({ value: g, label: `${g}%` })),
                      ];

                      return (
                        <tr key={line.id} className="bg-white align-top">
                          <td className="py-2 px-2 text-center font-mono text-slate-500 tabular-nums">
                            {index + 1}
                          </td>
                          <td className="py-1.5 px-2">
                            <MaterialSearchSelect
                              materials={fgMaterials}
                              value={line.materialId}
                              onChange={(id) => handleLineChange(line.id, { materialId: id })}
                              field="sku"
                              compact
                              label={`Row ${index + 1} Item Code`}
                              placeholder="Enter FG item code"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <MaterialSearchSelect
                              materials={fgMaterials}
                              value={line.materialId}
                              onChange={(id) => handleLineChange(line.id, { materialId: id })}
                              field="name"
                              compact
                              label={`Row ${index + 1} Item Description`}
                              placeholder="Enter FG description"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <SuggestionInput
                              value={line.hsnCode}
                              onChange={(val) => handleLineChange(line.id, { hsnCode: val })}
                              suggestions={hsnOptions}
                              placeholder={fg?.hsnCode || '73211110'}
                              mono
                              ariaLabel={`Row ${index + 1} HSN`}
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="date"
                              value={line.deliveryDate}
                              onChange={(e) =>
                                handleLineChange(line.id, { deliveryDate: e.target.value })
                              }
                              className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="date"
                              value={line.plannedDate}
                              onChange={(e) =>
                                handleLineChange(line.id, { plannedDate: e.target.value })
                              }
                              className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="number"
                              min="1"
                              step="1"
                              value={line.orderedQty}
                              onChange={(e) =>
                                handleLineChange(line.id, { orderedQty: e.target.value })
                              }
                              placeholder="Qty"
                              className="w-full px-2 py-1 text-xs font-mono text-right border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-red-600"
                            />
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
                              placeholder={fg ? `${fg.unitPrice}` : 'Rate'}
                              className="w-full px-2 py-1 text-xs font-mono text-right border border-slate-300 rounded-md tabular-nums focus:outline-none focus:border-red-600"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <SuggestionInput
                              value={line.gstRate}
                              onChange={(val) => handleLineChange(line.id, { gstRate: val })}
                              suggestions={gstOptions}
                              placeholder={
                                typeof fg?.gstRate === 'number' ? `${fg.gstRate}%` : 'GST %'
                              }
                              mono
                              ariaLabel={`Row ${index + 1} GST Rate`}
                            />
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {amt > 0 ? formatCurrencyINR(amt) : '—'}
                          </td>
                          <td className="py-1.5 px-2 text-center whitespace-nowrap">
                            {fg ? (
                              <button
                                type="button"
                                onClick={() => setReviewingBomLineId(line.id)}
                                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border whitespace-nowrap transition-colors ${
                                  Array.isArray(line.customBom)
                                    ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                                    : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                                }`}
                                title="Review & edit FG BOM for this order only (Master BOM unchanged)"
                              >
                                <Layers className="w-3 h-3 shrink-0" />
                                <span>
                                  {Array.isArray(line.customBom)
                                    ? `Custom (${line.customBom.length})`
                                    : 'Review BOM'}
                                </span>
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-1.5 px-1.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                lines.length > 1 &&
                                setLines((prev) => prev.filter((l) => l.id !== line.id))
                              }
                              disabled={lines.length <= 1}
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

              {/* Total Qty & Net Total Strip */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-md flex items-center justify-between text-xs">
                  <span className="text-slate-500">Total Quantity</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatNumber(taxSummary.totalQty)}
                  </span>
                </div>
                <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-md flex items-center justify-between text-xs">
                  <span className="text-slate-500">Total (INR)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatCurrencyINR(taxSummary.netTotal)}
                  </span>
                </div>
              </div>
            </div>

            {/* TAXES SECTION (Matching Video) */}
            <div className="pt-3 border-t border-slate-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                  Taxes &amp; Charges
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
                    <option value="IN_STATE">Output GST In-state (SGST + CGST)</option>
                    <option value="OUT_STATE">Output GST Out-of-state (IGST)</option>
                    <option value="ZERO_RATED">Export / Zero-Rated (0%)</option>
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
                          Zero-Rated / Export — 0% GST applicable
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

            {/* ADDITIONAL DISCOUNT & GRAND TOTALS (Matching Video) */}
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
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={disableRoundedTotal}
                    onChange={(e) => setDisableRoundedTotal(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Disable Rounded Total</span>
                </label>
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
                  <span className="text-slate-500">In Words: </span>
                  <span className="font-medium text-slate-800">{taxSummary.amountInWords}</span>
                </div>
              </div>
            </div>

            {/* HSN / SAC GST BREAKUP TABLE (Matching Video) */}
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

        {/* TAB 2: ADDRESS & CONTACT (Exact Video Layout: Billing + Shipping + Company) */}
        {activeSubTab === 'address' && (
          <div className="p-4 space-y-4">
            {/* Customer selector bar if user opened Address tab directly */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 pb-3 border-b border-slate-200 items-end">
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Customer Name <span className="text-red-600">*</span>
                </label>
                <SuggestionInput
                  value={customer}
                  onChange={setCustomer}
                  suggestions={customerSuggestions}
                  onSelectOption={(opt) => {
                    const prof = customerProfiles.find(
                      (p) => p.customerName.toLowerCase() === opt.value.toLowerCase()
                    );
                    if (prof) applyCustomerProfile(prof);
                  }}
                  placeholder="Type customer name or pick saved profile"
                  ariaLabel="Customer Name for Address"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleSaveCustomerAddressClick}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Customer Address</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* BILLING ADDRESS */}
              <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <span className="text-xs font-semibold text-slate-900">Billing Address</span>
                  {billingGstin.trim() && (
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        gstinValid ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {gstinValid ? 'Valid GSTIN' : 'Check 15-char GSTIN'}
                    </span>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Customer Address Name
                  </label>
                  <input
                    type="text"
                    value={billingAddressName}
                    onChange={(e) => setBillingAddressName(e.target.value)}
                    placeholder="e.g., Sample Customer - Billing"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Address
                  </label>
                  <textarea
                    rows={4}
                    value={billingAddress}
                    onChange={(e) => setBillingAddress(e.target.value)}
                    placeholder="Street / Survey No, Area, City, State, PIN, India"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600 resize-y"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Billing Address GSTIN
                    </label>
                    <input
                      type="text"
                      value={billingGstin}
                      onChange={(e) => handleBillingGstinChange(e.target.value)}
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
                      value={gstCategory}
                      onChange={(e) => {
                        const cat = e.target.value as GstCategory;
                        setGstCategory(cat);
                        const compState =
                          detectStateFromGstin(companyGstin) || DEFAULT_COMPANY_ADDRESS.stateCode;
                        setTaxTemplate(resolveTaxTemplateFromSupply(placeOfSupply, compState, cat));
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
                    Place of Supply
                  </label>
                  <SuggestionInput
                    value={placeOfSupply}
                    onChange={handlePlaceOfSupplyChange}
                    suggestions={INDIAN_STATES}
                    placeholder="Type state code or name (e.g. 29-Karnataka)"
                    mono
                    ariaLabel="Place of Supply"
                  />
                </div>
              </div>

              {/* SHIPPING ADDRESS */}
              <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <span className="text-xs font-semibold text-slate-900">Shipping Address</span>
                  <button
                    type="button"
                    onClick={handleCopyBillingToShipping}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded whitespace-nowrap"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Same as Billing</span>
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Shipping Address Name
                  </label>
                  <input
                    type="text"
                    value={shippingAddressName}
                    onChange={(e) => setShippingAddressName(e.target.value)}
                    placeholder="e.g., Sample Customer - DC-1"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Shipping Address
                  </label>
                  <textarea
                    rows={4}
                    value={shippingAddress}
                    onChange={(e) => setShippingAddress(e.target.value)}
                    placeholder="Delivery Warehouse / DC Address, City, State, PIN"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600 resize-y"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Shipping Address GSTIN (Optional)
                  </label>
                  <input
                    type="text"
                    value={shippingGstin}
                    onChange={(e) => setShippingGstin(e.target.value.toUpperCase())}
                    placeholder="Optional branch GSTIN"
                    maxLength={15}
                    className="w-full px-2.5 py-1.5 text-xs font-mono uppercase border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                  />
                </div>
              </div>
            </div>

            {/* COMPANY ADDRESS (Seller / Master India) */}
            <div className="border border-slate-200 rounded-md p-3.5 space-y-2.5 bg-slate-50/50">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <div className="flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-slate-600" />
                  <span className="text-xs font-semibold text-slate-900">Company Address</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCompanyAddressName(DEFAULT_COMPANY_ADDRESS.addressName);
                    setCompanyGstin(DEFAULT_COMPANY_ADDRESS.gstin);
                    setCompanyAddress(DEFAULT_COMPANY_ADDRESS.address);
                  }}
                  className="text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:underline"
                >
                  Reset Default
                </button>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Company Address Name
                    </label>
                    <input
                      type="text"
                      value={companyAddressName}
                      onChange={(e) => setCompanyAddressName(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Company GSTIN
                    </label>
                    <input
                      type="text"
                      value={companyGstin}
                      onChange={(e) => setCompanyGstin(e.target.value.toUpperCase())}
                      maxLength={15}
                      className="w-full px-2.5 py-1.5 text-xs font-mono uppercase bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                    />
                  </div>
                </div>
                <div className="lg:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Company Address
                  </label>
                  <textarea
                    rows={4}
                    value={companyAddress}
                    onChange={(e) => setCompanyAddress(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-red-600 resize-y"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: SAVED CUSTOMER ADDRESS DIRECTORY */}
        {activeSubTab === 'customers' && (
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder="Search customer, GSTIN, state..."
                  className="pl-8 pr-2.5 py-1.5 text-xs border border-slate-300 rounded-md w-64 focus:outline-none focus:border-red-600"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingProfileId(undefined);
                  setCustomer('');
                  setBillingAddressName('');
                  setBillingAddress('');
                  setBillingGstin('');
                  setGstCategory('Registered Regular');
                  setPlaceOfSupply('');
                  setShippingAddressName('');
                  setShippingAddress('');
                  setShippingGstin('');
                  setActiveSubTab('address');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Customer Address</span>
              </button>
            </div>

            {filteredCustomerProfiles.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 border border-slate-200 rounded-md">
                No saved customer profiles match your search.
              </div>
            ) : (
              <div className="border border-slate-200 rounded-md overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                      <th className="py-2 px-3">Customer</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">GSTIN / Category</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">Place of Supply</th>
                      <th className="py-2 px-2.5">Billing Address</th>
                      <th className="py-2 px-2.5">Shipping Address</th>
                      <th className="py-2 px-3 text-right whitespace-nowrap">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredCustomerProfiles.map((prof) => (
                      <tr key={prof.id} className="hover:bg-slate-50/80 align-top">
                        <td className="py-2 px-3 font-medium text-slate-900 whitespace-nowrap">
                          <div>{prof.customerName}</div>
                          <div className="text-[11px] text-slate-500 font-normal">
                            {prof.billingAddressName}
                          </div>
                        </td>
                        <td className="py-2 px-2.5 whitespace-nowrap">
                          <div className="font-mono font-semibold text-slate-800">
                            {prof.billingGstin || '—'}
                          </div>
                          <div className="text-[11px] text-slate-500">{prof.gstCategory}</div>
                        </td>
                        <td className="py-2 px-2.5 font-mono text-slate-700 whitespace-nowrap">
                          {prof.placeOfSupply || '—'}
                        </td>
                        <td className="py-2 px-2.5 text-[11px] text-slate-600 max-w-[210px] whitespace-pre-line">
                          {prof.billingAddress}
                        </td>
                        <td className="py-2 px-2.5 text-[11px] text-slate-600 max-w-[210px] whitespace-pre-line">
                          {prof.shippingAddress}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                applyCustomerProfile(prof);
                                setActiveSubTab('details');
                              }}
                              className="px-2 py-1 text-[11px] font-medium text-white bg-red-700 hover:bg-red-800 rounded"
                            >
                              Use in SO
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                applyCustomerProfile(prof);
                                setActiveSubTab('address');
                              }}
                              className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteCustomerProfile(prof.id)}
                              className="p-1 text-slate-400 hover:text-red-600"
                              aria-label={`Delete ${prof.customerName}`}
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
    </form>
    {(() => {
      const targetLine = reviewingBomLineId
        ? lines.find((l) => l.id === reviewingBomLineId) || null
        : null;
      const targetFg = targetLine ? fgById.get(targetLine.materialId) || null : null;
      const targetQty = targetLine ? Number(targetLine.orderedQty) || 0 : 0;
      return (
        <OrderBomReviewModal
          isOpen={Boolean(targetLine && targetFg)}
          title="Review Order BOM · Sales Order Plan"
          contextLabel={soNumber.trim() ? `SO: ${soNumber.trim().toUpperCase()}` : 'New Sales Order'}
          fgMaterial={
            targetFg
              ? {
                  id: targetFg.id,
                  sku: targetFg.sku,
                  name: targetFg.name,
                  unit: targetFg.unit,
                }
              : null
          }
          orderQty={targetQty}
          materials={allMaterials}
          masterBomItems={bomItems}
          initialCustomBom={targetLine?.customBom}
          onSave={(customBom) => {
            if (!targetLine) return;
            handleLineChange(targetLine.id, { customBom });
          }}
          onClose={() => setReviewingBomLineId(null)}
        />
      );
    })()}
    </>
  );
};
