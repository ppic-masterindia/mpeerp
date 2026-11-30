import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpFromLine,
  BarChart3,
  Boxes,
  CalendarRange,
  ClipboardCheck,
  ClipboardList,
  CornerDownLeft,
  Factory,
  FileSpreadsheet,
  Flame,
  Layers,
  List,
  PackageCheck,
  Search,
  Settings,
  ShoppingBag,
  Truck,
  Undo2,
  UserCog,
  X,
} from 'lucide-react';
import {
  AppTab,
  PlannedOrder,
  ProductionOrder,
  PurchaseOrder,
  RawMaterial,
  Role,
  SalesOrder,
} from '../types/inventory';
import { hasRole, hasRoleOrAdmin } from '../utils/accessControl';
import { formatNumber } from '../utils/storage';
import { StoreMovementMode } from './StoreMovementWorkflow';

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeRoles: Role[];
  canApproveQuality: boolean;
  materials: RawMaterial[];
  salesOrders: SalesOrder[];
  plannedOrders: PlannedOrder[];
  productionOrders: ProductionOrder[];
  purchaseOrders: PurchaseOrder[];
  onNavigateTab: (tab: AppTab) => void;
  onNavigateMovementMode: (mode: StoreMovementMode, materialId?: string) => void;
  onJumpToPlannedOrders: (query: string) => void;
  onJumpToFgEntry: (prodOrderNumber: string) => void;
  onJumpToMonitor: (query: string) => void;
  onJumpToPo: (poId: string) => void;
  onQuickMaterialAction: (mat: RawMaterial) => void;
}

interface CommandItem {
  id: string;
  section: 'Transactions & T-Codes' | 'Shop-Floor Movements' | 'Orders & POs' | 'Materials';
  tcode: string;
  title: string;
  subtitle: string;
  keywords: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  onClose,
  activeRoles,
  canApproveQuality,
  materials,
  salesOrders,
  plannedOrders,
  productionOrders,
  purchaseOrders,
  onNavigateTab,
  onNavigateMovementMode,
  onJumpToPlannedOrders,
  onJumpToFgEntry,
  onJumpToMonitor,
  onJumpToPo,
  onQuickMaterialAction,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setSelectedIndex(0);
      return;
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  const isAdmin = activeRoles.includes('admin');

  const moduleCommands = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [
      {
        id: 'mod-inventory',
        section: 'Transactions & T-Codes',
        tcode: 'MMBE',
        title: 'Master Inventory',
        subtitle: 'Multi-location stock overview (MPKS · MPKP · MPKW)',
        keywords: 'mmbe stock inventory mpks mpkp mpkw balance unrestricted',
        icon: <Boxes className="w-4 h-4 text-slate-600" />,
        onSelect: () => onNavigateTab('inventory'),
      },
      {
        id: 'mod-materials',
        section: 'Transactions & T-Codes',
        tcode: 'MM60',
        title: 'Materials List',
        subtitle: 'Complete RM & FG master catalog and mismatch audit',
        keywords: 'mm60 materials catalog rm fg list master code',
        icon: <List className="w-4 h-4 text-slate-600" />,
        onSelect: () => onNavigateTab('materials_list'),
      },
      {
        id: 'mod-bom',
        section: 'Transactions & T-Codes',
        tcode: 'CS03',
        title: 'Bill of Material',
        subtitle: 'FG to RM recipe explosion and engineering master',
        keywords: 'cs03 cs01 cs02 bom recipe bill material fg rm',
        icon: <FileSpreadsheet className="w-4 h-4 text-slate-600" />,
        onSelect: () => onNavigateTab('bom'),
      },
      {
        id: 'mod-monitor',
        section: 'Transactions & T-Codes',
        tcode: 'COOIS',
        title: 'Order & FG Production Monitor',
        subtitle: 'Full SO → MD04 → PRD → CO11N trace and exports',
        keywords: 'coois monitor chain so pld prd tracking production',
        icon: <Activity className="w-4 h-4 text-slate-600" />,
        onSelect: () => onNavigateTab('order_monitor'),
      },
      {
        id: 'mod-ledger',
        section: 'Transactions & T-Codes',
        tcode: 'MB51',
        title: 'Transaction Audit Ledger',
        subtitle: 'Immutable log of all stock movements and approvals',
        keywords: 'mb51 audit ledger history log movements',
        icon: <ClipboardList className="w-4 h-4 text-slate-600" />,
        onSelect: () => onNavigateTab('ledger'),
      },
    ];

