import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  Clock,
  Eye,
  FileWarning,
  IndianRupee,
  KeyRound,
  PackageX,
  Scale,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { AdminNotification, PurchaseOrder } from '../types/inventory';
import { CatalogMismatchIssue } from '../utils/materialMismatches';
import { formatCurrencyINR, formatNumber, formatTimestamp } from '../utils/storage';

type NotificationFilter =
  | 'ALL'
  | 'PO_PRICE_MISMATCH'
  | 'PO_QTY_MISMATCH'
  | 'WITHOUT_PO_INWARD'
  | 'PO_APPROVALS'
  | 'SECURITY_CATALOG';

interface AdminNotificationCenterProps {
  notifications: AdminNotification[];
  purchaseOrders: PurchaseOrder[];
  catalogMismatches: CatalogMismatchIssue[];
  onMarkRead: (notificationId: string) => void;
  onMarkAllRead: () => void;
  onClearNotifications: () => void;
  onViewAndApprovePo: (po: PurchaseOrder) => void;
  onOpenAuditLedger: () => void;
  onOpenMaterialsList: () => void;
  onOpenBom: () => void;
  onOpenUsers: () => void;
}

export const AdminNotificationCenter: React.FC<AdminNotificationCenterProps> = ({
  notifications,
  purchaseOrders,
  catalogMismatches,
  onMarkRead,
  onMarkAllRead,
  onClearNotifications,
  onViewAndApprovePo,
  onOpenAuditLedger,
  onOpenMaterialsList,
  onOpenBom,
  onOpenUsers,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<NotificationFilter>('ALL');
  const [showUnreadOnly, setShowUnreadOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const poMap = useMemo(
    () => new Map(purchaseOrders.map((po) => [po.id, po])),
    [purchaseOrders]
  );

  const pendingApprovalPos = useMemo(
    () => purchaseOrders.filter((po) => po.approvalStatus === 'PENDING_ADMIN'),
    [purchaseOrders]
  );

  const counts = useMemo(() => {
    let priceMismatch = 0;
    let qtyMismatch = 0;
    let withoutPo = 0;
    let passwordChanged = 0;
    let unread = 0;

    notifications.forEach((n) => {
      if (!n.read) unread += 1;
      if (n.type === 'PO_PRICE_MISMATCH') priceMismatch += 1;
      else if (n.type === 'PO_QTY_MISMATCH') qtyMismatch += 1;
      else if (n.type === 'WITHOUT_PO_INWARD') withoutPo += 1;
      else if (n.type === 'PASSWORD_CHANGED') passwordChanged += 1;
    });

    return {
      priceMismatch,
      qtyMismatch,
      withoutPo,
      passwordChanged,
      pendingPos: pendingApprovalPos.length,
      unread,
      totalActiveAttention: unread + pendingApprovalPos.length + catalogMismatches.length,
    };
  }, [notifications, pendingApprovalPos.length, catalogMismatches.length]);

  const filteredNotifications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((n) => {
      if (showUnreadOnly && n.read) return false;
      if (categoryFilter === 'PO_PRICE_MISMATCH' && n.type !== 'PO_PRICE_MISMATCH') return false;
      if (categoryFilter === 'PO_QTY_MISMATCH' && n.type !== 'PO_QTY_MISMATCH') return false;
      if (categoryFilter === 'WITHOUT_PO_INWARD' && n.type !== 'WITHOUT_PO_INWARD') return false;
      if (categoryFilter === 'PO_APPROVALS' && n.type !== 'PO_PENDING_APPROVAL') return false;
      if (categoryFilter === 'SECURITY_CATALOG' && n.type !== 'PASSWORD_CHANGED') return false;

      if (!q) return true;
      return (
        (n.title || '').toLowerCase().includes(q) ||
        (n.detail || '').toLowerCase().includes(q) ||
        (n.poNumber || '').toLowerCase().includes(q) ||
        (n.invoiceRef || '').toLowerCase().includes(q) ||
        (n.supplier || '').toLowerCase().includes(q) ||
        (n.sku || '').toLowerCase().includes(q) ||
        (n.materialName || '').toLowerCase().includes(q) ||
        (n.userName || '').toLowerCase().includes(q) ||
        (n.remarks || '').toLowerCase().includes(q)
      );
    });
  }, [notifications, categoryFilter, showUnreadOnly, searchQuery]);

  const getTypeBadge = (ntf: AdminNotification) => {
    switch (ntf.type) {
      case 'PO_PRICE_MISMATCH':
        return {
          label: 'PO PRICE DIFF',
          className: 'bg-red-100 text-red-800 border-red-200',
          stripe: 'border-l-red-600',
          icon: <IndianRupee className="w-3.5 h-3.5 text-red-700 shrink-0" />,
        };
      case 'PO_QTY_MISMATCH':
        return {
          label: 'PO QTY DIFF',
          className: 'bg-amber-100 text-amber-900 border-amber-300',
          stripe: 'border-l-amber-600',
          icon: <Scale className="w-3.5 h-3.5 text-amber-700 shrink-0" />,
        };
      case 'WITHOUT_PO_INWARD':
        return {
          label: 'WITHOUT PO INWARD',
          className: 'bg-orange-100 text-orange-900 border-orange-300',
          stripe: 'border-l-orange-600',
          icon: <PackageX className="w-3.5 h-3.5 text-orange-700 shrink-0" />,
        };
      case 'PO_PENDING_APPROVAL':
        return {
          label: 'PO APPROVAL',
          className: 'bg-indigo-100 text-indigo-900 border-indigo-200',
          stripe: 'border-l-indigo-600',
          icon: <Clock className="w-3.5 h-3.5 text-indigo-700 shrink-0" />,
        };
      default:
        return {
          label: 'PASSWORD CHANGED',
          className: 'bg-slate-100 text-slate-800 border-slate-200',
          stripe: 'border-l-slate-500',
          icon: <KeyRound className="w-3.5 h-3.5 text-slate-600 shrink-0" />,
        };
    }
  };

  return (
    <div className="space-y-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 shadow-2xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Unread Alerts
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-xl font-display font-bold font-mono tabular-nums text-red-700">
              {counts.unread}
            </span>
            <span className="text-[11px] text-slate-500">{notifications.length} logged</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setCategoryFilter('PO_PRICE_MISMATCH')}
          className={`text-left bg-white border rounded-lg px-4 py-3 shadow-2xs transition-colors ${
            categoryFilter === 'PO_PRICE_MISMATCH'
              ? 'border-red-500 ring-1 ring-red-200'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            PO Price vs Invoice
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-xl font-display font-bold font-mono tabular-nums text-red-700">
              {counts.priceMismatch}
            </span>
            <span className="text-[11px] text-slate-500">Rate diffs</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setCategoryFilter('PO_QTY_MISMATCH')}
          className={`text-left bg-white border rounded-lg px-4 py-3 shadow-2xs transition-colors ${
            categoryFilter === 'PO_QTY_MISMATCH'
              ? 'border-amber-500 ring-1 ring-amber-200'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            PO Qty vs Invoice
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-xl font-display font-bold font-mono tabular-nums text-amber-700">
              {counts.qtyMismatch}
            </span>
            <span className="text-[11px] text-slate-500">Qty diffs</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setCategoryFilter('WITHOUT_PO_INWARD')}
          className={`text-left bg-white border rounded-lg px-4 py-3 shadow-2xs transition-colors ${
            categoryFilter === 'WITHOUT_PO_INWARD'
              ? 'border-orange-500 ring-1 ring-orange-200'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Without-PO Inwards
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-xl font-display font-bold font-mono tabular-nums text-orange-700">
              {counts.withoutPo}
            </span>
            <span className="text-[11px] text-slate-500">Direct 101</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setCategoryFilter('PO_APPROVALS')}
          className={`text-left bg-white border rounded-lg px-4 py-3 shadow-2xs transition-colors ${
            categoryFilter === 'PO_APPROVALS'
              ? 'border-indigo-500 ring-1 ring-indigo-200'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Pending PO Approvals
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-xl font-display font-bold font-mono tabular-nums text-indigo-700">
              {counts.pendingPos}
            </span>
            <span className="text-[11px] text-slate-500">View &amp; Approve</span>
          </div>
        </button>
      </div>

      {/* Live Pending PO Approvals Queue */}
      {pendingApprovalPos.length > 0 &&
        (categoryFilter === 'ALL' || categoryFilter === 'PO_APPROVALS') && (
          <div className="bg-white border border-amber-300 rounded-xl overflow-hidden shadow-2xs">
            <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-amber-950">
                  Purchase Orders Awaiting Admin Verification ({pendingApprovalPos.length})
                </h2>
              </div>
              <span className="text-[11px] text-amber-900">
                PDF is generated only after Admin opens &amp; verifies the PO sheet.
              </span>
            </div>
            <div className="divide-y divide-amber-100">
              {pendingApprovalPos.map((po) => {
                const grandTotal =
                  typeof po.roundedTotal === 'number'
                    ? po.roundedTotal
                    : typeof po.grandTotal === 'number'
                      ? po.grandTotal
                      : po.items.reduce((s, it) => s + it.orderedQty * it.unitPrice, 0);
                return (
                  <div
                    key={po.id}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-amber-50/40"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-900">{po.poNumber}</span>
                        <span className="font-medium text-slate-800">{po.supplier}</span>
                        <span className="text-slate-300">·</span>
                        <span className="font-mono text-slate-700">
                          {po.items.length} line{po.items.length > 1 ? 's' : ''}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {formatCurrencyINR(grandTotal)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Submitted by <strong className="text-slate-700">{po.createdBy}</strong> ·{' '}
                        {formatTimestamp(po.createdAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onViewAndApprovePo(po)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md whitespace-nowrap shrink-0"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>View &amp; Approve</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

      {/* Main Discrepancy & Alerts Feed */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap border border-slate-200 rounded-md overflow-hidden text-xs">
              {(
                [
                  { id: 'ALL', label: `All (${notifications.length})` },
                  { id: 'PO_PRICE_MISMATCH', label: `PO Price Diff (${counts.priceMismatch})` },
                  { id: 'PO_QTY_MISMATCH', label: `PO Qty Diff (${counts.qtyMismatch})` },
                  { id: 'WITHOUT_PO_INWARD', label: `Without PO (${counts.withoutPo})` },
                  { id: 'PO_APPROVALS', label: `PO Approvals` },
                  {
                    id: 'SECURITY_CATALOG',
                    label: `Security & Catalog (${counts.passwordChanged + catalogMismatches.length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryFilter(tab.id)}
                  className={`px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap ${
                    categoryFilter === tab.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowUnreadOnly((v) => !v)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                showUnreadOnly
                  ? 'bg-red-50 text-red-800 border-red-300'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {showUnreadOnly ? 'Unread Only: ON' : 'Unread Only'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search PO, Invoice, SKU, Supplier..."
                className="pl-8 pr-2.5 py-1.5 text-xs border border-slate-300 rounded-md w-60 focus:outline-none focus:border-red-600"
              />
            </div>

            {counts.unread > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark All Read</span>
              </button>
            )}

            {notifications.length > 0 && (
              <button
                type="button"
                onClick={onClearNotifications}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear All</span>
              </button>
            )}
          </div>
        </div>

        {/* Catalog & BOM Mismatches inline band when viewing All or Security & Catalog */}
        {catalogMismatches.length > 0 &&
          (categoryFilter === 'ALL' || categoryFilter === 'SECURITY_CATALOG') && (
            <div className="px-4 py-3 bg-amber-50/60 border-b border-amber-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-950">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>
                    {catalogMismatches.length} Active RM / FG Catalog &amp; BOM Mismatch
                    {catalogMismatches.length > 1 ? 'es' : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={onOpenMaterialsList}
                    className="font-medium text-red-700 hover:underline"
                  >
                    Open Materials List
                  </button>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={onOpenBom}
                    className="font-medium text-red-700 hover:underline"
                  >
                    Open Master BOM
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {catalogMismatches.slice(0, 6).map((m) => (
                  <div
                    key={m.id}
                    className="bg-white border border-amber-200 rounded-md px-3 py-2 text-xs"
                  >
                    <div className="font-semibold text-slate-900">{m.title}</div>
                    <div className="text-[11px] text-slate-600 mt-0.5">{m.detail}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

        {/* Notifications List */}
        {filteredNotifications.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <Bell className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <div className="text-sm font-medium text-slate-700">
              No discrepancies or notifications match this filter.
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Any 101 inward with a PO price difference, PO qty difference, or without-PO receipt
              will immediately appear here for Admin review.
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filteredNotifications.map((ntf) => {
              const badge = getTypeBadge(ntf);
              const linkedPo = ntf.poId ? poMap.get(ntf.poId) : undefined;
              const isLinkedPoPending = linkedPo?.approvalStatus === 'PENDING_ADMIN';

              return (
                <div
                  key={ntf.id}
                  className={`px-4 py-3.5 border-l-4 ${badge.stripe} ${
                    !ntf.read ? 'bg-red-50/25' : 'bg-white'
                  } hover:bg-slate-50/70 transition-colors`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {badge.icon}
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-mono font-semibold border rounded ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        {!ntf.read && (
                          <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-red-700 text-white rounded">
                            NEW
                          </span>
                        )}
                        <span className="text-xs font-semibold text-slate-900">
                          {ntf.title ||
                            (ntf.type === 'PASSWORD_CHANGED'
                              ? `${ntf.userName} (${ntf.username}) changed password`
                              : 'Discrepancy Alert')}
                        </span>
                      </div>

                      {ntf.detail && (
                        <div className="text-xs text-slate-700 leading-relaxed">{ntf.detail}</div>
                      )}

                      {/* Structured Variance Metrics */}
                      {ntf.type === 'PO_PRICE_MISMATCH' && (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] font-mono">
                          <span className="px-2 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-700">
                            PO Rate: {formatCurrencyINR(ntf.poUnitPrice || 0)}
                          </span>
                          <span className="px-2 py-0.5 bg-red-50 border border-red-200 rounded text-red-800 font-semibold">
                            Invoice Rate: {formatCurrencyINR(ntf.invoiceUnitPrice || 0)}
                          </span>
                          {typeof ntf.priceDiff === 'number' && (
                            <span
                              className={`px-2 py-0.5 border rounded font-semibold ${
                                ntf.priceDiff > 0
                                  ? 'bg-red-100 border-red-300 text-red-900'
                                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              }`}
                            >
                              Diff: {ntf.priceDiff > 0 ? '+' : ''}
                              {formatCurrencyINR(ntf.priceDiff)}
                            </span>
                          )}
                          {typeof ntf.valueImpact === 'number' && (
                            <span className="px-2 py-0.5 bg-slate-900 text-white rounded font-semibold">
                              Impact ({formatNumber(ntf.inwardQty || 0)} {ntf.unit || ''}):{' '}
                              {ntf.valueImpact > 0 ? '+' : ''}
                              {formatCurrencyINR(ntf.valueImpact)}
                            </span>
                          )}
                        </div>
                      )}

                      {ntf.type === 'PO_QTY_MISMATCH' && (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] font-mono">
                          {typeof ntf.poOrderedQty === 'number' && (
                            <span className="px-2 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-700">
                              PO Ordered: {formatNumber(ntf.poOrderedQty)} {ntf.unit || ''}
                            </span>
                          )}
                          {typeof ntf.poPendingQty === 'number' && (
                            <span className="px-2 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-700">
                              PO Pending: {formatNumber(ntf.poPendingQty)} {ntf.unit || ''}
                            </span>
                          )}
                          <span className="px-2 py-0.5 bg-amber-50 border border-amber-300 rounded text-amber-900 font-semibold">
                            Invoice Qty: {formatNumber(ntf.inwardQty || 0)} {ntf.unit || ''}
                          </span>
                          {typeof ntf.qtyDiff === 'number' && (
                            <span
                              className={`px-2 py-0.5 border rounded font-semibold ${
                                ntf.qtyDiff > 0
                                  ? 'bg-red-100 border-red-300 text-red-900'
                                  : 'bg-amber-100 border-amber-300 text-amber-950'
                              }`}
                            >
                              {ntf.qtyDiff > 0 ? 'EXCESS' : 'SHORT'}:{' '}
                              {ntf.qtyDiff > 0 ? '+' : ''}
                              {formatNumber(ntf.qtyDiff)} {ntf.unit || ''}
                            </span>
                          )}
                        </div>
                      )}

                      {ntf.type === 'WITHOUT_PO_INWARD' && (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] font-mono">
                          <span className="px-2 py-0.5 bg-orange-50 border border-orange-200 rounded text-orange-900 font-semibold">
                            Qty: {formatNumber(ntf.inwardQty || 0)} {ntf.unit || ''}
                          </span>
                          <span className="px-2 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-800">
                            Invoice Rate: {formatCurrencyINR(ntf.invoiceUnitPrice || 0)}
                          </span>
                          {typeof ntf.valueImpact === 'number' && (
                            <span className="px-2 py-0.5 bg-slate-900 text-white rounded font-semibold">
                              Total Value: {formatCurrencyINR(ntf.valueImpact)}
                            </span>
                          )}
                          {ntf.remarks && (
                            <span className="font-sans px-2 py-0.5 bg-amber-50 border border-amber-200 rounded text-amber-950">
                              Remarks: {ntf.remarks}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Meta Row */}
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500">
                        {ntf.poNumber && (
                          <span className="font-mono text-slate-700 font-medium">
                            PO: {ntf.poNumber}
                          </span>
                        )}
                        {ntf.invoiceRef && (
                          <span className="font-mono text-slate-700">
                            Invoice/Challan: {ntf.invoiceRef}
                          </span>
                        )}
                        {ntf.supplier && <span>Supplier: {ntf.supplier}</span>}
                        {ntf.sku && (
                          <span className="font-mono text-slate-700">
                            {ntf.sku}
                            {ntf.materialName ? ` · ${ntf.materialName}` : ''}
                          </span>
                        )}
                        <span>
                          By: <strong className="text-slate-700">{ntf.userName}</strong> (
                          {ntf.userRole.toUpperCase()})
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatTimestamp(ntf.timestamp)}
                        </span>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {linkedPo && isLinkedPoPending && (
                        <button
                          type="button"
                          onClick={() => onViewAndApprovePo(linkedPo)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded whitespace-nowrap"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>View &amp; Approve</span>
                        </button>
                      )}
                      {linkedPo && !isLinkedPoPending && (
                        <button
                          type="button"
                          onClick={() => onViewAndApprovePo(linkedPo)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>View PO</span>
                        </button>
                      )}
                      {(ntf.type === 'PO_PRICE_MISMATCH' ||
                        ntf.type === 'PO_QTY_MISMATCH' ||
                        ntf.type === 'WITHOUT_PO_INWARD') && (
                        <button
                          type="button"
                          onClick={onOpenAuditLedger}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded whitespace-nowrap"
                        >
                          <FileWarning className="w-3.5 h-3.5" />
                          <span>MB51 Ledger</span>
                        </button>
                      )}
                      {ntf.type === 'PASSWORD_CHANGED' && (
                        <button
                          type="button"
                          onClick={onOpenUsers}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded whitespace-nowrap"
                        >
                          <span>User Access</span>
                        </button>
                      )}
                      {!ntf.read && (
                        <button
                          type="button"
                          onClick={() => onMarkRead(ntf.id)}
                          className="px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded whitespace-nowrap"
                        >
                          Mark Read
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
