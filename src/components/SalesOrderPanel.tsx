import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Eye,
  Plus,
  Printer,
  Search,
  X,
} from 'lucide-react';
import {
  BomItem,
  CustomerProfile,
  FgConfirmation,
  PlannedOrder,
  ProductionOrder,
  RawMaterial,
  Role,
  SalesOrder,
} from '../types/inventory';
import { hasRoleOrAdmin, resolveRoles } from '../utils/accessControl';
import { amountToInrWords, DEFAULT_COMPANY_ADDRESS } from '../utils/gstUtils';
import { isFinishedGood } from '../utils/locations';
import { formatCurrencyINR, formatNumber } from '../utils/storage';
import {
  CreateSalesOrderLineInput,
  CreateSalesOrderPayload,
  SaveCustomerProfilePayload,
  Va01SalesOrderWorkspace,
} from './Va01SalesOrderWorkspace';

export type {
  CreateSalesOrderLineInput,
  CreateSalesOrderPayload,
  SaveCustomerProfilePayload,
};

interface SalesOrderPanelProps {
  role: Role;
  roles?: Role[];
  materials: RawMaterial[];
  bomItems: BomItem[];
  salesOrders: SalesOrder[];
  plannedOrders?: PlannedOrder[];
  productionOrders?: ProductionOrder[];
  fgConfirmations?: FgConfirmation[];
  customerProfiles: CustomerProfile[];
  initialJumpSo?: { soNumber: string; nonce: number } | null;
  onCreateSalesOrder: (
    payload: CreateSalesOrderPayload
  ) => { ok: boolean; error?: string; createdPlanNumbers?: string[] };
  onSaveCustomerProfile: (
    payload: SaveCustomerProfilePayload
  ) => { ok: boolean; error?: string; profile?: CustomerProfile };
  onDeleteCustomerProfile: (profileId: string) => void;
  onOpenInPlannedOrders: (soNumber: string) => void;
  onOpenInMonitor: (soNumber: string) => void;
}