    if (hasRoleOrAdmin(activeRoles, 'planning', 'production', 'warehouse', 'viewer')) {
      items.push({
        id: 'mod-sales-orders',
        section: 'Transactions & T-Codes',
        tcode: 'VA01',
        title: 'Sales Orders',
        subtitle: 'Customer demand, GST orders and VA05 register',
        keywords: 'va01 va05 sales order customer so demand',
        icon: <ShoppingBag className="w-4 h-4 text-slate-600" />,
        onSelect: () => onNavigateTab('sales_orders'),
      });
    }

    if (hasRoleOrAdmin(activeRoles, 'planning', 'production', 'store', 'viewer')) {
      items.push({
        id: 'mod-planned-orders',
        section: 'Transactions & T-Codes',
        tcode: 'MD04',
        title: 'Planned Orders & MRP Release',
        subtitle: 'Create PLD plans and release PRD orders',
        keywords: 'md04 co40 planned order pld prd release mrp',
        icon: <Layers className="w-4 h-4 text-slate-600" />,
        onSelect: () => onNavigateTab('planned_orders'),
      });
    }

    if (hasRoleOrAdmin(activeRoles, 'production', 'planning', 'quality', 'warehouse', 'viewer')) {
      items.push({
        id: 'mod-fg-entry',
        section: 'Transactions & T-Codes',
        tcode: 'CO11N',
        title: 'FG Production Entry',
        subtitle: 'Confirm production yield, scrap & backflush RM',
        keywords: 'co11n fg confirmation production entry yield scrap',
        icon: <PackageCheck className="w-4 h-4 text-slate-600" />,
        onSelect: () => onNavigateTab('fg_entry'),
      });
    }

    if (hasRoleOrAdmin(activeRoles, 'planning', 'store')) {
      items.push({
        id: 'mod-po',
        section: 'Transactions & T-Codes',
        tcode: 'ME21N',
        title: 'Purchase Orders',
        subtitle: 'Create, edit, short-close POs and generate 2-page PDFs',
        keywords: 'me21n me22n me23n purchase order po supplier pdf',
        icon: <CalendarRange className="w-4 h-4 text-slate-600" />,
        onSelect: () => onNavigateTab('planning_po'),
      });
    }

    if (hasRoleOrAdmin(activeRoles, 'planning', 'store', 'viewer')) {
      items.push({
        id: 'mod-po-tracker',
        section: 'Transactions & T-Codes',
        tcode: 'ME2N',
        title: 'PO Delivery Tracker',
        subtitle: 'Vendor pending balances and delivery schedules',
        keywords: 'me2n po tracker delivery pending schedule vendor',
        icon: <Truck className="w-4 h-4 text-slate-600" />,
        onSelect: () => onNavigateTab('po_tracker'),
      });
    }

    if (hasRoleOrAdmin(activeRoles, 'store', 'quality', 'production', 'warehouse')) {
      items.push({
        id: 'mod-migo',
        section: 'Transactions & T-Codes',
        tcode: 'MIGO',
        title: 'ERP Location Movements',
        subtitle: 'Post inward, issue, quality, FG transfer & dispatch',
        keywords: 'migo movement inward outward transfer dispatch qc',
        icon: <ArrowLeftRight className="w-4 h-4 text-slate-600" />,
        onSelect: () => onNavigateTab('store_movement'),
      });
    }

    if (hasRoleOrAdmin(activeRoles, 'planning')) {
      items.push({
        id: 'mod-valuation',
        section: 'Transactions & T-Codes',
        tcode: 'MB52',
        title: 'Valuation & Price Variance',
        subtitle: 'Stock valuation and PO vs Invoice price variance',
        keywords: 'mb52 valuation variance finance cost price',
        icon: <BarChart3 className="w-4 h-4 text-slate-600" />,
        onSelect: () => onNavigateTab('valuation'),
      });
    }

