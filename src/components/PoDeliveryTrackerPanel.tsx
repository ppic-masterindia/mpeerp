import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  Lock,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { PurchaseOrder, Role, Transaction } from '../types/inventory';
import { hasRole, hasRoleOrAdmin, resolveRoles } from '../utils/accessControl';
import { downloadPurchaseOrderPdf, formatPoDisplayDate } from '../utils/poPdfGenerator';
import { formatCurrencyINR, formatNumber, formatTimestamp } from '../utils/storage';

interface PoDeliveryTrackerPanelProps {
  role: Role;
  roles?: Role[];
  purchaseOrders: PurchaseOrder[];
  transactions: Transaction[];
  onViewAndApprovePo?: (po: PurchaseOrder) => void;
  onReceivePoToInward: (po: PurchaseOrder) => void;
  onEditPo?: (po: PurchaseOrder) => void;
  onShortClosePo?: (
    poId: string,
    options?: { lineIndex?: number; note?: string }
  ) => { ok: boolean; error?: string; updatedPo?: PurchaseOrder };
  onDeletePo?: (poId: string) => void;
}

type TrackerFilter = 'PENDING' | 'WAITING_ADMIN' | 'PARTIAL' | 'COMPLETED' | 'ALL' | 'WITHOUT_PO';

interface PoLineRow {
  rowKey: string;
  po: PurchaseOrder;
  lineIndex: number;
  materialId: string;
  sku: string;
  materialName: string;
  unit: string;
  dueDate: string;
  orderedQty: number;
  receivedQty: number;
  pendingQty: number;
  unitPrice: number;
  orderedValue: number;
  pendingValue: number;
  progressPct: number;
  lineStatus: 'OPEN' | 'PARTIAL' | 'RECEIVED';
  isOverdue: boolean;
  shortClosedFromQty?: number;
  linkedReceipts: Transaction[];
}