export const SalesOrderPanel: React.FC<SalesOrderPanelProps> = ({
  role,
  roles,
  materials,
  bomItems,
  salesOrders,
  customerProfiles,
  initialJumpSo,
  onCreateSalesOrder,
  onSaveCustomerProfile,
  onDeleteCustomerProfile,
  onOpenInPlannedOrders,
  onOpenInMonitor,
}) => {
  const canCreate = hasRoleOrAdmin(resolveRoles(role, roles), 'planning');

  const fgMaterials = useMemo(
    () => materials.filter((m) => isFinishedGood(m)),
    [materials]
  );

  const [isVa01Open, setIsVa01Open] = useState(false);
  const [inspectingSoNumber, setInspectingSoNumber] = useState<string | null>(null);
  const [lastCreatedBanner, setLastCreatedBanner] = useState<{
    soNumber: string;
    planNumbers: string[];
  } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!initialJumpSo?.soNumber) return;
    setIsVa01Open(false);
    setSearchQuery(initialJumpSo.soNumber);
    const hasMatch = salesOrders.some((so) => so.soNumber === initialJumpSo.soNumber);
    if (hasMatch) {
      setInspectingSoNumber(initialJumpSo.soNumber);
    }
  }, [initialJumpSo, salesOrders]);

  const kpis = useMemo(() => {
    let totalOrdered = 0;
    let totalTaxable = 0;
    let totalGrossValue = 0;
    const uniqueSoNumbers = new Set<string>();

    salesOrders.forEach((so) => {
      uniqueSoNumbers.add(so.soNumber);
      totalOrdered += so.orderedQty;
      totalTaxable += so.taxableAmount ?? so.orderedQty * so.unitPrice;
      totalGrossValue += so.grandTotal ?? so.orderedQty * so.unitPrice;
    });

    return {
      totalLines: salesOrders.length,
      uniqueOrderCount: uniqueSoNumbers.size,
      totalOrdered,
      totalTaxable,
      totalGrossValue,
    };
  }, [salesOrders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return salesOrders;
    return salesOrders.filter(
      (so) =>
        so.soNumber.toLowerCase().includes(q) ||
        so.customer.toLowerCase().includes(q) ||
        so.customerPoRef.toLowerCase().includes(q) ||
        (so.billingGstin || '').toLowerCase().includes(q) ||
        so.sku.toLowerCase().includes(q) ||
        so.materialName.toLowerCase().includes(q) ||
        (so.hsnCode || '').toLowerCase().includes(q)
    );
  }, [salesOrders, searchQuery]);

  const inspectedLines = useMemo(() => {
    if (!inspectingSoNumber) return [];
    return salesOrders.filter((s) => s.soNumber === inspectingSoNumber);
  }, [salesOrders, inspectingSoNumber]);

  const headSo = inspectedLines[0] || null;
  const inspectedTotals = useMemo(() => {
    if (inspectedLines.length === 0) return null;
    const totalQty = inspectedLines.reduce((s, l) => s + l.orderedQty, 0);
    const taxable = inspectedLines.reduce(
      (s, l) => s + (l.taxableAmount ?? l.orderedQty * l.unitPrice),
      0
    );
    const cgst = inspectedLines.reduce((s, l) => s + (l.cgstAmount || 0), 0);
    const sgst = inspectedLines.reduce((s, l) => s + (l.sgstAmount || 0), 0);
    const igst = inspectedLines.reduce((s, l) => s + (l.igstAmount || 0), 0);
    const totalTax = inspectedLines.reduce((s, l) => s + (l.totalTaxAmount || 0), 0);
    const grand = inspectedLines.reduce(
      (s, l) => s + (l.grandTotal ?? l.orderedQty * l.unitPrice),
      0
    );
    const rounded = headSo?.roundedTotal ?? Math.round(grand);
    return {
      totalQty,
      taxable,
      cgst,
      sgst,
      igst,
      totalTax,
      grand,
      rounded,
      inWords: headSo?.amountInWords || amountToInrWords(rounded),
    };
  }, [inspectedLines, headSo]);

  if (isVa01Open && canCreate) {
    return (
      <Va01SalesOrderWorkspace
        fgMaterials={fgMaterials}
        allMaterials={materials}
        bomItems={bomItems}
        salesOrders={salesOrders}
        customerProfiles={customerProfiles}
        onBack={() => setIsVa01Open(false)}
        onCreateSalesOrder={onCreateSalesOrder}
        onSaveCustomerProfile={onSaveCustomerProfile}
        onDeleteCustomerProfile={onDeleteCustomerProfile}
        onOrderSaved={(soNum, planNums) => {
          setLastCreatedBanner({ soNumber: soNum, planNumbers: planNums });
          setIsVa01Open(false);
        }}
      />
    );
  }

  return (
    <div className="space-y-3">
      {/* Compact KPI Strip — Pure Sales Order Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between gap-2">
          <span className="text-xs text-slate-500">Sales Orders</span>
          <span className="text-lg font-semibold font-mono tabular-nums text-slate-900">
            {kpis.uniqueOrderCount}
            <span className="text-[11px] font-normal text-slate-500 ml-1">
              ({kpis.totalLines} lines)
            </span>
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between gap-2">
          <span className="text-xs text-slate-500">Total Ordered Qty</span>
          <span className="text-lg font-semibold font-mono tabular-nums text-slate-900">
            {formatNumber(kpis.totalOrdered)}
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between gap-2">
          <span className="text-xs text-slate-500">Taxable Value</span>
          <span className="text-base font-semibold font-mono tabular-nums text-slate-900">
            {formatCurrencyINR(kpis.totalTaxable)}
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between gap-2">
          <span className="text-xs text-slate-500">Order Value (Incl. GST)</span>
          <span className="text-base font-semibold font-mono tabular-nums text-slate-900">
            {formatCurrencyINR(kpis.totalGrossValue)}
          </span>
        </div>
      </div>

      {/* Compact Auto-Link Strip */}
      {lastCreatedBanner && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-md px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-emerald-950">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>
              <strong className="font-mono">{lastCreatedBanner.soNumber}</strong> saved → MD04{' '}
              <strong className="font-mono text-emerald-800">
                {lastCreatedBanner.planNumbers.join(', ')}
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setInspectingSoNumber(lastCreatedBanner.soNumber)}
              className="px-2.5 py-1 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-100 rounded whitespace-nowrap"
            >
              View Sheet
            </button>
            <button
              type="button"
              onClick={() => onOpenInPlannedOrders(lastCreatedBanner.soNumber)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded whitespace-nowrap"
            >
              <span>Open MD04</span>
              <ArrowRight className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setLastCreatedBanner(null)}
              className="px-2 py-1 text-xs text-emerald-800 hover:bg-emerald-100 rounded"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* VA05 Register Card */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-semibold text-slate-900">VA05 · Sales Orders</h2>
            {canCreate && (
              <button
                type="button"
                onClick={() => setIsVa01Open(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Sales Order (VA01)</span>
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search SO, Customer, GSTIN, SKU..."
                className="pl-8 pr-2.5 py-1 text-xs border border-slate-300 rounded-md w-60 focus:outline-none focus:border-red-600"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                <th className="py-2 px-3 whitespace-nowrap">SO #</th>
                <th className="py-2 px-2.5 whitespace-nowrap">Order Date</th>
                <th className="py-2 px-2.5">Customer &amp; GSTIN</th>
                <th className="py-2 px-2.5">FG SKU / HSN</th>
                <th className="py-2 px-2.5 whitespace-nowrap">Delivery Date</th>
                <th className="py-2 px-2.5 text-right whitespace-nowrap">Ordered Qty</th>
                <th className="py-2 px-2.5 text-right whitespace-nowrap">Rate</th>
                <th className="py-2 px-2.5 text-right whitespace-nowrap">GST</th>
                <th className="py-2 px-2.5 text-right whitespace-nowrap">Grand Total</th>
                <th className="py-2 px-3 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-slate-500">
                    No sales orders found.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((so) => {
                  const grandVal = so.grandTotal ?? so.orderedQty * so.unitPrice;
                  return (
                    <tr key={so.id} className="hover:bg-slate-50/80">
                      <td className="py-2 px-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900">
                          {so.soNumber}/{so.itemNo}
                        </div>
                        {so.customerPoRef && (
                          <div className="text-[10px] font-mono text-slate-500 truncate max-w-[130px]">
                            PO: {so.customerPoRef}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap font-mono tabular-nums text-slate-700">
                        {so.orderDate}
                      </td>
                      <td className="py-2 px-2.5 max-w-[190px]">
                        <div className="text-slate-900 font-medium truncate">{so.customer}</div>
                        <div className="text-[10px] font-mono text-slate-500 truncate">
                          {so.billingGstin || so.placeOfSupply || '—'}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 max-w-[220px]">
                        <div className="font-mono font-medium text-red-800 flex items-center gap-1.5 flex-wrap">
                          <span>{so.sku}</span>
                          {so.hsnCode && (
                            <span className="text-[10px] text-slate-500">
                              HSN {so.hsnCode}
                            </span>
                          )}
                          {Array.isArray(so.customBom) && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold text-amber-800 bg-amber-100 rounded">
                              Custom BOM ({so.customBom.length})
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{so.materialName}</div>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap font-mono tabular-nums text-slate-700">
                        <Calendar className="w-3 h-3 inline mr-1 text-slate-400" />
                        {so.deliveryDate}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatNumber(so.orderedQty)}{' '}
                        <span className="text-[10px] font-normal text-slate-500">{so.unit}</span>
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {formatCurrencyINR(so.unitPrice)}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {typeof so.gstRate === 'number' ? `${so.gstRate}%` : '—'}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatCurrencyINR(grandVal)}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setInspectingSoNumber(so.soNumber)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded"
                            title="View Address & GST Details"
                          >
                            <Eye className="w-3 h-3" />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInPlannedOrders(so.soNumber)}
                            className="px-2 py-0.5 text-[11px] font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded"
                          >
                            MD04
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInMonitor(so.soNumber)}
                            className="px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                          >
                            COOIS
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sales Order Sheet Modal (Address + Shipping + Company + GST Breakup) */}
      {headSo && inspectedTotals && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-3 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-4xl w-full shadow-xl my-6 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-sm font-bold text-slate-900">
                  {headSo.soNumber}
                </span>
                <span className="text-xs text-slate-600">{headSo.customer}</span>
                <span className="font-mono text-[11px] text-slate-500">
                  {headSo.orderDate}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInspectingSoNumber(null)}
                  className="p-1 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-200"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 space-y-4 max-h-[80vh] overflow-y-auto text-xs">
              {/* Billing, Shipping, Company Addresses */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="border border-slate-200 rounded-md p-3 space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Billing Address
                  </div>
                  <div className="font-semibold text-slate-900">
                    {headSo.billingAddressName || headSo.customer}
                  </div>
                  <div className="text-[11px] text-slate-600 whitespace-pre-line">
                    {headSo.billingAddress || 'Not specified'}
                  </div>
                  <div className="pt-1 font-mono text-[11px] text-slate-800">
                    GSTIN: <strong>{headSo.billingGstin || '—'}</strong>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {headSo.gstCategory || 'Registered Regular'} · {headSo.placeOfSupply || '—'}
                  </div>
                </div>

                <div className="border border-slate-200 rounded-md p-3 space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Shipping Address
                  </div>
                  <div className="font-semibold text-slate-900">
                    {headSo.shippingAddressName || headSo.billingAddressName || headSo.customer}
                  </div>
                  <div className="text-[11px] text-slate-600 whitespace-pre-line">
                    {headSo.shippingAddress || headSo.billingAddress || 'Same as billing'}
                  </div>
                  {headSo.shippingGstin && (
                    <div className="pt-1 font-mono text-[11px] text-slate-800">
                      GSTIN: <strong>{headSo.shippingGstin}</strong>
                    </div>
                  )}
                </div>

                <div className="border border-slate-200 rounded-md p-3 space-y-1 bg-slate-50/60">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Company Address
                  </div>
                  <div className="font-semibold text-slate-900">
                    {headSo.companyAddressName || DEFAULT_COMPANY_ADDRESS.addressName}
                  </div>
                  <div className="text-[11px] text-slate-600 whitespace-pre-line">
                    {headSo.companyAddress || DEFAULT_COMPANY_ADDRESS.address}
                  </div>
                  <div className="pt-1 font-mono text-[11px] text-slate-800">
                    GSTIN:{' '}
                    <strong>{headSo.companyGstin || DEFAULT_COMPANY_ADDRESS.gstin}</strong>
                  </div>
                </div>
              </div>

              {/* Items + GST Table */}
              <div className="border border-slate-200 rounded-md overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                      <th className="py-1.5 px-2.5">Item</th>
                      <th className="py-1.5 px-2.5">SKU &amp; Description</th>
                      <th className="py-1.5 px-2.5">HSN/SAC</th>
                      <th className="py-1.5 px-2.5">Delivery</th>
                      <th className="py-1.5 px-2.5 text-right">Qty</th>
                      <th className="py-1.5 px-2.5 text-right">Rate</th>
                      <th className="py-1.5 px-2.5 text-right">Taxable</th>
                      <th className="py-1.5 px-2.5 text-right">GST %</th>
                      <th className="py-1.5 px-2.5 text-right">Tax Amt</th>
                      <th className="py-1.5 px-2.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                    {inspectedLines.map((line) => (
                      <tr key={line.id}>
                        <td className="py-1.5 px-2.5 text-slate-500">{line.itemNo}</td>
                        <td className="py-1.5 px-2.5 font-sans">
                          <div className="font-mono font-medium text-slate-900">{line.sku}</div>
                          <div className="text-[11px] text-slate-500">{line.materialName}</div>
                        </td>
                        <td className="py-1.5 px-2.5 text-slate-700">{line.hsnCode || '73211110'}</td>
                        <td className="py-1.5 px-2.5 text-slate-700">{line.deliveryDate}</td>
                        <td className="py-1.5 px-2.5 text-right">{formatNumber(line.orderedQty)}</td>
                        <td className="py-1.5 px-2.5 text-right">{formatCurrencyINR(line.unitPrice)}</td>
                        <td className="py-1.5 px-2.5 text-right">
                          {formatCurrencyINR(line.taxableAmount ?? line.orderedQty * line.unitPrice)}
                        </td>
                        <td className="py-1.5 px-2.5 text-right">{line.gstRate ?? 0}%</td>
                        <td className="py-1.5 px-2.5 text-right">
                          {formatCurrencyINR(line.totalTaxAmount || 0)}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-semibold text-slate-900">
                          {formatCurrencyINR(line.grandTotal ?? line.orderedQty * line.unitPrice)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Tax Summary + Amount in Words */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="border border-slate-200 rounded-md p-3 space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    GST Breakup
                  </div>
                  {inspectedTotals.igst > 0 ? (
                    <div className="flex justify-between font-mono">
                      <span className="font-sans text-slate-600">Output Tax IGST - MKPL</span>
                      <span>{formatCurrencyINR(inspectedTotals.igst)}</span>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between font-mono">
                        <span className="font-sans text-slate-600">Output Tax SGST - MKPL</span>
                        <span>{formatCurrencyINR(inspectedTotals.sgst)}</span>
                      </div>
                      <div className="flex justify-between font-mono">
                        <span className="font-sans text-slate-600">Output Tax CGST - MKPL</span>
                        <span>{formatCurrencyINR(inspectedTotals.cgst)}</span>
                      </div>
                    </>
                  )}
                  <div className="pt-1.5 border-t border-slate-100 text-[11px] text-slate-600">
                    <strong>In Words:</strong> {inspectedTotals.inWords}
                  </div>
                </div>

                <div className="border border-slate-200 rounded-md p-3 space-y-1 font-mono tabular-nums">
                  <div className="flex justify-between">
                    <span className="font-sans text-slate-600">Taxable Total</span>
                    <span>{formatCurrencyINR(inspectedTotals.taxable)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-sans text-slate-600">Total GST</span>
                    <span>{formatCurrencyINR(inspectedTotals.totalTax)}</span>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-slate-200 text-sm font-bold text-red-800">
                    <span className="font-sans text-slate-900">Rounded Total</span>
                    <span>{formatCurrencyINR(inspectedTotals.rounded)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