    if (isAdmin) {
      items.push(
        {
          id: 'mod-users',
          section: 'Transactions & T-Codes',
          tcode: 'SU01',
          title: 'User & Login Access',
          subtitle: 'Manage operator accounts, roles & password alerts',
          keywords: 'su01 users access roles permissions password admin',
          icon: <UserCog className="w-4 h-4 text-slate-600" />,
          onSelect: () => onNavigateTab('users'),
        },
        {
          id: 'mod-settings',
          section: 'Transactions & T-Codes',
          tcode: 'CONF',
          title: 'System Settings & Backups',
          subtitle: 'PO PDF retention, backups, export & company reset',
          keywords: 'settings backup restore retention cleanup reset',
          icon: <Settings className="w-4 h-4 text-slate-600" />,
          onSelect: () => onNavigateTab('settings'),
        }
      );
    }

    return items;
  }, [activeRoles, isAdmin, onNavigateTab]);

  const movementCommands = useMemo<CommandItem[]>(() => {
    const allowed = new Set<StoreMovementMode>();
    if (isAdmin) {
      [
        'inward',
        'quality_approval',
        'outward',
        'fg_transfer',
        'warehouse_ops',
        'internal_bloc',
        'supplier_return',
        'scrap',
      ].forEach((m) => allowed.add(m as StoreMovementMode));
    } else {
      if (hasRole(activeRoles, 'store')) {
        allowed.add('inward');
        allowed.add('outward');
        allowed.add('internal_bloc');
        allowed.add('supplier_return');
      }
      if (hasRole(activeRoles, 'quality')) {
        allowed.add('quality_approval');
        allowed.add('internal_bloc');
        allowed.add('scrap');
      }
      if (hasRole(activeRoles, 'production')) {
        allowed.add('outward');
        allowed.add('fg_transfer');
        allowed.add('internal_bloc');
        allowed.add('scrap');
      }
      if (hasRole(activeRoles, 'warehouse')) {
        allowed.add('fg_transfer');
        allowed.add('warehouse_ops');
        allowed.add('internal_bloc');
        allowed.add('scrap');
      }
    }
    if (!canApproveQuality) {
      allowed.delete('quality_approval');
    }

    const list: CommandItem[] = [];
    if (allowed.has('inward')) {
      list.push({
        id: 'mvt-101',
        section: 'Shop-Floor Movements',
        tcode: '101',
        title: '101 · Inward Receipt → MPKS / QUAL INS',
        subtitle: 'Receive supplier GRN against PO or without PO',
        keywords: '101 inward grn receipt mpks po supplier',
        icon: <ArrowDownToLine className="w-4 h-4 text-emerald-700" />,
        onSelect: () => onNavigateMovementMode('inward'),
      });
    }
    if (allowed.has('quality_approval')) {
      list.push({
        id: 'mvt-321',
        section: 'Shop-Floor Movements',
        tcode: 'QA32',
        title: '321 / 350 · Quality Gate Approval & Rejection',
        subtitle: 'Approve or reject MPKS & MPKP QUAL INS balances',
        keywords: '321 350 qa32 quality inspection gate iql qc',
        icon: <ClipboardCheck className="w-4 h-4 text-teal-700" />,
        onSelect: () => onNavigateMovementMode('quality_approval'),
      });
    }
    if (allowed.has('outward')) {
      list.push({
        id: 'mvt-261',
        section: 'Shop-Floor Movements',
        tcode: '261/262',
        title: '261 / 262 · Issue MPKS ↔ MPKP Return',
        subtitle: 'Issue RM to Production floor or return surplus to Store',
        keywords: '261 262 outward issue production mpks mpkp return',
        icon: <ArrowUpFromLine className="w-4 h-4 text-red-700" />,
        onSelect: () => onNavigateMovementMode('outward'),
      });
    }
    if (allowed.has('fg_transfer')) {
      list.push({
        id: 'mvt-131',
        section: 'Shop-Floor Movements',
        tcode: '131/311',
        title: '131 / 311 · FG Receipt & Transfer to MPKW',
        subtitle: 'Receive FG to MPKP QI or transfer QC-passed FG to Warehouse',
        keywords: '131 311 fg finished good mpkp mpkw transfer',
        icon: <Factory className="w-4 h-4 text-indigo-700" />,
        onSelect: () => onNavigateMovementMode('fg_transfer'),
      });
    }
    if (allowed.has('warehouse_ops')) {
      list.push({
        id: 'mvt-601',
        section: 'Shop-Floor Movements',
        tcode: '601/651',
        title: '601 / 651 · Warehouse Dispatch & Customer Return',
        subtitle: 'Dispatch FG from MPKW or log customer sales returns',
        keywords: '601 651 dispatch customer return mpkw warehouse',
        icon: <Truck className="w-4 h-4 text-emerald-700" />,
        onSelect: () => onNavigateMovementMode('warehouse_ops'),
      });
    }
    if (allowed.has('internal_bloc')) {
      list.push({
        id: 'mvt-344',
        section: 'Shop-Floor Movements',
        tcode: '344/343',
        title: '344 / 343 · Bloc Loc Quarantine & Release',
        subtitle: 'Move stock between Unrestricted and Bloc Loc',
        keywords: '344 343 bloc loc hold quarantine release',
        icon: <ArrowLeftRight className="w-4 h-4 text-amber-700" />,
        onSelect: () => onNavigateMovementMode('internal_bloc'),
      });
    }
    if (allowed.has('supplier_return')) {
      list.push({
        id: 'mvt-122',
        section: 'Shop-Floor Movements',
        tcode: '122',
        title: '122 · Vendor Return from MPKS Bloc Loc',
        subtitle: 'Ship rejected RM back to vendor with debit slip',
        keywords: '122 vendor supplier return rejected mpks',
        icon: <Undo2 className="w-4 h-4 text-rose-700" />,
        onSelect: () => onNavigateMovementMode('supplier_return'),
      });
    }
    if (allowed.has('scrap')) {
      list.push({
        id: 'mvt-551',
        section: 'Shop-Floor Movements',
        tcode: '551',
        title: '551 · Scrap Disposal Write-Off',
        subtitle: 'Write off damaged stock from Unrestricted or Bloc Loc',
        keywords: '551 scrap disposal write off',
        icon: <Flame className="w-4 h-4 text-rose-700" />,
        onSelect: () => onNavigateMovementMode('scrap'),
      });
    }

    return list;
  }, [activeRoles, isAdmin, canApproveQuality, onNavigateMovementMode]);

  const trimmedQuery = query.trim().toLowerCase();

  const filteredResults = useMemo<CommandItem[]>(() => {
    const baseCommands = [...moduleCommands, ...movementCommands];

    if (!trimmedQuery) {
      return [...moduleCommands.slice(0, 8), ...movementCommands.slice(0, 5)];
    }

    const matchedBase = baseCommands.filter(
      (item) =>
        item.tcode.toLowerCase().includes(trimmedQuery) ||
        item.title.toLowerCase().includes(trimmedQuery) ||
        item.subtitle.toLowerCase().includes(trimmedQuery) ||
        item.keywords.toLowerCase().includes(trimmedQuery)
    );

    const matchedOrders: CommandItem[] = [];

    if (hasRoleOrAdmin(activeRoles, 'planning', 'production', 'store', 'viewer')) {
      for (const plan of plannedOrders) {
        if (matchedOrders.length >= 8) break;
        if (
          plan.planOrderNumber.toLowerCase().includes(trimmedQuery) ||
          (plan.soNumber || '').toLowerCase().includes(trimmedQuery) ||
          plan.sku.toLowerCase().includes(trimmedQuery)
        ) {
          matchedOrders.push({
            id: `pld-${plan.id}`,
            section: 'Orders & POs',
            tcode: 'MD04',
            title: `${plan.planOrderNumber} · ${plan.sku}`,
            subtitle: `${formatNumber(plan.plannedQty)} ${plan.unit} · ${plan.soNumber || 'MTS Plan'}`,
            keywords: plan.planOrderNumber,
            icon: <Layers className="w-4 h-4 text-indigo-700" />,
            onSelect: () => onJumpToPlannedOrders(plan.planOrderNumber),
          });
        }
      }
    }

    if (hasRoleOrAdmin(activeRoles, 'production', 'planning', 'quality', 'warehouse', 'viewer')) {
      for (const prod of productionOrders) {
        if (matchedOrders.length >= 12) break;
        if (
          prod.prodOrderNumber.toLowerCase().includes(trimmedQuery) ||
          prod.planOrderNumber.toLowerCase().includes(trimmedQuery) ||
          prod.sku.toLowerCase().includes(trimmedQuery)
        ) {
          matchedOrders.push({
            id: `prd-${prod.id}`,
            section: 'Orders & POs',
            tcode: 'CO11N',
            title: `${prod.prodOrderNumber} · ${prod.sku}`,
            subtitle: `${formatNumber(prod.orderQty)} ${prod.unit} · Plan ${prod.planOrderNumber}`,
            keywords: prod.prodOrderNumber,
            icon: <PackageCheck className="w-4 h-4 text-amber-700" />,
            onSelect: () => onJumpToFgEntry(prod.prodOrderNumber),
          });
        }
      }
    }

    for (const so of salesOrders) {
      if (matchedOrders.length >= 16) break;
      if (
        so.soNumber.toLowerCase().includes(trimmedQuery) ||
        so.customer.toLowerCase().includes(trimmedQuery) ||
        so.sku.toLowerCase().includes(trimmedQuery)
      ) {
        matchedOrders.push({
          id: `so-${so.id}`,
          section: 'Orders & POs',
          tcode: 'COOIS',
          title: `${so.soNumber} · ${so.customer}`,
          subtitle: `${so.sku} · ${formatNumber(so.orderedQty)} ${so.unit} · Due ${so.deliveryDate}`,
          keywords: so.soNumber,
          icon: <ShoppingBag className="w-4 h-4 text-red-700" />,
          onSelect: () => onJumpToMonitor(so.soNumber),
        });
      }
    }

    if (hasRoleOrAdmin(activeRoles, 'planning', 'store')) {
      for (const po of purchaseOrders) {
        if (matchedOrders.length >= 20) break;
        if (
          po.poNumber.toLowerCase().includes(trimmedQuery) ||
          po.supplier.toLowerCase().includes(trimmedQuery)
        ) {
          matchedOrders.push({
            id: `po-${po.id}`,
            section: 'Orders & POs',
            tcode: 'ME21N',
            title: `${po.poNumber} · ${po.supplier}`,
            subtitle: `${po.status} · ${po.items.length} item(s) · Dated ${po.orderDate}`,
            keywords: po.poNumber,
            icon: <CalendarRange className="w-4 h-4 text-slate-700" />,
            onSelect: () => onJumpToPo(po.id),
          });
        }
      }
    }

    const matchedMaterials: CommandItem[] = [];
    for (const mat of materials) {
      if (matchedMaterials.length >= 8) break;
      if (
        mat.sku.toLowerCase().includes(trimmedQuery) ||
        mat.name.toLowerCase().includes(trimmedQuery)
      ) {
        matchedMaterials.push({
          id: `mat-${mat.id}`,
          section: 'Materials',
          tcode: mat.materialCategory === 'FG' ? 'FG' : 'RM',
          title: `${mat.sku} · ${mat.name}`,
          subtitle: `MPKS ${formatNumber(mat.currentStock)} ${mat.unit} · MPKP ${formatNumber(mat.mpkpUnrestrictedQty || 0)} · MPKW ${formatNumber(mat.mpkwUnrestrictedQty || 0)}`,
          keywords: `${mat.sku} ${mat.name}`,
          icon: <Boxes className="w-4 h-4 text-slate-600" />,
          onSelect: () => onQuickMaterialAction(mat),
        });
      }
    }

    return [...matchedBase, ...matchedOrders, ...matchedMaterials];
  }, [
    trimmedQuery,
    moduleCommands,
    movementCommands,
    activeRoles,
    plannedOrders,
    productionOrders,
    salesOrders,
    purchaseOrders,
    materials,
    onJumpToPlannedOrders,
    onJumpToFgEntry,
    onJumpToMonitor,
    onJumpToPo,
    onQuickMaterialAction,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [trimmedQuery]);

  useEffect(() => {
    if (!isOpen) return;
    const container = listRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(`[data-cmd-index="${selectedIndex}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex, isOpen]);

  if (!isOpen) return null;

  const groupedSections = (
    ['Transactions & T-Codes', 'Shop-Floor Movements', 'Orders & POs', 'Materials'] as const
  )
    .map((sec) => ({
      section: sec,
      items: filteredResults.filter((item) => item.section === sec),
    }))
    .filter((group) => group.items.length > 0);

  let runningIndex = 0;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        filteredResults.length === 0 ? 0 : (prev + 1) % filteredResults.length
      );
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        filteredResults.length === 0
          ? 0
          : (prev - 1 + filteredResults.length) % filteredResults.length
      );
      return;
    }
    if (e.key === 'Enter' && filteredResults[selectedIndex]) {
      e.preventDefault();
      filteredResults[selectedIndex].onSelect();
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-start justify-center pt-[10vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Command and T-Code Launcher"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Command Input Header */}
        <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-3 bg-white">
          <Search className="w-4 h-4 text-slate-500 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump by SAP T-Code (VA01, MD04, CO11N, COOIS, ME21N, 101, 321), SKU, or SO/PLD/PRD/PO..."
            className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1 text-slate-400 hover:text-slate-700 rounded"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-500 bg-slate-100 border border-slate-200 rounded">
            ESC
          </kbd>
        </div>

        {/* Results List */}
        <div ref={listRef} className="max-h-[58vh] overflow-y-auto divide-y divide-slate-100">
          {filteredResults.length === 0 ? (
            <div className="py-12 px-6 text-center">
              <div className="text-sm font-medium text-slate-800">
                No matching T-Codes, orders, or materials for &ldquo;{query}&rdquo;
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Try entering a transaction code (MMBE, VA01, MD04, CO11N, COOIS, ME21N), movement
                code (101, 261, 321, 551), SKU, or order number.
              </div>
            </div>
          ) : (
            groupedSections.map((group) => (
              <div key={group.section} className="py-2">
                <div className="px-4 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {group.section}
                </div>
                <div className="px-2 space-y-0.5">
                  {group.items.map((item) => {
                    const idx = runningIndex;
                    runningIndex += 1;
                    const isSelected = idx === selectedIndex;

                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-cmd-index={idx}
                        onMouseEnter={() => setSelectedIndex(idx)}
                        onClick={() => {
                          item.onSelect();
                          onClose();
                        }}
                        className={`w-full text-left px-3 py-2 rounded-lg flex items-center justify-between gap-3 transition-colors ${
                          isSelected
                            ? 'bg-[#0B1220] text-white'
                            : 'text-slate-800 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 border ${
                              isSelected
                                ? 'bg-slate-800 border-slate-700 text-red-400'
                                : 'bg-slate-50 border-slate-200'
                            }`}
                          >
                            {item.icon}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`font-mono text-[11px] font-semibold shrink-0 ${
                                  isSelected ? 'text-red-400' : 'text-red-700'
                                }`}
                              >
                                {item.tcode}
                              </span>
                              <span className="text-xs font-semibold truncate">{item.title}</span>
                            </div>
                            <div
                              className={`text-[11px] truncate mt-0.5 ${
                                isSelected ? 'text-slate-300' : 'text-slate-500'
                              }`}
                            >
                              {item.subtitle}
                            </div>
                          </div>
                        </div>
                        <ArrowRight
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isSelected ? 'text-red-400' : 'text-slate-300'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer Shortcuts Hint */}
        <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1 py-0.5 font-mono text-[10px] bg-white border border-slate-200 rounded">
                ↑↓
              </kbd>
              <span>Navigate</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="inline-flex items-center px-1 py-0.5 font-mono text-[10px] bg-white border border-slate-200 rounded">
                <CornerDownLeft className="w-2.5 h-2.5" />
              </kbd>
              <span>Open</span>
            </span>
          </div>
          <span className="font-mono text-[10px] text-slate-400">
            Role-Filtered SAP T-Code Navigator
          </span>
        </div>
      </div>
    </div>
  );
};