export const PoDeliveryTrackerPanel: React.FC<PoDeliveryTrackerPanelProps> = ({
  role,
  roles,
  purchaseOrders,
  transactions,
  onViewAndApprovePo,
  onReceivePoToInward,
  onEditPo,
  onShortClosePo,
  onDeletePo,
}) => {
  const userRoles = useMemo(() => resolveRoles(role, roles), [role, roles]);
  const isAdmin = hasRole(userRoles, 'admin');
  const canInward = hasRoleOrAdmin(userRoles, 'store');
  const canManagePo = hasRoleOrAdmin(userRoles, 'planning');

  const isPendingAdminApproval = (po: PurchaseOrder) => po.approvalStatus === 'PENDING_ADMIN';

  const [filter, setFilter] = useState<TrackerFilter>('PENDING');
  const [vendorFilter, setVendorFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [shortCloseRow, setShortCloseRow] = useState<PoLineRow | null>(null);
  const [shortCloseNote, setShortCloseNote] = useState('');
  const [deleteTargetPo, setDeleteTargetPo] = useState<PurchaseOrder | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);

  const inwardTxns = useMemo(
    () => transactions.filter((t) => t.type === 'INWARD'),
    [transactions]
  );

  const withoutPoTxns = useMemo(
    () => inwardTxns.filter((t) => !t.poId && !t.poNumber),
    [inwardTxns]
  );

  const allLineRows = useMemo<PoLineRow[]>(() => {
    const rows: PoLineRow[] = [];
    purchaseOrders.forEach((po) => {
      po.items.forEach((item, idx) => {
        const orderedQty = Number(item.orderedQty || 0);
        const receivedQty = Number(item.receivedQty || 0);
        const pendingQty = Math.max(0, Number((orderedQty - receivedQty).toFixed(2)));
        const progressPct =
          orderedQty > 0 ? Math.min(100, Math.round((receivedQty / orderedQty) * 100)) : 0;
        const lineStatus: 'OPEN' | 'PARTIAL' | 'RECEIVED' =
          pendingQty <= 0 ? 'RECEIVED' : receivedQty > 0 ? 'PARTIAL' : 'OPEN';
        const dueDate = item.dueDate || po.expectedDate || po.orderDate;
        const isOverdue = pendingQty > 0 && Boolean(dueDate) && dueDate < todayIso;

        const linkedReceipts = inwardTxns.filter(
          (t) =>
            t.materialId === item.materialId &&
            (t.poId === po.id ||
              (t.poNumber && t.poNumber.toLowerCase() === po.poNumber.toLowerCase()))
        );

        rows.push({
          rowKey: `${po.id}::${item.materialId}::${idx}`,
          po,
          lineIndex: idx,
          materialId: item.materialId,
          sku: item.sku,
          materialName: item.materialName,
          unit: item.unit,
          dueDate,
          orderedQty,
          receivedQty,
          pendingQty,
          unitPrice: item.unitPrice,
          orderedValue: orderedQty * item.unitPrice,
          pendingValue: pendingQty * item.unitPrice,
          progressPct,
          lineStatus,
          isOverdue,
          shortClosedFromQty: item.shortClosedFromQty,
          linkedReceipts,
        });
      });
    });
    return rows;
  }, [purchaseOrders, inwardTxns, todayIso]);

  const vendors = useMemo(() => {
    const set = new Set<string>();
    purchaseOrders.forEach((po) => {
      if (po.supplier) set.add(po.supplier);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [purchaseOrders]);

  const kpis = useMemo(() => {
    let totalOrderedQty = 0;
    let totalReceivedQty = 0;
    let totalPendingQty = 0;
    let totalPendingValue = 0;
    let pendingLines = 0;
    let waitingAdminLines = 0;
    let partialLines = 0;
    let completedLines = 0;
    const waitingAdminPoIds = new Set<string>();

    allLineRows.forEach((r) => {
      totalOrderedQty += r.orderedQty;
      totalReceivedQty += r.receivedQty;
      totalPendingQty += r.pendingQty;
      totalPendingValue += r.pendingValue;
      if (r.po.approvalStatus === 'PENDING_ADMIN') {
        waitingAdminLines += 1;
        waitingAdminPoIds.add(r.po.id);
      }
      if (r.lineStatus === 'RECEIVED') completedLines += 1;
      else pendingLines += 1;
      if (r.lineStatus === 'PARTIAL') partialLines += 1;
    });

    const fulfillPct =
      totalOrderedQty > 0 ? Math.min(100, Math.round((totalReceivedQty / totalOrderedQty) * 100)) : 0;

    return {
      totalOrderedQty,
      totalReceivedQty,
      totalPendingQty,
      totalPendingValue,
      pendingLines,
      waitingAdminLines,
      waitingAdminPoCount: waitingAdminPoIds.size,
      partialLines,
      completedLines,
      totalLines: allLineRows.length,
      fulfillPct,
    };
  }, [allLineRows]);

  const filteredRows = useMemo(() => {
    if (filter === 'WITHOUT_PO') return [];
    const q = searchQuery.trim().toLowerCase();
    return allLineRows.filter((r) => {
      if (filter === 'WAITING_ADMIN' && r.po.approvalStatus !== 'PENDING_ADMIN') return false;
      if (filter === 'PENDING' && r.pendingQty <= 0) return false;
      if (filter === 'PARTIAL' && r.lineStatus !== 'PARTIAL') return false;
      if (filter === 'COMPLETED' && r.lineStatus !== 'RECEIVED') return false;
      if (vendorFilter !== 'ALL' && r.po.supplier !== vendorFilter) return false;
      if (!q) return true;
      return (
        r.po.poNumber.toLowerCase().includes(q) ||
        r.po.supplier.toLowerCase().includes(q) ||
        (r.po.supplierGstin || '').toLowerCase().includes(q) ||
        r.sku.toLowerCase().includes(q) ||
        r.materialName.toLowerCase().includes(q)
      );
    });
  }, [allLineRows, filter, vendorFilter, searchQuery]);

  const filteredWithoutPoTxns = useMemo(() => {
    if (filter !== 'WITHOUT_PO') return [];
    const q = searchQuery.trim().toLowerCase();
    return withoutPoTxns.filter((t) => {
      if (vendorFilter !== 'ALL' && t.counterparty !== vendorFilter) return false;
      if (!q) return true;
      return (
        t.reference.toLowerCase().includes(q) ||
        t.counterparty.toLowerCase().includes(q) ||
        t.sku.toLowerCase().includes(q) ||
        t.materialName.toLowerCase().includes(q) ||
        t.remarks.toLowerCase().includes(q)
      );
    });
  }, [withoutPoTxns, filter, vendorFilter, searchQuery]);

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-3">
      {/* Compact 4-KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between gap-2">
          <span className="text-xs text-slate-500">PO Qty Created</span>
          <span className="text-lg font-semibold font-mono tabular-nums text-slate-900">
            {formatNumber(kpis.totalOrderedQty)}
            <span className="text-[11px] font-normal text-slate-500 ml-1">
              ({kpis.totalLines} lines)
            </span>
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between gap-2">
          <span className="text-xs text-slate-500">Inwarded (101)</span>
          <span className="text-lg font-semibold font-mono tabular-nums text-emerald-700">
            {formatNumber(kpis.totalReceivedQty)}
            <span className="text-[11px] font-normal text-slate-500 ml-1">
              ({kpis.fulfillPct}%)
            </span>
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between gap-2">
          <span className="text-xs text-slate-500">Pending from Vendor</span>
          <span className="text-lg font-semibold font-mono tabular-nums text-amber-700">
            {formatNumber(kpis.totalPendingQty)}
            <span className="text-[11px] font-normal text-slate-500 ml-1">
              ({kpis.pendingLines} open)
            </span>
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5 flex items-baseline justify-between gap-2">
          <span className="text-xs text-slate-500">Pending PO Value</span>
          <span className="text-base font-semibold font-mono tabular-nums text-slate-900">
            {formatCurrencyINR(kpis.totalPendingValue)}
          </span>
        </div>
      </div>

      {/* Waiting for Admin Approval Alert Strip */}
      {kpis.waitingAdminPoCount > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-md px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
          <div className="flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span>
              <strong>
                {kpis.waitingAdminPoCount}{' '}
                {kpis.waitingAdminPoCount === 1 ? 'Purchase Order is' : 'Purchase Orders are'}{' '}
                Waiting for Admin Approval
              </strong>{' '}
              — PO PDF is generated only after Admin approval.
            </span>
          </div>
          {filter !== 'WAITING_ADMIN' && (
            <button
              type="button"
              onClick={() => setFilter('WAITING_ADMIN')}
              className="px-2.5 py-1 text-[11px] font-semibold text-amber-900 bg-white border border-amber-300 hover:bg-amber-100 rounded whitespace-nowrap"
            >
              Show Awaiting Admin ({kpis.waitingAdminLines})
            </button>
          )}
        </div>
      )}

      {/* Main PO vs Inward Interconnection Table */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              ME2N · PO vs Vendor Delivery Tracker
            </h2>
            <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs">
              {(
                [
                  { id: 'PENDING', label: `Pending (${kpis.pendingLines})` },
                  { id: 'WAITING_ADMIN', label: `Awaiting Admin (${kpis.waitingAdminLines})` },
                  { id: 'PARTIAL', label: `Partial (${kpis.partialLines})` },
                  { id: 'COMPLETED', label: `Completed (${kpis.completedLines})` },
                  { id: 'ALL', label: `All (${kpis.totalLines})` },
                  { id: 'WITHOUT_PO', label: `Without PO (${withoutPoTxns.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                    filter === tab.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={vendorFilter}
              onChange={(e) => setVendorFilter(e.target.value)}
              className="px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-red-600 max-w-[200px]"
              aria-label="Filter by vendor"
            >
              <option value="ALL">All Vendors ({vendors.length})</option>
              {vendors.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search PO, Vendor, Code, Desc..."
                className="pl-8 pr-2.5 py-1 text-xs border border-slate-300 rounded-md w-56 focus:outline-none focus:border-red-600"
              />
            </div>
          </div>
        </div>

        {filter === 'WITHOUT_PO' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                  <th className="py-2 px-3 whitespace-nowrap">Date</th>
                  <th className="py-2 px-2.5 whitespace-nowrap">Challan / Inv #</th>
                  <th className="py-2 px-2.5">Vendor</th>
                  <th className="py-2 px-2.5 whitespace-nowrap">Item Code</th>
                  <th className="py-2 px-2.5">Item Description</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">Inward Qty</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">Inv. Price</th>
                  <th className="py-2 px-2.5">Remarks (Mandatory)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredWithoutPoTxns.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      No direct inward receipts without PO found.
                    </td>
                  </tr>
                ) : (
                  filteredWithoutPoTxns.map((txn) => (
                    <tr key={txn.id} className="hover:bg-slate-50/80">
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {formatTimestamp(txn.timestamp)}
                      </td>
                      <td className="py-2 px-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {txn.reference}
                      </td>
                      <td className="py-2 px-2.5 text-slate-800 max-w-[180px] truncate">
                        {txn.counterparty}
                      </td>
                      <td className="py-2 px-2.5 font-mono font-semibold text-red-800 whitespace-nowrap">
                        {txn.sku}
                      </td>
                      <td className="py-2 px-2.5 text-slate-800 max-w-[200px] truncate">
                        {txn.materialName}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                        {formatNumber(txn.quantity)} {txn.unit}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono text-slate-800 tabular-nums whitespace-nowrap">
                        {typeof txn.unitPrice === 'number' ? formatCurrencyINR(txn.unitPrice) : '—'}
                      </td>
                      <td className="py-2 px-2.5 text-[11px] text-slate-700 max-w-[260px]">
                        {txn.remarks || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                  <th className="py-2 px-2 w-7"></th>
                  <th className="py-2 px-2.5 whitespace-nowrap">PO # &amp; Due</th>
                  <th className="py-2 px-2.5">Vendor</th>
                  <th className="py-2 px-2.5 whitespace-nowrap">Item Code</th>
                  <th className="py-2 px-2.5">Item Description</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">PO Price</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">PO Qty</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">Inward (101)</th>
                  <th className="py-2 px-2.5 text-right whitespace-nowrap">Vendor Pending</th>
                  <th className="py-2 px-2.5 whitespace-nowrap">Delivery %</th>
                  <th className="py-2 px-2.5 whitespace-nowrap">Status</th>
                  <th className="py-2 px-3 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="py-8 text-center text-slate-500">
                      No PO lines match the selected filter.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => {
                    const isExpanded = Boolean(expandedKeys[row.rowKey]);
                    return (
                      <React.Fragment key={row.rowKey}>
                        <tr className="hover:bg-slate-50/80">
                          <td className="py-2 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => toggleExpand(row.rowKey)}
                              className="p-0.5 text-slate-400 hover:text-slate-700"
                              aria-label="Toggle 101 inward history"
                              title={`View linked 101 inward receipts (${row.linkedReceipts.length})`}
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </td>
                          <td className="py-2 px-2.5 whitespace-nowrap">
                            <div className="font-mono font-semibold text-slate-900">
                              {row.po.poNumber}
                            </div>
                            <div
                              className={`text-[10px] font-mono tabular-nums ${
                                row.isOverdue ? 'text-red-700 font-semibold' : 'text-slate-500'
                              }`}
                            >
                              <Calendar className="w-2.5 h-2.5 inline mr-0.5" />
                              Due {formatPoDisplayDate(row.dueDate)}
                              {row.isOverdue ? ' · Overdue' : ''}
                            </div>
                          </td>
                          <td className="py-2 px-2.5 max-w-[180px]">
                            <div className="font-medium text-slate-900 truncate">
                              {row.po.supplier}
                            </div>
                            <div className="text-[10px] font-mono text-slate-500 truncate">
                              {row.po.supplierGstin || '—'}
                            </div>
                          </td>
                          <td className="py-2 px-2.5 font-mono font-semibold text-red-800 whitespace-nowrap">
                            {row.sku}
                          </td>
                          <td className="py-2 px-2.5 text-slate-800 max-w-[200px] truncate">
                            {row.materialName}
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                            {formatCurrencyINR(row.unitPrice)}
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            <div>
                              {formatNumber(row.orderedQty)}{' '}
                              <span className="text-[10px] font-normal text-slate-500">
                                {row.unit}
                              </span>
                            </div>
                            {typeof row.shortClosedFromQty === 'number' &&
                              row.shortClosedFromQty > row.orderedQty && (
                                <div className="text-[10px] font-normal text-amber-700">
                                  was {formatNumber(row.shortClosedFromQty)}
                                </div>
                              )}
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                            {formatNumber(row.receivedQty)}{' '}
                            <span className="text-[10px] font-normal text-slate-500">
                              {row.unit}
                            </span>
                          </td>
                          <td
                            className={`py-2 px-2.5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                              row.pendingQty > 0 ? 'text-amber-700' : 'text-emerald-700'
                            }`}
                          >
                            {formatNumber(row.pendingQty)}{' '}
                            <span className="text-[10px] font-normal text-slate-500">
                              {row.unit}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <div className="w-14 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                <div
                                  className={`h-full ${
                                    row.progressPct >= 100
                                      ? 'bg-emerald-600'
                                      : row.progressPct > 0
                                        ? 'bg-amber-500'
                                        : 'bg-slate-300'
                                  }`}
                                  style={{ width: `${row.progressPct}%` }}
                                />
                              </div>
                              <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                                {row.progressPct}%
                              </span>
                            </div>
                          </td>
                          <td className="py-2 px-2.5 whitespace-nowrap">
                            {isPendingAdminApproval(row.po) ? (
                              <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-amber-800 bg-amber-100 border border-amber-200 px-1.5 py-0.5 rounded">
                                <Clock className="w-2.5 h-2.5 shrink-0" />
                                <span>WAITING FOR ADMIN APPROVAL</span>
                              </span>
                            ) : (
                              <>
                                <span
                                  className={`font-mono text-[11px] font-semibold ${
                                    row.lineStatus === 'RECEIVED'
                                      ? 'text-emerald-700'
                                      : row.lineStatus === 'PARTIAL'
                                        ? 'text-amber-700'
                                        : 'text-red-700'
                                  }`}
                                >
                                  {row.lineStatus}
                                </span>
                                {(row.shortClosedFromQty || row.po.shortClosedAt) &&
                                  row.lineStatus === 'RECEIVED' && (
                                    <div className="text-[10px] font-mono text-amber-700 font-medium">
                                      SHORT-CLOSED
                                    </div>
                                  )}
                              </>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {isPendingAdminApproval(row.po) ? (
                                <>
                                  {isAdmin && onViewAndApprovePo ? (
                                    <button
                                      type="button"
                                      onClick={() => onViewAndApprovePo(row.po)}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded"
                                      title="Open full PO document to verify details before approving and generating PDF"
                                    >
                                      <ShieldCheck className="w-3 h-3" />
                                      <span>View &amp; Approve</span>
                                    </button>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded">
                                      <Clock className="w-2.5 h-2.5" />
                                      <span>PDF Locked</span>
                                    </span>
                                  )}
                                  {canManagePo && onEditPo && (
                                    <button
                                      type="button"
                                      onClick={() => onEditPo(row.po)}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                                      title="Edit PO"
                                    >
                                      <Edit3 className="w-3 h-3" />
                                      <span>Edit</span>
                                    </button>
                                  )}
                                </>
                              ) : (
                                <>
                                  {canInward && row.pendingQty > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => onReceivePoToInward(row.po)}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded"
                                    >
                                      <ArrowDownToLine className="w-3 h-3" />
                                      <span>Inward 101</span>
                                    </button>
                                  )}
                                  {canManagePo &&
                                    onShortClosePo &&
                                    row.receivedQty > 0 &&
                                    row.pendingQty > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setShortCloseNote('');
                                          setShortCloseRow(row);
                                        }}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-amber-900 bg-amber-100 hover:bg-amber-200 rounded"
                                        title="Adjust ordered qty to received qty and close pending"
                                      >
                                        <Lock className="w-3 h-3" />
                                        <span>Close PO</span>
                                      </button>
                                    )}
                                  {canManagePo && onEditPo && (
                                    <button
                                      type="button"
                                      onClick={() => onEditPo(row.po)}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                                      title="Edit PO"
                                    >
                                      <Edit3 className="w-3 h-3" />
                                      <span>Edit</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void downloadPurchaseOrderPdf(row.po);
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                                    title="Download PO PDF"
                                  >
                                    <Download className="w-3 h-3" />
                                    <span>PDF</span>
                                  </button>
                                </>
                              )}
                              {canManagePo && onDeletePo && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTargetPo(row.po)}
                                  className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                                  title="Delete PO"
                                  aria-label={`Delete ${row.po.poNumber}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={12} className="px-6 py-2.5">
                              <div className="text-[11px] font-semibold text-slate-600 mb-1.5">
                                Linked 101 Inward Receipts ({row.linkedReceipts.length})
                              </div>
                              {row.linkedReceipts.length === 0 ? (
                                <div className="text-xs text-slate-500">
                                  No 101 inward receipts logged yet against {row.po.poNumber} for{' '}
                                  <span className="font-mono">{row.sku}</span>.
                                </div>
                              ) : (
                                <div className="border border-slate-200 rounded bg-white overflow-x-auto">
                                  <table className="w-full text-left border-collapse text-[11px]">
                                    <thead>
                                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                                        <th className="py-1 px-2.5">Receipt Date</th>
                                        <th className="py-1 px-2.5">Challan / Inv #</th>
                                        <th className="py-1 px-2.5">Batch / Lot</th>
                                        <th className="py-1 px-2.5 text-right">Inward Qty</th>
                                        <th className="py-1 px-2.5 text-right">Inv. Price</th>
                                        <th className="py-1 px-2.5 text-right">PO Price</th>
                                        <th className="py-1 px-2.5">Operator</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                                      {row.linkedReceipts.map((txn) => {
                                        const invPrice = txn.unitPrice ?? row.unitPrice;
                                        const diff = Number((invPrice - row.unitPrice).toFixed(2));
                                        return (
                                          <tr key={txn.id}>
                                            <td className="py-1 px-2.5 text-slate-600">
                                              {formatTimestamp(txn.timestamp)}
                                            </td>
                                            <td className="py-1 px-2.5 font-semibold text-slate-900">
                                              {txn.reference}
                                            </td>
                                            <td className="py-1 px-2.5 text-slate-700">
                                              {txn.batchOrLot}
                                            </td>
                                            <td className="py-1 px-2.5 text-right font-semibold text-emerald-700">
                                              +{formatNumber(txn.quantity)} {txn.unit}
                                            </td>
                                            <td
                                              className={`py-1 px-2.5 text-right ${
                                                Math.abs(diff) > 0.005
                                                  ? 'text-amber-700 font-semibold'
                                                  : 'text-slate-800'
                                              }`}
                                            >
                                              {formatCurrencyINR(invPrice)}
                                              {Math.abs(diff) > 0.005 && (
                                                <span className="ml-1 text-[10px]">
                                                  ({diff > 0 ? '+' : ''}
                                                  {diff.toFixed(2)})
                                                </span>
                                              )}
                                            </td>
                                            <td className="py-1 px-2.5 text-right text-slate-600">
                                              {formatCurrencyINR(row.unitPrice)}
                                            </td>
                                            <td className="py-1 px-2.5 font-sans text-slate-600">
                                              {txn.operatorName}
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Short-Close Line / PO Confirmation Modal */}
      {shortCloseRow && onShortClosePo && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-700" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Short-Close · {shortCloseRow.po.poNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShortCloseRow(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs text-slate-700">
              <p>
                Adjust ordered quantity for{' '}
                <strong className="font-mono text-red-800">{shortCloseRow.sku}</strong> (
                {shortCloseRow.materialName}) to match arrived <strong>101 Received Qty</strong>:
              </p>
              <div className="grid grid-cols-3 gap-2 bg-slate-50 border border-slate-200 rounded p-2.5 font-mono tabular-nums text-center">
                <div>
                  <div className="text-[10px] font-sans text-slate-500">Ordered Qty</div>
                  <div className="font-semibold text-slate-900">
                    {formatNumber(shortCloseRow.orderedQty)} {shortCloseRow.unit}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-slate-500">New Closed Qty</div>
                  <div className="font-semibold text-emerald-700">
                    {formatNumber(shortCloseRow.receivedQty)} {shortCloseRow.unit}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-slate-500">Cancelled Balance</div>
                  <div className="font-semibold text-amber-700">
                    -{formatNumber(shortCloseRow.pendingQty)} {shortCloseRow.unit}
                  </div>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Short-Close Reason (Optional)
                </label>
                <input
                  type="text"
                  value={shortCloseNote}
                  onChange={(e) => setShortCloseNote(e.target.value)}
                  placeholder="e.g., Remaining qty won't arrive; closing PO"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-red-600"
                />
              </div>
            </div>
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShortCloseRow(null)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onShortClosePo(shortCloseRow.po.id, {
                    lineIndex: shortCloseRow.lineIndex,
                    note: shortCloseNote.trim(),
                  });
                  setShortCloseRow(null);
                }}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-md"
              >
                Confirm Close at {formatNumber(shortCloseRow.receivedQty)} {shortCloseRow.unit}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete PO Confirmation Modal */}
      {deleteTargetPo && onDeletePo && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-4 h-4" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Delete Purchase Order · {deleteTargetPo.poNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTargetPo(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2.5 text-xs text-slate-700">
              <p>
                Permanently delete Purchase Order{' '}
                <strong className="font-mono">{deleteTargetPo.poNumber}</strong> for{' '}
                <strong>{deleteTargetPo.supplier}</strong>?
              </p>
              {deleteTargetPo.items.some((it) => it.receivedQty > 0) && (
                <div className="px-3 py-2 bg-amber-50 border border-amber-200 rounded text-amber-900">
                  Note: Some items on this PO already have 101 inward receipts logged. Deleting the
                  PO removes the PO record while keeping existing store stock and ledger history intact.
                </div>
              )}
            </div>
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTargetPo(null)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeletePo(deleteTargetPo.id);
                  setDeleteTargetPo(null);
                }}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md"
              >
                Delete PO
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
