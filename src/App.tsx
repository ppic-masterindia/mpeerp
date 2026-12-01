import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Boxes,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Factory,
  FileSpreadsheet,
  KeyRound,
  Layers,
  List,
  Lock,
  LogOut,
  Menu,
  PackageCheck,
  PackagePlus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Truck,
  UserCircle2,
  UserCog,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import { AuditLedger } from './components/AuditLedger';
import {
  BillOfMaterialPanel,
  ImportedBomRowInput,
  SaveBomItemPayload,
  UpdateBomDescriptionPayload,
} from './components/BillOfMaterialPanel';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { ConfirmModal } from './components/ConfirmModal';
import { AdminNotificationCenter } from './components/AdminNotificationCenter';
import { FirstAdminSetup } from './components/FirstAdminSetup';
import {
  FgProductionEntryPanel,
  PostFgConfirmationPayload,
} from './components/FgProductionEntryPanel';
import { InventoryTable } from './components/InventoryTable';
import { LoginModal } from './components/LoginModal';
import { MaterialModal } from './components/MaterialModal';
import { MaterialsList } from './components/MaterialsList';
import {
  CreateMpkwReservationPayload,
  MpkwReserveModal,
  UpdateMpkwReservationPayload,
} from './components/MpkwReserveModal';
import { OrderMonitorPanel } from './components/OrderMonitorPanel';
import {
  CreatePlannedOrderPayload,
  PlannedOrderPanel,
  ReleaseToProductionPayload,
  UpdatePlannedOrderPayload,
} from './components/PlannedOrderPanel';
import {
  CreatePoPayload,
  PlanningOrdersPanel,
  SaveSupplierProfilePayload,
} from './components/PlanningOrdersPanel';
import { PoDeliveryTrackerPanel } from './components/PoDeliveryTrackerPanel';
import { ParsedPriceUpdate, ParsedStockUpdate } from './components/PriceUploadPanel';
import {
  QualityApprovalModal,
  QualityApprovalPayload,
} from './components/QualityApprovalModal';
import { RejectModal } from './components/RejectModal';
import { ReturnSupplierModal } from './components/ReturnSupplierModal';
import {
  CreateSalesOrderPayload,
  SalesOrderPanel,
  SaveCustomerProfilePayload,
} from './components/SalesOrderPanel';
import { SettingsPanel } from './components/SettingsPanel';
import {
  FgMovementPayload,
  InwardOutwardBatchPayload,
  StoreMovementMode,
  StoreMovementWorkflow,
  WarehouseMovementPayload,
} from './components/StoreMovementWorkflow';
import { UserManagement } from './components/UserManagement';
import { ValuationReport } from './components/ValuationReport';
import { APPROVED_CUSTOMERS, ROLE_META } from './data/publicSeedData';
import {
  AdminNotification,
  AppTab,
  BomItem,
  CustomerProfile,
  FactoryLocationCode,
  FgConfirmation,
  MaterialCategory,
  PersistedStoreState,
  PlannedOrder,
  ProductionOrder,
  PurchaseOrder,
  RawMaterial,
  Role,
  SalesOrder,
  SupplierProfile,
  ToastMessage,
  Transaction,
  UnitType,
  UserAccount,
  WarehouseReservation,
} from './types/inventory';
import { getUserRoles, hasRole, hasRoleOrAdmin, pickPrimaryRole } from './utils/accessControl';
import { computeOrderTaxes } from './utils/gstUtils';
import { isFinishedGood } from './utils/locations';
import { buildLatestFgSalesPriceMap, resolveMaterialUnitPrice } from './utils/valuation';
import {
  detectCatalogAndBomMismatches,
  normalizeItemCode,
} from './utils/materialMismatches';
import {
  computePlannedOrderMetrics,
  computeProductionOrderMetrics,
  computeSalesOrderMetrics,
} from './utils/orderMetrics';
import { generateCompactOrderNumber } from './utils/orderNumbers';
import {
  DEFAULT_PO_RETENTION_MONTHS,
  clearLocalLoginDataAsync,
  clearCompanyDataAsync,
  createUniqueId,
  formatTimestamp,
  initStoreStateAsync,
  pruneExpiredPurchaseOrders,
  replaceStoreStateAsync,
  resetStoreStateAsync,
  syncStoreStateAsync,
} from './utils/storage';
import {
  changeServerPassword,
  checkServerRevision,
  createServerUser,
  deleteServerUser,
  fetchServerState,
  getServerRevision,
  getServerStatus,
  loginToServer,
  logoutFromServer,
  setServerUserActive,
  setupServerAdmin,
  updateServerUser,
  uploadBomWorkbook,
  ServerApiError,
} from './utils/serverApi';

const TAB_TITLES: Record<AppTab, string> = {
  inventory: 'Master Inventory',
  sales_orders: 'Sales Orders',
  planned_orders: 'Planned Orders & MRP Release',
  fg_entry: 'FG Production Entry',
  order_monitor: 'Order & FG Production Monitor',
  bom: 'Bill of Material',
  materials_list: 'Materials List',
  planning_po: 'Purchase Orders',
  po_tracker: 'PO Delivery Tracker',
  store_movement: 'ERP Location Movements',
  ledger: 'Transaction Audit Ledger',
  valuation: 'Valuation & Variance Report',
  users: 'User & Login Access',
  notifications: 'Admin Notification Center',
  settings: 'System Settings & Backups',
};

const TAB_TCODES: Record<AppTab, string> = {
  inventory: 'MMBE',
  sales_orders: 'VA01',
  planned_orders: 'MD04',
  fg_entry: 'CO11N',
  order_monitor: 'COOIS',
  bom: 'CS03',
  materials_list: 'MM60',
  planning_po: 'ME21N',
  po_tracker: 'ME2N',
  store_movement: 'MIGO',
  ledger: 'MB51',
  valuation: 'MB52',
  users: 'SU01',
  notifications: 'ALRT',
  settings: 'CONF',
};


const EMPTY_STORE: PersistedStoreState = {
  materials: [],
  transactions: [],
  users: [],
  notifications: [],
  purchaseOrders: [],
  salesOrders: [],
  plannedOrders: [],
  productionOrders: [],
  fgConfirmations: [],
  customerProfiles: [],
  supplierProfiles: [],
  bomItems: [],
  activeRole: null,
  activeUserId: null,
  poRetentionMonths: DEFAULT_PO_RETENTION_MONTHS,
  poAutoDeleteEnabled: true,
};

export default function App() {
  const [store, setStore] = useState<PersistedStoreState>(EMPTY_STORE);
  const [isHydrated, setIsHydrated] = useState(false);
  const [serverSetupRequired, setServerSetupRequired] = useState(false);
  const prevStoreRef = useRef<PersistedStoreState | null>(null);
  const skipNextSyncRef = useRef(false);
  const notificationsRef = useRef<HTMLDivElement | null>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('inventory');
  const [preselectedMatId, setPreselectedMatId] = useState<string | undefined>(undefined);
  const [planOrderJumpFilter, setPlanOrderJumpFilter] = useState<string>('');
  const [salesOrderJumpTarget, setSalesOrderJumpTarget] = useState<{
    soNumber: string;
    nonce: number;
  } | null>(null);
  const [fgEntryJumpProdNumber, setFgEntryJumpProdNumber] = useState<string | undefined>(undefined);
  const [monitorJumpFilter, setMonitorJumpFilter] = useState<string>('');
  const [isRoleSwitcherOpen, setIsRoleSwitcherOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarOpen, setIsDesktopSidebarOpen] = useState(true);
  const [isMaterialModalOpen, setIsMaterialModalOpen] = useState(false);
  const [editingMaterial, setEditingMaterial] = useState<RawMaterial | null>(null);
  const [deletingMaterial, setDeletingMaterial] = useState<RawMaterial | null>(null);
  const [rejectingMaterial, setRejectingMaterial] = useState<RawMaterial | null>(null);
  const [returningMaterial, setReturningMaterial] = useState<RawMaterial | null>(null);
  const [reservingMaterialId, setReservingMaterialId] = useState<string | null>(null);
  const [approvingQualityTarget, setApprovingQualityTarget] = useState<{
    material: RawMaterial;
    location: FactoryLocationCode;
  } | null>(null);
  const [initialQualityLocation, setInitialQualityLocation] = useState<'MPKS' | 'MPKP'>('MPKS');
  const [deletingUser, setDeletingUser] = useState<UserAccount | null>(null);
  const [storeMovementMode, setStoreMovementMode] = useState<StoreMovementMode>('inward');
  const [prefilledPo, setPrefilledPo] = useState<PurchaseOrder | null>(null);
  const [editingPoIdForNav, setEditingPoIdForNav] = useState<string | null>(null);
  const [inspectingPoIdForNav, setInspectingPoIdForNav] = useState<string | null>(null);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [isClearDataConfirmOpen, setIsClearDataConfirmOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const fgSalesPriceMap = useMemo(
    () => buildLatestFgSalesPriceMap(store.salesOrders),
    [store.salesOrders]
  );

  const pushToast = (kind: ToastMessage['kind'], title: string, detail?: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, kind, title, detail }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const status = await getServerStatus();
        const loaded = await initStoreStateAsync();
        if (!active) return;
        prevStoreRef.current = loaded;
        skipNextSyncRef.current = true;
        setStore(loaded);
        setServerSetupRequired(status.setupRequired);
        setIsHydrated(true);
        if (
          loaded.lastPoCleanupAt &&
          typeof loaded.lastPoCleanupCount === 'number' &&
          loaded.lastPoCleanupCount > 0 &&
          Date.now() - new Date(loaded.lastPoCleanupAt).getTime() < 15000
        ) {
          const months = loaded.poRetentionMonths || DEFAULT_PO_RETENTION_MONTHS;
          pushToast(
            'info',
            `PO PDF Auto-Cleanup · Deleted ${loaded.lastPoCleanupCount} Expired PO(s)`,
            `Removed PO & PDF history older than ${months} months to conserve cloud storage space.`
          );
        }
      } catch (error) {
        if (!active) return;
        setStore(EMPTY_STORE);
        setIsHydrated(true);
        pushToast(
          'error',
          'ERP Server Unavailable',
          error instanceof Error ? error.message : 'Unable to connect to the ERP server.'
        );
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isHydrated) return;
    const intervalId = window.setInterval(() => {
      setStore((prev) => {
        if (prev.poAutoDeleteEnabled === false) return prev;
        const pruned = pruneExpiredPurchaseOrders(prev);
        return pruned.changed ? pruned.state : prev;
      });
    }, 60 * 60 * 1000);
    return () => window.clearInterval(intervalId);
  }, [isHydrated]);

  useEffect(() => {
    if (!isHydrated) return;
    if (skipNextSyncRef.current) {
      skipNextSyncRef.current = false;
      prevStoreRef.current = store;
      return;
    }
    const prev = prevStoreRef.current || EMPTY_STORE;
    prevStoreRef.current = store;
    syncStoreStateAsync(prev, store).then((res) => {
      if (!res.ok) {
        pushToast('error', 'Database Storage Error', res.error);
      }
    });
  }, [store, isHydrated]);

  const activeAccount = useMemo(() => {
    if (store.activeUserId) {
      const exact = store.users.find((u) => u.id === store.activeUserId && u.isActive);
      if (exact) return exact;
    }
    if (store.activeRole) {
      return store.users.find((u) => u.role === store.activeRole && u.isActive) || null;
    }
    return null;
  }, [store.users, store.activeUserId, store.activeRole]);

  const activeUser = activeAccount
    ? {
        id: activeAccount.id,
        role: activeAccount.role,
        roles: getUserRoles(activeAccount),
        name: activeAccount.name,
        title: activeAccount.position,
        employeeCode: activeAccount.employeeCode,
        department: activeAccount.department,
      }
    : null;

  useEffect(() => {
    if (!isHydrated || !activeUser) return;
    let active = true;
    let checking = false;
    const intervalId = window.setInterval(async () => {
      if (checking) return;
      checking = true;
      try {
        const revision = await checkServerRevision();
        if (revision > getServerRevision()) {
          const remote = await fetchServerState();
          if (!active) return;
          const nextState = {
            ...remote.state,
            activeRole: activeUser.role,
            activeUserId: activeUser.id,
          };
          prevStoreRef.current = nextState;
          skipNextSyncRef.current = true;
          setStore(nextState);
        }
      } catch (error) {
        if (error instanceof ServerApiError && error.status === 401) {
          skipNextSyncRef.current = true;
          setStore(EMPTY_STORE);
        } else {
          pushToast(
            'error',
            'ERP Server Sync Failed',
            error instanceof Error ? error.message : 'Unable to refresh shared ERP data.'
          );
        }
      } finally {
        checking = false;
      }
    }, 5000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [isHydrated, activeUser?.id, activeUser?.role]);

  const isAdminForHooks = Boolean(activeUser?.roles.includes('admin'));
  const catalogMismatches = useMemo(
    () =>
      isHydrated && isAdminForHooks
        ? detectCatalogAndBomMismatches(store.materials, store.bomItems)
        : [],
    [isHydrated, isAdminForHooks, store.materials, store.bomItems]
  );

  useEffect(() => {
    if (!isNotificationsOpen && !isAccountMenuOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        isNotificationsOpen &&
        notificationsRef.current &&
        !notificationsRef.current.contains(event.target as Node)
      ) {
        setIsNotificationsOpen(false);
      }
      if (
        isAccountMenuOpen &&
        accountMenuRef.current &&
        !accountMenuRef.current.contains(event.target as Node)
      ) {
        setIsAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsNotificationsOpen(false);
        setIsAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isNotificationsOpen, isAccountMenuOpen]);

  useEffect(() => {
    const handleCommandShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleCommandShortcut);
    return () => window.removeEventListener('keydown', handleCommandShortcut);
  }, []);

  const canUserApproveQuality = (user: { role: Role; roles?: Role[] }) =>
    hasRoleOrAdmin(getUserRoles(user), 'quality');

  const handleLoginUser = async (username: string, password: string) => {
    const session = await loginToServer(username, password);
    const user = session.user;
    const uRoles = getUserRoles(user);
    const nextState = {
      ...session.state,
      activeRole: user.role,
      activeUserId: user.id,
    };
    prevStoreRef.current = nextState;
    skipNextSyncRef.current = true;
    setStore(nextState);
    setIsRoleSwitcherOpen(false);
    setIsNotificationsOpen(false);
    setIsAccountMenuOpen(false);
    setIsMobileSidebarOpen(false);
    setPrefilledPo(null);

    const canAccessTab = (tab: AppTab): boolean => {
      if (
        tab === 'inventory' ||
        tab === 'order_monitor' ||
        tab === 'ledger' ||
        tab === 'materials_list' ||
        tab === 'bom'
      ) {
        return true;
      }
      if (tab === 'sales_orders') {
        return hasRoleOrAdmin(uRoles, 'planning', 'production', 'warehouse', 'viewer');
      }
      if (tab === 'planned_orders') {
        return hasRoleOrAdmin(uRoles, 'planning', 'production', 'store', 'viewer');
      }
      if (tab === 'fg_entry') {
        return hasRoleOrAdmin(uRoles, 'production', 'planning', 'quality', 'warehouse', 'viewer');
      }
      if (tab === 'planning_po') {
        return hasRoleOrAdmin(uRoles, 'planning', 'store');
      }
      if (tab === 'po_tracker') {
        return hasRoleOrAdmin(uRoles, 'planning', 'store', 'viewer');
      }
      if (tab === 'store_movement') {
        return hasRoleOrAdmin(uRoles, 'store', 'quality', 'production', 'warehouse');
      }
      if (tab === 'valuation') {
        return hasRoleOrAdmin(uRoles, 'planning');
      }
      if (tab === 'users' || tab === 'notifications' || tab === 'settings') {
        return uRoles.includes('admin');
      }
      return true;
    };

    if (!canAccessTab(activeTab)) {
      if (hasRole(uRoles, 'planning')) setActiveTab('planning_po');
      else if (hasRole(uRoles, 'production')) setActiveTab('fg_entry');
      else setActiveTab('inventory');
    }

    if (activeTab === 'store_movement') {
      if (hasRole(uRoles, 'admin', 'store')) {
        // Keep current mode or default inward
      } else if (hasRole(uRoles, 'quality')) {
        setStoreMovementMode('quality_approval');
      } else if (hasRole(uRoles, 'production')) {
        setStoreMovementMode('fg_transfer');
      } else if (hasRole(uRoles, 'warehouse')) {
        setStoreMovementMode('warehouse_ops');
      }
    }

    const roleSummary = uRoles.map((r) => ROLE_META[r].shortLabel).join(' + ');
    pushToast(
      'info',
      `Signed in as ${user.name}`,
      `${user.position} · ${roleSummary}`
    );

    if (uRoles.includes('admin')) {
      const unread = store.notifications.filter((n) => !n.read);
      if (unread.length > 0) {
        const latest = unread[0];
        const latestSummary =
          latest.title ||
          (latest.type === 'PASSWORD_CHANGED'
            ? `${latest.userName} (${latest.username}) changed password`
            : 'Open Notification Center to review');
        pushToast(
          'warning',
          `${unread.length} Unread Admin Notification${unread.length > 1 ? 's' : ''}`,
          `Latest: ${latestSummary}`
        );
      }
    }
  };

  const handleInitialAdminSetup = async (
    name: string,
    username: string,
    password: string,
    initialState: PersistedStoreState,
    setupToken?: string
  ) => {
    const session = await setupServerAdmin(
      { name, username },
      password,
      { ...initialState, users: [], activeRole: null, activeUserId: null },
      setupToken
    );
    try {
      await clearLocalLoginDataAsync();
    } catch (error) {
      pushToast(
        'warning',
        'Old Browser Logins Not Cleared',
        error instanceof Error ? error.message : 'Remove old login data from this browser manually.'
      );
    }
    const nextState = {
      ...session.state,
      activeRole: session.user.role,
      activeUserId: session.user.id,
    };
    prevStoreRef.current = nextState;
    skipNextSyncRef.current = true;
    setStore(nextState);
    setServerSetupRequired(false);
  };

  const handleSignOut = () => {
    setIsNotificationsOpen(false);
    setIsAccountMenuOpen(false);
    setIsChangePasswordOpen(false);
    skipNextSyncRef.current = true;
    setStore(EMPTY_STORE);
    setActiveTab('inventory');
    logoutFromServer().catch((error) => {
      pushToast(
        'error',
        'Sign Out Failed',
        error instanceof Error ? error.message : 'Unable to end the server session.'
      );
    });
  };

  const handleRefreshApp = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    setIsNotificationsOpen(false);
    setIsAccountMenuOpen(false);
    try {
      const pruned = pruneExpiredPurchaseOrders(store);
      const nextToSave = pruned.changed ? pruned.state : store;
      await syncStoreStateAsync(prevStoreRef.current || EMPTY_STORE, nextToSave);
    } catch {
      // Proceed with reload even if sync returns early
    }
    window.location.reload();
  };

  const handleChangePassword = async ({
    userId,
    currentPassword,
    newPassword,
  }: {
    userId: string;
    currentPassword: string;
    newPassword: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    const targetUser = store.users.find((u) => u.id === userId);
    if (!targetUser || !activeUser || targetUser.id !== activeUser.id) {
      return { ok: false, error: 'Only the signed-in operator can change their password.' };
    }
    if (newPassword.trim().length < 12) {
      return { ok: false, error: 'New password must be at least 12 characters.' };
    }
    if (newPassword.trim() === currentPassword) {
      return { ok: false, error: 'New password must be different from your current password.' };
    }
    try {
      await changeServerPassword(currentPassword, newPassword.trim());
      const notification: AdminNotification = {
        id: createUniqueId('NTF'),
        type: 'PASSWORD_CHANGED',
        userId: targetUser.id,
        userName: targetUser.name,
        employeeCode: targetUser.employeeCode,
        username: targetUser.username,
        userRole: targetUser.role,
        userPosition: targetUser.position,
        timestamp: new Date().toISOString(),
        read: false,
      };
      setStore((prev) => ({ ...prev, notifications: [notification, ...prev.notifications] }));
      pushToast('success', 'Password Updated', `${targetUser.name} · Plant Admin notified`);
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Unable to update password.',
      };
    }
  };

  const handleMarkNotificationRead = (notificationId: string) => {
    setStore((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === notificationId ? { ...n, read: true } : n
      ),
    }));
  };

  const handleMarkAllNotificationsRead = () => {
    setStore((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.read ? n : { ...n, read: true })),
    }));
  };

  const handleClearNotifications = () => {
    setStore((prev) => ({
      ...prev,
      notifications: [],
    }));
    setIsNotificationsOpen(false);
  };

  const handleSaveMaterial = (
    payload: {
      sku: string;
      name: string;
      grade: string;
      materialCategory?: MaterialCategory;
      currentStock: number;
      qualityInspectionQty: number;
      unit: UnitType;
      minReorderLevel?: number;
      binLocation: string;
      blocLocQty: number;
      unitPrice: number;
      hsnCode?: string;
      gstRate?: number;
    },
    overrideReason?: string,
    keepOpen?: boolean,
    bomQtyEdits?: Record<string, number>
  ) => {
    if (!activeUser || !activeUser.roles.includes('admin')) return;
    const now = new Date().toISOString();
    const resolvedCategory: MaterialCategory =
      payload.materialCategory ||
      (payload.sku.toUpperCase().startsWith('FG-') ? 'FG' : 'RM');

    const normalizedMsl =
      typeof payload.minReorderLevel === 'number' && payload.minReorderLevel > 0
        ? Number(payload.minReorderLevel.toFixed(2))
        : undefined;
    const sanitizedPayload = {
      ...payload,
      minReorderLevel: normalizedMsl,
    };

    if (editingMaterial) {
      const stockChanged = sanitizedPayload.currentStock !== editingMaterial.currentStock;
      const oldSkuUpper = editingMaterial.sku.trim().toUpperCase();
      const updatedMaterials = store.materials.map((m) =>
        m.id === editingMaterial.id
          ? {
              ...m,
              ...sanitizedPayload,
              materialCategory: resolvedCategory,
              lastUpdatedBy: activeUser.name,
              lastUpdatedAt: now,
            }
          : m
      );

      // Auto-sync RM/FG Code, Description, UOM, and Admin BOM Consumption edits into Bill of Material
      let bomSyncedCount = 0;
      const updatedBomItems = store.bomItems.map((b) => {
        const matchesFg =
          b.fgMaterialId === editingMaterial.id || b.fgCode.toUpperCase() === oldSkuUpper;
        const matchesRm =
          b.rmMaterialId === editingMaterial.id || b.rmCode.toUpperCase() === oldSkuUpper;
        const editedQty = bomQtyEdits?.[b.id];

        if (!matchesFg && !matchesRm && editedQty === undefined) {
          return b;
        }

        const nextItem: BomItem = { ...b };
        let touched = false;

        if (matchesFg) {
          if (
            nextItem.fgMaterialId !== editingMaterial.id ||
            nextItem.fgCode !== payload.sku ||
            nextItem.fgDescription !== payload.name
          ) {
            nextItem.fgMaterialId = editingMaterial.id;
            nextItem.fgCode = payload.sku;
            nextItem.fgDescription = payload.name;
            touched = true;
          }
        }
        if (matchesRm) {
          if (
            nextItem.rmMaterialId !== editingMaterial.id ||
            nextItem.rmCode !== payload.sku ||
            nextItem.rmDescription !== payload.name ||
            nextItem.uom !== payload.unit
          ) {
            nextItem.rmMaterialId = editingMaterial.id;
            nextItem.rmCode = payload.sku;
            nextItem.rmDescription = payload.name;
            nextItem.uom = payload.unit;
            touched = true;
          }
        }
        if (editedQty !== undefined && editedQty !== nextItem.qtyPerUnit) {
          nextItem.qtyPerUnit = editedQty;
          touched = true;
        }

        if (touched) {
          bomSyncedCount += 1;
          nextItem.updatedBy = activeUser.name;
          nextItem.updatedAt = now;
          return nextItem;
        }
        return b;
      });

      let nextTransactions = store.transactions;
      if (stockChanged) {
        const overrideTxn: Transaction = {
          id: createUniqueId('TXN'),
          timestamp: now,
          type: 'OVERRIDE',
          movementCode: payload.currentStock >= editingMaterial.currentStock ? '701' : '702',
          factoryLocation: 'MPKS',
          fromLocation: 'MPKS / UNRESTRICTED',
          toLocation: 'MPKS / UNRESTRICTED',
          materialId: editingMaterial.id,
          sku: payload.sku,
          materialName: payload.name,
          quantity: Math.abs(payload.currentStock - editingMaterial.currentStock),
          unit: payload.unit,
          previousStock: editingMaterial.currentStock,
          resultingStock: payload.currentStock,
          reference: `AUD-${now.slice(0, 10).replace(/-/g, '')}`,
          counterparty: 'Admin Direct Stock Override',
          batchOrLot: payload.binLocation,
          remarks: overrideReason || 'Admin physical stock adjustment',
          operatorName: activeUser.name,
          operatorRole: activeUser.role,
        };
        nextTransactions = [overrideTxn, ...store.transactions];
      }

      setStore((prev) => ({
        ...prev,
        materials: updatedMaterials,
        bomItems: updatedBomItems,
        transactions: nextTransactions,
      }));
      const remainingMismatches = detectCatalogAndBomMismatches(
        updatedMaterials,
        updatedBomItems
      );
      pushToast(
        'success',
        stockChanged ? 'Master Updated & Stock Overridden' : 'Master Material Updated',
        `${payload.sku} · ${payload.name}${
          bomSyncedCount > 0 ? ` · Synced ${bomSyncedCount} BOM line(s)` : ''
        }`
      );
      if (remainingMismatches.length > 0) {
        pushToast(
          'warning',
          `${remainingMismatches.length} Catalog Mismatch${remainingMismatches.length > 1 ? 'es' : ''} Detected`,
          remainingMismatches[0].title
        );
      }
    } else {
      const newMatId = createUniqueId('MAT');
      const newMaterial: RawMaterial = {
        id: newMatId,
        ...sanitizedPayload,
        materialCategory: resolvedCategory,
        mpkpUnrestrictedQty: 0,
        mpkpQualInsQty: 0,
        mpkpBlocLocQty: 0,
        mpkwUnrestrictedQty: 0,
        mpkwBlocLocQty: 0,
        mpkwReturnQty: 0,
        lastUpdatedBy: activeUser.name,
        lastUpdatedAt: now,
      };
      const openingTxn: Transaction = {
        id: createUniqueId('TXN'),
        timestamp: now,
        type: 'INWARD',
        movementCode: '561',
        factoryLocation: 'MPKS',
        fromLocation: 'OPENING',
        toLocation: 'MPKS / UNRESTRICTED',
        materialId: newMatId,
        sku: payload.sku,
        materialName: payload.name,
        quantity: payload.currentStock,
        unit: payload.unit,
        previousStock: 0,
        resultingStock: payload.currentStock,
        reference: 'OPENING-BAL',
        counterparty: 'Master Catalog Registration',
        batchOrLot: payload.binLocation,
        remarks: `Initial opening stock registered by Admin (${resolvedCategory})`,
        operatorName: activeUser.name,
        operatorRole: activeUser.role,
      };

      setStore((prev) => ({
        ...prev,
        materials: [newMaterial, ...prev.materials],
        transactions: payload.currentStock > 0 ? [openingTxn, ...prev.transactions] : prev.transactions,
      }));
      pushToast(
        'success',
        resolvedCategory === 'FG' ? 'New Finished Good Added' : 'New Raw Material Added',
        `${payload.sku} · ${payload.name}`
      );
    }

    if (!keepOpen) {
      setIsMaterialModalOpen(false);
    }
    setEditingMaterial(null);
  };

  const handleUpdateMaterialMsl = (materialId: string, nextMsl?: number) => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning', 'store', 'warehouse')) {
      return;
    }
    const target = store.materials.find((m) => m.id === materialId);
    if (!target) return;
    const normalizedMsl =
      typeof nextMsl === 'number' && Number.isFinite(nextMsl) && nextMsl > 0
        ? Number(nextMsl.toFixed(2))
        : undefined;
    const now = new Date().toISOString();
    setStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) =>
        m.id === materialId
          ? {
              ...m,
              minReorderLevel: normalizedMsl,
              lastUpdatedBy: activeUser.name,
              lastUpdatedAt: now,
            }
          : m
      ),
    }));
    pushToast(
      'success',
      normalizedMsl !== undefined ? 'MSL Updated' : 'MSL Cleared (Optional)',
      `${target.sku} · ${
        normalizedMsl !== undefined
          ? `Min Stock set to ${normalizedMsl} ${target.unit}`
          : 'Minimum stock threshold cleared'
      }`
    );
  };

  const handleConfirmDeleteMaterial = () => {
    if (!deletingMaterial || !activeUser || !activeUser.roles.includes('admin')) return;
    setStore((prev) => ({
      ...prev,
      materials: prev.materials.filter((m) => m.id !== deletingMaterial.id),
    }));
    pushToast(
      'warning',
      'Raw Material Removed',
      `${deletingMaterial.sku} removed from master inventory`
    );
    setDeletingMaterial(null);
  };

  const handlePostMovement = (
    payload: InwardOutwardBatchPayload
  ): { ok: boolean; error?: string } => {
    const isOutwardReverse = payload.type === 'OUTWARD' && Boolean(payload.reverse);

    if (!activeUser) {
      return { ok: false, error: 'Sign in required to execute material movements.' };
    }
    if (payload.type === 'INWARD' && !hasRoleOrAdmin(activeUser.roles, 'store')) {
      return {
        ok: false,
        error: 'Only Store Department or Admin can execute 101 Goods Inward receipts.',
      };
    }
    if (
      payload.type === 'OUTWARD' &&
      !isOutwardReverse &&
      !hasRoleOrAdmin(activeUser.roles, 'store')
    ) {
      return {
        ok: false,
        error: 'Only Store Department or Admin can issue 261 stock from MPKS to MPKP.',
      };
    }
    if (
      isOutwardReverse &&
      !hasRoleOrAdmin(activeUser.roles, 'store', 'production')
    ) {
      return {
        ok: false,
        error: 'Only Production, Store, or Admin can post 262 Production Returns to Store.',
      };
    }

    if (!payload.reference.trim()) {
      return {
        ok: false,
        error:
          payload.type === 'INWARD'
            ? 'Challan / Invoice Number is required.'
            : 'Production Batch / Work Order ID is required.',
      };
    }

    if (payload.type === 'INWARD' && !payload.counterparty.trim()) {
      return { ok: false, error: 'Supplier Name is required.' };
    }

    if (!payload.items || payload.items.length === 0) {
      return { ok: false, error: 'Add at least one raw material line item.' };
    }

    if (
      payload.type === 'INWARD' &&
      payload.items.some((item) => !item.poId) &&
      !payload.remarks.trim()
    ) {
      return {
        ok: false,
        error: 'Remarks are mandatory when inwarding material without a Purchase Order.',
      };
    }

    const materialMap = new Map(store.materials.map((m) => [m.id, m]));
    const cumulativeOutwardByMat = new Map<string, number>();

    for (let i = 0; i < payload.items.length; i += 1) {
      const item = payload.items[i];
      const target = materialMap.get(item.materialId);
      if (!target) {
        return { ok: false, error: `Line ${i + 1}: Selected raw material no longer exists.` };
      }
      if (item.quantity <= 0 || Number.isNaN(item.quantity)) {
        return {
          ok: false,
          error: `Line ${i + 1} (${target.sku}): Movement quantity must be greater than zero.`,
        };
      }
      if (payload.type === 'INWARD') {
        if (
          item.invoiceUnitPrice === undefined ||
          Number.isNaN(item.invoiceUnitPrice) ||
          item.invoiceUnitPrice < 0
        ) {
          return {
            ok: false,
            error: `Line ${i + 1} (${target.sku}): Invoice unit price must be zero or positive.`,
          };
        }
        if (
          item.rejectedQty !== undefined &&
          (Number.isNaN(item.rejectedQty) || item.rejectedQty < 0)
        ) {
          return {
            ok: false,
            error: `Line ${i + 1} (${target.sku}): Rejected quantity cannot be negative.`,
          };
        }
      } else if (!isOutwardReverse) {
        const prevRequested = cumulativeOutwardByMat.get(target.id) || 0;
        const nextRequested = Number((prevRequested + item.quantity).toFixed(2));
        if (nextRequested > target.currentStock) {
          return {
            ok: false,
            error: `Insufficient stock for ${target.sku}. Available: ${target.currentStock} ${target.unit}, Total requested: ${nextRequested} ${target.unit}.`,
          };
        }
        cumulativeOutwardByMat.set(target.id, nextRequested);
      }
    }

    const now = new Date();
    const chosenDate = payload.date
      ? new Date(`${payload.date}T${now.toTimeString().slice(0, 8)}`)
      : now;
    const timestamp = Number.isNaN(chosenDate.getTime()) ? now.toISOString() : chosenDate.toISOString();

    const runningState = new Map<
      string,
      {
        currentStock: number;
        qualityInspectionQty: number;
        blocLocQty: number;
        mpkpUnrestrictedQty: number;
        unitPrice: number;
      }
    >();
    store.materials.forEach((m) => {
      runningState.set(m.id, {
        currentStock: m.currentStock,
        qualityInspectionQty: m.qualityInspectionQty || 0,
        blocLocQty: m.blocLocQty || 0,
        mpkpUnrestrictedQty: m.mpkpUnrestrictedQty || 0,
        unitPrice: m.unitPrice,
      });
    });

    const newTxns: Transaction[] = [];
    let totalDocValue = 0;

    payload.items.forEach((item) => {
      const target = materialMap.get(item.materialId)!;
      const prevState = runningState.get(target.id)!;

      // Mandatory Quality Gate: 101 Inward posts into MPKS/QUAL INS first, NOT MPKS/UNRESTRICTED.
      const resultingStock =
        payload.type === 'INWARD'
          ? prevState.currentStock
          : isOutwardReverse
            ? Number((prevState.currentStock + item.quantity).toFixed(2))
            : Number((prevState.currentStock - item.quantity).toFixed(2));

      const nextQiQty =
        payload.type === 'INWARD'
          ? Number((prevState.qualityInspectionQty + item.quantity).toFixed(2))
          : prevState.qualityInspectionQty;

      // 261 credits MPKP/UNRESTRICTED; 262 deducts MPKP/UNRESTRICTED back to MPKS/UNRESTRICTED.
      const nextMpkpUnrestricted =
        payload.type === 'OUTWARD'
          ? isOutwardReverse
            ? Math.max(0, Number((prevState.mpkpUnrestrictedQty - item.quantity).toFixed(2)))
            : Number((prevState.mpkpUnrestrictedQty + item.quantity).toFixed(2))
          : prevState.mpkpUnrestrictedQty;

      const nextUnitPrice =
        payload.type === 'INWARD' && typeof item.invoiceUnitPrice === 'number'
          ? Number(item.invoiceUnitPrice.toFixed(2))
          : prevState.unitPrice;
      const priceUpdated = payload.type === 'INWARD' && nextUnitPrice !== prevState.unitPrice;

      const addedRejected =
        payload.type === 'INWARD' &&
        typeof item.rejectedQty === 'number' &&
        !Number.isNaN(item.rejectedQty) &&
        item.rejectedQty > 0
          ? item.rejectedQty
          : 0;
      const nextBlocLocQty = Number((prevState.blocLocQty + addedRejected).toFixed(2));

      totalDocValue += item.quantity * nextUnitPrice;

      const remarkParts = [payload.remarks.trim()];
      if (payload.type === 'INWARD') {
        if (item.poNumber) {
          remarkParts.push(`PO: ${item.poNumber}`);
        } else {
          remarkParts.push('Without PO');
        }
        remarkParts.push('Posted to MPKS / QUAL INS (Pending QC Approval)');
      }
      if (priceUpdated) {
        remarkParts.push(
          `Invoice Price Updated: ₹${prevState.unitPrice.toFixed(2)} → ₹${nextUnitPrice.toFixed(2)}/${target.unit}`
        );
      } else if (payload.type === 'INWARD') {
        remarkParts.push(`Invoice Rate: ₹${nextUnitPrice.toFixed(2)}/${target.unit}`);
      } else if (isOutwardReverse) {
        remarkParts.push('Returned MPKP / UNRESTRICTED → MPKS / UNRESTRICTED');
      } else {
        remarkParts.push('Issued MPKS / UNRESTRICTED → MPKP / UNRESTRICTED');
      }
      if (addedRejected > 0) {
        remarkParts.push(
          `Rejected to MPKS / BLOC LOC: ${addedRejected} ${target.unit} (Value: ₹${(
            addedRejected * nextUnitPrice
          ).toFixed(2)})`
        );
      }

      newTxns.push({
        id: createUniqueId('TXN'),
        timestamp,
        type: payload.type,
        movementCode: payload.type === 'INWARD' ? '101' : isOutwardReverse ? '262' : '261',
        factoryLocation: payload.type === 'INWARD' ? 'MPKS' : isOutwardReverse ? 'MPKP' : 'MPKS',
        fromLocation:
          payload.type === 'INWARD'
            ? 'VENDOR'
            : isOutwardReverse
              ? 'MPKP / UNRESTRICTED'
              : 'MPKS / UNRESTRICTED',
        toLocation:
          payload.type === 'INWARD'
            ? 'MPKS / QUAL INS'
            : isOutwardReverse
              ? 'MPKS / UNRESTRICTED'
              : 'MPKP / UNRESTRICTED',
        materialId: target.id,
        sku: target.sku,
        materialName: target.name,
        quantity: item.quantity,
        unit: target.unit,
        previousStock: prevState.currentStock,
        resultingStock,
        ...(payload.type === 'INWARD'
          ? {
              qiPrevious: prevState.qualityInspectionQty,
              qiResulting: nextQiQty,
              previousUnitPrice: prevState.unitPrice,
              unitPrice: nextUnitPrice,
              ...(item.poId ? { poId: item.poId } : {}),
              ...(item.poNumber ? { poNumber: item.poNumber } : {}),
              ...(typeof item.poUnitPrice === 'number' ? { poUnitPrice: item.poUnitPrice } : {}),
            }
          : {}),
        ...(addedRejected > 0
          ? { blocLocPrevious: prevState.blocLocQty, blocLocResulting: nextBlocLocQty }
          : {}),
        reference: payload.reference.trim(),
        counterparty:
          payload.type === 'INWARD'
            ? payload.counterparty.trim()
            : isOutwardReverse
              ? 'Production Return (MPKP → MPKS)'
              : 'Production Issue (MPKS → MPKP)',
        batchOrLot:
          payload.type === 'INWARD'
            ? (item.batchOrLot || '').trim()
            : isOutwardReverse
              ? 'MPKP-RETURN'
              : 'MPKP-ISSUE',
        remarks: remarkParts.filter(Boolean).join(' · '),
        operatorName: activeUser.name,
        operatorRole: activeUser.role,
      });

      runningState.set(target.id, {
        currentStock: resultingStock,
        qualityInspectionQty: nextQiQty,
        blocLocQty: nextBlocLocQty,
        mpkpUnrestrictedQty: nextMpkpUnrestricted,
        unitPrice: nextUnitPrice,
      });
    });

    // Aggregate 101 inward quantities linked to each (poId, materialId) & build Admin Discrepancy Notifications
    const poInwardMap = new Map<string, Map<string, number>>();
    const inwardDiscrepancyNotifications: AdminNotification[] = [];
    const poById = new Map(store.purchaseOrders.map((po) => [po.id, po]));

    if (payload.type === 'INWARD') {
      payload.items.forEach((item) => {
        const target = materialMap.get(item.materialId)!;
        const invoiceRate =
          typeof item.invoiceUnitPrice === 'number'
            ? Number(item.invoiceUnitPrice.toFixed(2))
            : target.unitPrice;
        const supplierName = payload.counterparty.trim();
        const invoiceRef = payload.reference.trim();

        // 1) Inwarding material WITHOUT a Purchase Order
        const activeAccount = store.users.find((u) => u.id === activeUser.id);
        const actorUsername = activeAccount?.username || activeUser.employeeCode;
        const actorPosition = activeAccount?.position || activeUser.title;

        if (!item.poId && !item.poNumber) {
          const totalVal = Number((item.quantity * invoiceRate).toFixed(2));
          inwardDiscrepancyNotifications.push({
            id: createUniqueId('NTF'),
            type: 'WITHOUT_PO_INWARD',
            severity: 'warning',
            title: `Inward Without PO · ${target.sku}`,
            detail: `${item.quantity} ${target.unit} of ${target.name} inwarded without a Purchase Order from ${supplierName} (Invoice: ${invoiceRef}) @ ₹${invoiceRate.toFixed(2)}/${target.unit}.`,
            userId: activeUser.id,
            userName: activeUser.name,
            employeeCode: activeUser.employeeCode,
            username: actorUsername,
            userRole: activeUser.role,
            userPosition: actorPosition,
            invoiceRef,
            supplier: supplierName,
            materialId: target.id,
            sku: target.sku,
            materialName: target.name,
            unit: target.unit,
            invoiceUnitPrice: invoiceRate,
            inwardQty: item.quantity,
            valueImpact: totalVal,
            remarks: payload.remarks.trim(),
            timestamp,
            read: false,
          });
          return;
        }

        // Track PO inward totals per (poId, materialId)
        if (item.poId) {
          let matMap = poInwardMap.get(item.poId);
          if (!matMap) {
            matMap = new Map<string, number>();
            poInwardMap.set(item.poId, matMap);
          }
          const prevQty = matMap.get(item.materialId) || 0;
          matMap.set(item.materialId, Number((prevQty + item.quantity).toFixed(2)));
        }

        // 2) PO Price vs Invoice Price discrepancy
        const linkedPo = item.poId ? poById.get(item.poId) : undefined;
        const matchedPoLine = linkedPo?.items.find((l) => l.materialId === item.materialId);
        const poRate =
          typeof item.poUnitPrice === 'number'
            ? Number(item.poUnitPrice.toFixed(2))
            : matchedPoLine
              ? Number(matchedPoLine.unitPrice.toFixed(2))
              : undefined;

        if (typeof poRate === 'number' && Math.abs(invoiceRate - poRate) > 0.005) {
          const priceDiff = Number((invoiceRate - poRate).toFixed(2));
          const valueImpact = Number((priceDiff * item.quantity).toFixed(2));
          const poNo = linkedPo?.poNumber || item.poNumber || 'PO';
          inwardDiscrepancyNotifications.push({
            id: createUniqueId('NTF'),
            type: 'PO_PRICE_MISMATCH',
            severity: priceDiff > 0 ? 'critical' : 'warning',
            title: `PO Price vs Invoice Price Diff · ${poNo} (${target.sku})`,
            detail: `${target.name}: PO Rate ₹${poRate.toFixed(2)} vs Invoice Rate ₹${invoiceRate.toFixed(2)} (${priceDiff > 0 ? '+' : ''}₹${priceDiff.toFixed(2)}/${target.unit}) on ${item.quantity} ${target.unit} from ${supplierName}.`,
            userId: activeUser.id,
            userName: activeUser.name,
            employeeCode: activeUser.employeeCode,
            username: actorUsername,
            userRole: activeUser.role,
            userPosition: actorPosition,
            poId: linkedPo?.id || item.poId,
            poNumber: poNo,
            invoiceRef,
            supplier: supplierName,
            materialId: target.id,
            sku: target.sku,
            materialName: target.name,
            unit: target.unit,
            poUnitPrice: poRate,
            invoiceUnitPrice: invoiceRate,
            priceDiff,
            inwardQty: item.quantity,
            valueImpact,
            remarks: payload.remarks.trim() || undefined,
            timestamp,
            read: false,
          });
        }
      });

      // 3) PO Qty vs Invoice Qty discrepancy (aggregated per PO + material so split batches don't false-alarm)
      const activeAccountForQty = store.users.find((u) => u.id === activeUser.id);
      const qtyActorUsername = activeAccountForQty?.username || activeUser.employeeCode;
      const qtyActorPosition = activeAccountForQty?.position || activeUser.title;

      poInwardMap.forEach((matQtyMap, poId) => {
        const linkedPo = poById.get(poId);
        if (!linkedPo) return;
        matQtyMap.forEach((inwardedQty, matId) => {
          const target = materialMap.get(matId);
          if (!target) return;
          const poLinesForMat = linkedPo.items.filter((l) => l.materialId === matId);
          if (poLinesForMat.length === 0) return;

          const totalOrdered = Number(
            poLinesForMat.reduce((s, l) => s + Number(l.orderedQty || 0), 0).toFixed(2)
          );
          const totalReceivedBefore = Number(
            poLinesForMat.reduce((s, l) => s + Number(l.receivedQty || 0), 0).toFixed(2)
          );
          const totalPendingBefore = Math.max(
            0,
            Number((totalOrdered - totalReceivedBefore).toFixed(2))
          );

          const qtyDiff = Number((inwardedQty - totalPendingBefore).toFixed(2));
          if (Math.abs(qtyDiff) > 0.005) {
            const isExcess = qtyDiff > 0;
            inwardDiscrepancyNotifications.push({
              id: createUniqueId('NTF'),
              type: 'PO_QTY_MISMATCH',
              severity: isExcess ? 'critical' : 'warning',
              title: `PO Qty vs Invoice Qty ${isExcess ? 'Excess' : 'Short'} · ${linkedPo.poNumber} (${target.sku})`,
              detail: `${target.name}: PO Pending Qty ${totalPendingBefore} ${target.unit} (Ordered ${totalOrdered} ${target.unit}) vs Invoice Qty ${inwardedQty} ${target.unit} (${isExcess ? '+' : ''}${qtyDiff} ${target.unit}) from ${payload.counterparty.trim()}.`,
              userId: activeUser.id,
              userName: activeUser.name,
              employeeCode: activeUser.employeeCode,
              username: qtyActorUsername,
              userRole: activeUser.role,
              userPosition: qtyActorPosition,
              poId: linkedPo.id,
              poNumber: linkedPo.poNumber,
              invoiceRef: payload.reference.trim(),
              supplier: payload.counterparty.trim(),
              materialId: target.id,
              sku: target.sku,
              materialName: target.name,
              unit: target.unit,
              poOrderedQty: totalOrdered,
              poPendingQty: totalPendingBefore,
              inwardQty: inwardedQty,
              qtyDiff,
              remarks: payload.remarks.trim() || undefined,
              timestamp,
              read: false,
            });
          }
        });
      });
    }

    setStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) => {
        const finalState = runningState.get(m.id);
        if (!finalState) return m;
        if (
          finalState.currentStock === m.currentStock &&
          finalState.qualityInspectionQty === (m.qualityInspectionQty || 0) &&
          finalState.blocLocQty === (m.blocLocQty || 0) &&
          finalState.mpkpUnrestrictedQty === (m.mpkpUnrestrictedQty || 0) &&
          finalState.unitPrice === m.unitPrice
        ) {
          return m;
        }
        return {
          ...m,
          currentStock: finalState.currentStock,
          qualityInspectionQty: finalState.qualityInspectionQty,
          blocLocQty: finalState.blocLocQty,
          mpkpUnrestrictedQty: finalState.mpkpUnrestrictedQty,
          unitPrice: finalState.unitPrice,
          lastUpdatedBy: activeUser.name,
          lastUpdatedAt: timestamp,
        };
      }),
      purchaseOrders:
        poInwardMap.size > 0
          ? prev.purchaseOrders.map((po) => {
              const incomingByMat = poInwardMap.get(po.id);
              if (!incomingByMat) return po;

              const remainingToApply = new Map(incomingByMat);
              const updatedItems = po.items.map((line) => {
                const addQty = remainingToApply.get(line.materialId) || 0;
                if (addQty <= 0) return line;
                const linePending = Math.max(
                  0,
                  Number((line.orderedQty - line.receivedQty).toFixed(2))
                );
                // If multiple lines exist for same material, fill pending first; otherwise add full qty
                const hasMoreSameMat = po.items.some(
                  (other) => other !== line && other.materialId === line.materialId
                );
                const applyNow =
                  hasMoreSameMat && linePending > 0 ? Math.min(addQty, linePending) : addQty;
                remainingToApply.set(
                  line.materialId,
                  Math.max(0, Number((addQty - applyNow).toFixed(2)))
                );
                return {
                  ...line,
                  receivedQty: Number((line.receivedQty + applyNow).toFixed(2)),
                };
              });

              const allReceived =
                updatedItems.length > 0 &&
                updatedItems.every((l) => l.receivedQty >= l.orderedQty);
              const anyReceived = updatedItems.some((l) => l.receivedQty > 0);
              const nextStatus: PurchaseOrder['status'] = allReceived
                ? 'RECEIVED'
                : anyReceived
                  ? 'PARTIAL'
                  : 'OPEN';

              return {
                ...po,
                status: nextStatus,
                items: updatedItems,
              };
            })
          : prev.purchaseOrders,
      transactions: [...newTxns.reverse(), ...prev.transactions],
      notifications:
        inwardDiscrepancyNotifications.length > 0
          ? [...inwardDiscrepancyNotifications, ...prev.notifications]
          : prev.notifications,
    }));

    if (prefilledPo && (poInwardMap.has(prefilledPo.id) || payload.type === 'INWARD')) {
      setPrefilledPo(null);
    }

    pushToast(
      'success',
      `${
        payload.type === 'INWARD'
          ? '101 Inward Posted → MPKS / QUAL INS'
          : isOutwardReverse
            ? '262 Return Posted (MPKP → MPKS)'
            : '261 Issue Posted (MPKS → MPKP)'
      } (${newTxns.length} ${newTxns.length === 1 ? 'item' : 'items'})`,
      payload.type === 'INWARD'
        ? `${payload.reference.trim()} · QI Value ₹${totalDocValue.toLocaleString('en-IN', {
            maximumFractionDigits: 2,
          })} · Awaiting Quality Approval`
        : `${payload.reference.trim()} · Value ₹${totalDocValue.toLocaleString('en-IN', {
            maximumFractionDigits: 2,
          })}`
    );

    if (inwardDiscrepancyNotifications.length > 0) {
      pushToast(
        'warning',
        `${inwardDiscrepancyNotifications.length} Discrepancy Alert${
          inwardDiscrepancyNotifications.length > 1 ? 's' : ''
        } Logged for Admin`,
        inwardDiscrepancyNotifications.map((n) => n.title).slice(0, 2).join(' · ')
      );
    }

    return { ok: true };
  };

  const handleQualityApproval = (
    payload: QualityApprovalPayload
  ): { ok: boolean; error?: string } => {
    if (!activeUser || !canUserApproveQuality(activeUser)) {
      return {
        ok: false,
        error:
          'Strict Separation of Duties: Only Quality Department Inspectors or Admins can approve Quality Inspection lots (321/350).',
      };
    }
    const target = store.materials.find((m) => m.id === payload.materialId);
    if (!target) {
      return { ok: false, error: 'Selected material no longer exists.' };
    }

    const loc: 'MPKS' | 'MPKP' = payload.location === 'MPKP' ? 'MPKP' : 'MPKS';
    if (loc === 'MPKP' && !isFinishedGood(target)) {
      return {
        ok: false,
        error: `MPKP / QUAL INS is ONLY FOR FG. ${target.sku} is a Raw Material.`,
      };
    }

    const prevQi =
      loc === 'MPKP' ? target.mpkpQualInsQty || 0 : target.qualityInspectionQty || 0;
    const prevStock =
      loc === 'MPKP' ? target.mpkpUnrestrictedQty || 0 : target.currentStock;
    const prevBloc =
      loc === 'MPKP' ? target.mpkpBlocLocQty || 0 : target.blocLocQty || 0;

    if (
      Number.isNaN(payload.approvedQty) ||
      payload.approvedQty < 0 ||
      Number.isNaN(payload.rejectedQty) ||
      payload.rejectedQty < 0
    ) {
      return { ok: false, error: 'Approved and rejected quantities must be zero or positive.' };
    }

    const totalProcessed = Number((payload.approvedQty + payload.rejectedQty).toFixed(2));
    if (totalProcessed <= 0) {
      return { ok: false, error: 'Enter an Approved Qty or Rejected Qty greater than zero.' };
    }
    if (totalProcessed > prevQi) {
      return {
        ok: false,
        error: `Approved + Rejected (${totalProcessed} ${target.unit}) exceeds pending ${loc} / QUAL INS balance (${prevQi} ${target.unit}).`,
      };
    }
    if (!payload.reference.trim()) {
      return { ok: false, error: 'QC Inspection Report / Approval Slip Number is required.' };
    }

    const now = new Date();
    const chosenDate = payload.date
      ? new Date(`${payload.date}T${now.toTimeString().slice(0, 8)}`)
      : now;
    const timestamp = Number.isNaN(chosenDate.getTime()) ? now.toISOString() : chosenDate.toISOString();

    const qiAfterApprove = Number((prevQi - payload.approvedQty).toFixed(2));
    const finalQi = Number((qiAfterApprove - payload.rejectedQty).toFixed(2));
    const nextStock = Number((prevStock + payload.approvedQty).toFixed(2));
    const nextBloc = Number((prevBloc + payload.rejectedQty).toFixed(2));

    const newTxns: Transaction[] = [];
    const effectiveUnitPrice = resolveMaterialUnitPrice(target, fgSalesPriceMap);

    if (payload.approvedQty > 0) {
      const approvedValue = payload.approvedQty * effectiveUnitPrice;
      newTxns.push({
        id: createUniqueId('TXN'),
        timestamp,
        type: 'QUALITY_APPROVAL',
        movementCode: '321',
        factoryLocation: loc,
        fromLocation: `${loc} / QUAL INS`,
        toLocation: `${loc} / UNRESTRICTED`,
        materialId: target.id,
        sku: target.sku,
        materialName: target.name,
        quantity: payload.approvedQty,
        unit: target.unit,
        previousStock: prevStock,
        resultingStock: nextStock,
        qiPrevious: prevQi,
        qiResulting: qiAfterApprove,
        reference: payload.reference.trim(),
        counterparty: `${loc} Quality Approval → UNRESTRICTED`,
        batchOrLot: loc === 'MPKP' ? 'FQC-FG-APPROVED' : 'IQL-RM-APPROVED',
        remarks: `${payload.remarks} (+₹${approvedValue.toFixed(2)} moved to ${loc} / UNRESTRICTED)`,
        operatorName: activeUser.name,
        operatorRole: activeUser.role,
      });
    }

    if (payload.rejectedQty > 0) {
      const rejectedValue = payload.rejectedQty * effectiveUnitPrice;
      newTxns.push({
        id: createUniqueId('TXN'),
        timestamp,
        type: 'QUALITY_APPROVAL',
        movementCode: '350',
        factoryLocation: loc,
        fromLocation: `${loc} / QUAL INS`,
        toLocation: `${loc} / BLOC LOC`,
        materialId: target.id,
        sku: target.sku,
        materialName: target.name,
        quantity: payload.rejectedQty,
        unit: target.unit,
        previousStock: nextStock,
        resultingStock: nextStock,
        qiPrevious: qiAfterApprove,
        qiResulting: finalQi,
        blocLocPrevious: prevBloc,
        blocLocResulting: nextBloc,
        reference: payload.reference.trim(),
        counterparty: `${loc} Quality Rejection → BLOC LOC`,
        batchOrLot: loc === 'MPKP' ? 'FQC-FG-REJECTED' : 'IQL-RM-REJECTED',
        remarks: `${payload.remarks} (+₹${rejectedValue.toFixed(2)} moved to ${loc} / BLOC LOC)`,
        operatorName: activeUser.name,
        operatorRole: activeUser.role,
      });
    }

    setStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) =>
        m.id === target.id
          ? {
              ...m,
              ...(loc === 'MPKP'
                ? {
                    mpkpUnrestrictedQty: nextStock,
                    mpkpQualInsQty: finalQi,
                    mpkpBlocLocQty: nextBloc,
                  }
                : {
                    currentStock: nextStock,
                    qualityInspectionQty: finalQi,
                    blocLocQty: nextBloc,
                  }),
              lastUpdatedBy: activeUser.name,
              lastUpdatedAt: timestamp,
            }
          : m
      ),
      transactions: [...newTxns.reverse(), ...prev.transactions],
    }));

    const detailParts: string[] = [];
    if (payload.approvedQty > 0) {
      detailParts.push(
        `+${payload.approvedQty} ${target.unit} → ${loc} / UNRESTRICTED (+₹${(
          payload.approvedQty * effectiveUnitPrice
        ).toLocaleString('en-IN', { maximumFractionDigits: 2 })})`
      );
    }
    if (payload.rejectedQty > 0) {
      detailParts.push(`${payload.rejectedQty} ${target.unit} → ${loc} / BLOC LOC`);
    }

    pushToast(
      payload.approvedQty > 0 ? 'success' : 'warning',
      payload.approvedQty > 0
        ? `321 Quality Approved (${loc}) · ${target.sku}`
        : `350 Quality Rejected (${loc}) · ${target.sku}`,
      detailParts.join(' · ')
    );

    return { ok: true };
  };

  const handleConfirmRejectMaterial = (materialId: string, qty: number, reason: string) => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'store', 'quality')) {
      return;
    }
    const target = store.materials.find((m) => m.id === materialId);
    if (!target || qty <= 0 || qty > target.currentStock) return;

    const now = new Date().toISOString();
    const prevBloc = target.blocLocQty || 0;
    const nextStock = Number((target.currentStock - qty).toFixed(2));
    const nextBlocLocQty = Number((prevBloc + qty).toFixed(2));

    const rejectTxn: Transaction = {
      id: createUniqueId('TXN'),
      timestamp: now,
      type: 'STORE_MOVEMENT',
      movementCode: '344',
      factoryLocation: 'MPKS',
      fromLocation: 'MPKS / UNRESTRICTED',
      toLocation: 'MPKS / BLOC LOC',
      materialId: target.id,
      sku: target.sku,
      materialName: target.name,
      quantity: qty,
      unit: target.unit,
      previousStock: target.currentStock,
      resultingStock: nextStock,
      blocLocPrevious: prevBloc,
      blocLocResulting: nextBlocLocQty,
      reference: `REJ-${now.slice(0, 10).replace(/-/g, '')}`,
      counterparty: 'MPKS Bloc Loc · Internal Quarantine Hold',
      batchOrLot: 'QC-REJECTION',
      remarks: `${reason} (MPKS Bloc Loc Value +₹${(qty * target.unitPrice).toFixed(2)})`,
      operatorName: activeUser.name,
      operatorRole: activeUser.role,
    };

    setStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) =>
        m.id === target.id
          ? {
              ...m,
              currentStock: nextStock,
              blocLocQty: nextBlocLocQty,
              lastUpdatedBy: activeUser.name,
              lastUpdatedAt: now,
            }
          : m
      ),
      transactions: [rejectTxn, ...prev.transactions],
    }));

    pushToast(
      'warning',
      'Moved Rejected Stock → MPKS / BLOC LOC',
      `${target.sku}: ${qty} ${target.unit} rejected (MPKS Bloc Loc: ${nextBlocLocQty} ${target.unit})`
    );
    setRejectingMaterial(null);
  };

  const handleStoreMoveToBlocLoc = (payload: {
    materialId: string;
    location?: FactoryLocationCode;
    quantity: number;
    reference: string;
    holdCategory: string;
    date: string;
    remarks: string;
    direction?: 'to_bloc' | 'to_store';
    fromReturn?: boolean;
  }): { ok: boolean; error?: string } => {
    const loc: FactoryLocationCode = payload.location || 'MPKS';
    if (!activeUser) {
      return { ok: false, error: 'Sign in required.' };
    }
    const roleAllowedForLoc =
      hasRoleOrAdmin(activeUser.roles, 'quality') ||
      (hasRole(activeUser.roles, 'store') && loc === 'MPKS') ||
      (hasRole(activeUser.roles, 'production') && loc === 'MPKP') ||
      (hasRole(activeUser.roles, 'warehouse') && loc === 'MPKW');

    if (!roleAllowedForLoc) {
      return {
        ok: false,
        error: `Your department cannot post 344/343 movements inside ${loc}.`,
      };
    }

    const target = store.materials.find((m) => m.id === payload.materialId);
    if (!target) {
      return { ok: false, error: 'Selected material no longer exists.' };
    }
    const isReverse = payload.direction === 'to_store';
    const isFromReturn = loc === 'MPKW' && Boolean(payload.fromReturn);

    const prevUnrestricted =
      loc === 'MPKS'
        ? target.currentStock
        : loc === 'MPKP'
          ? target.mpkpUnrestrictedQty || 0
          : target.mpkwUnrestrictedQty || 0;
    const prevBloc =
      loc === 'MPKS'
        ? target.blocLocQty || 0
        : loc === 'MPKP'
          ? target.mpkpBlocLocQty || 0
          : target.mpkwBlocLocQty || 0;
    const prevReturn = loc === 'MPKW' ? target.mpkwReturnQty || 0 : 0;

    if (payload.quantity <= 0 || Number.isNaN(payload.quantity)) {
      return {
        ok: false,
        error: isReverse
          ? 'Release quantity must be greater than zero.'
          : 'Hold quantity must be greater than zero.',
      };
    }

    if (isFromReturn) {
      if (prevReturn <= 0) {
        return { ok: false, error: `No customer return balance in MPKW / RETURN for ${target.sku}.` };
      }
      if (payload.quantity > prevReturn) {
        return {
          ok: false,
          error: `Quantity exceeds MPKW / RETURN balance (${prevReturn} ${target.unit}).`,
        };
      }
    } else if (isReverse) {
      if (prevBloc <= 0) {
        return { ok: false, error: `No quantity held in ${loc} / BLOC LOC for ${target.sku}.` };
      }
      if (payload.quantity > prevBloc) {
        return {
          ok: false,
          error: `Release quantity exceeds ${loc} / BLOC LOC balance (${prevBloc} ${target.unit}).`,
        };
      }
    } else if (payload.quantity > prevUnrestricted) {
      return {
        ok: false,
        error: `Quantity exceeds available ${loc} / UNRESTRICTED stock (${prevUnrestricted} ${target.unit}).`,
      };
    }

    const now = new Date();
    const chosenDate = payload.date ? new Date(`${payload.date}T${now.toTimeString().slice(0, 8)}`) : now;
    const timestamp = Number.isNaN(chosenDate.getTime()) ? now.toISOString() : chosenDate.toISOString();

    let nextUnrestricted = prevUnrestricted;
    let nextBloc = prevBloc;
    let nextReturn = prevReturn;
    let fromLocation = '';
    let toLocation = '';

    if (isFromReturn) {
      nextReturn = Number((prevReturn - payload.quantity).toFixed(2));
      if (isReverse) {
        // 343: MPKW / RETURN -> MPKW / UNRESTRICTED
        nextUnrestricted = Number((prevUnrestricted + payload.quantity).toFixed(2));
        fromLocation = 'MPKW / RETURN';
        toLocation = 'MPKW / UNRESTRICTED';
      } else {
        // 344: MPKW / RETURN -> MPKW / BLOC LOC
        nextBloc = Number((prevBloc + payload.quantity).toFixed(2));
        fromLocation = 'MPKW / RETURN';
        toLocation = 'MPKW / BLOC LOC';
      }
    } else if (isReverse) {
      nextUnrestricted = Number((prevUnrestricted + payload.quantity).toFixed(2));
      nextBloc = Number((prevBloc - payload.quantity).toFixed(2));
      fromLocation = `${loc} / BLOC LOC`;
      toLocation = `${loc} / UNRESTRICTED`;
    } else {
      nextUnrestricted = Number((prevUnrestricted - payload.quantity).toFixed(2));
      nextBloc = Number((prevBloc + payload.quantity).toFixed(2));
      fromLocation = `${loc} / UNRESTRICTED`;
      toLocation = `${loc} / BLOC LOC`;
    }

    const moveTxn: Transaction = {
      id: createUniqueId('TXN'),
      timestamp,
      type: 'STORE_MOVEMENT',
      movementCode: isReverse ? '343' : '344',
      factoryLocation: loc,
      fromLocation,
      toLocation,
      materialId: target.id,
      sku: target.sku,
      materialName: target.name,
      quantity: payload.quantity,
      unit: target.unit,
      previousStock: prevUnrestricted,
      resultingStock: nextUnrestricted,
      blocLocPrevious: prevBloc,
      blocLocResulting: nextBloc,
      reference: payload.reference,
      counterparty: isFromReturn
        ? isReverse
          ? `MPKW Return Released → UNRESTRICTED · ${payload.holdCategory}`
          : `MPKW Return Blocked → BLOC LOC · ${payload.holdCategory}`
        : isReverse
          ? `${loc} Bloc Loc Release · ${payload.holdCategory}`
          : `${loc} Bloc Loc Hold · ${payload.holdCategory}`,
      batchOrLot: isFromReturn
        ? isReverse
          ? 'MPKW-RET-RELEASE'
          : 'MPKW-RET-BLOCK'
        : isReverse
          ? `${loc}-BLOC-RELEASE`
          : `${loc}-BLOC-HOLD`,
      remarks: `${payload.remarks} (${fromLocation} → ${toLocation} · Value ₹${(
        payload.quantity * resolveMaterialUnitPrice(target, fgSalesPriceMap)
      ).toFixed(2)})`,
      operatorName: activeUser.name,
      operatorRole: activeUser.role,
    };

    setStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) =>
        m.id === target.id
          ? {
              ...m,
              ...(loc === 'MPKS'
                ? { currentStock: nextUnrestricted, blocLocQty: nextBloc }
                : loc === 'MPKP'
                  ? { mpkpUnrestrictedQty: nextUnrestricted, mpkpBlocLocQty: nextBloc }
                  : {
                      mpkwUnrestrictedQty: nextUnrestricted,
                      mpkwBlocLocQty: nextBloc,
                      mpkwReturnQty: nextReturn,
                    }),
              lastUpdatedBy: activeUser.name,
              lastUpdatedAt: timestamp,
            }
          : m
      ),
      transactions: [moveTxn, ...prev.transactions],
    }));

    pushToast(
      isReverse ? 'success' : 'warning',
      isReverse ? `343 Released (${fromLocation} → ${toLocation})` : `344 Blocked (${fromLocation} → ${toLocation})`,
      `${target.sku}: ${payload.quantity} ${target.unit}`
    );
    return { ok: true };
  };

  const handleReturnToSupplier = (payload: {
    materialId: string;
    quantity: number;
    supplier: string;
    reference: string;
    batchOrLot: string;
    date?: string;
    remarks: string;
  }): { ok: boolean; error?: string } => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'store')) {
      return {
        ok: false,
        error: 'Only Store Department or Admin can execute 122 Vendor Return dispatches.',
      };
    }
    const target = store.materials.find((m) => m.id === payload.materialId);
    if (!target) {
      return { ok: false, error: 'Selected raw material no longer exists.' };
    }
    const prevBloc = target.blocLocQty || 0;
    if (payload.quantity <= 0 || Number.isNaN(payload.quantity)) {
      return { ok: false, error: 'Return quantity must be greater than zero.' };
    }
    if (payload.quantity > prevBloc) {
      return {
        ok: false,
        error: `Return quantity exceeds MPKS / BLOC LOC rejected balance (${prevBloc} ${target.unit}).`,
      };
    }

    const now = new Date();
    const chosenDate = payload.date ? new Date(`${payload.date}T${now.toTimeString().slice(0, 8)}`) : now;
    const timestamp = Number.isNaN(chosenDate.getTime()) ? now.toISOString() : chosenDate.toISOString();
    const nextBloc = Number((prevBloc - payload.quantity).toFixed(2));

    const returnTxn: Transaction = {
      id: createUniqueId('TXN'),
      timestamp,
      type: 'SUPPLIER_RETURN',
      movementCode: '122',
      factoryLocation: 'MPKS',
      fromLocation: 'MPKS / BLOC LOC',
      toLocation: 'VENDOR',
      materialId: target.id,
      sku: target.sku,
      materialName: target.name,
      quantity: payload.quantity,
      unit: target.unit,
      previousStock: target.currentStock,
      resultingStock: target.currentStock,
      blocLocPrevious: prevBloc,
      blocLocResulting: nextBloc,
      reference: payload.reference,
      counterparty: payload.supplier,
      batchOrLot: payload.batchOrLot,
      remarks: `${payload.remarks} (Returned Value ₹${(payload.quantity * target.unitPrice).toFixed(
        2
      )})`,
      operatorName: activeUser.name,
      operatorRole: activeUser.role,
    };

    setStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) =>
        m.id === target.id
          ? {
              ...m,
              blocLocQty: nextBloc,
              lastUpdatedBy: activeUser.name,
              lastUpdatedAt: timestamp,
            }
          : m
      ),
      transactions: [returnTxn, ...prev.transactions],
    }));

    pushToast(
      'info',
      '122 Returned to Vendor (MPKS / BLOC LOC → VENDOR)',
      `${target.sku}: ${payload.quantity} ${target.unit} dispatched to ${payload.supplier}`
    );
    return { ok: true };
  };

  const handleFgMovement = (payload: FgMovementPayload): { ok: boolean; error?: string } => {
    if (!activeUser) {
      return { ok: false, error: 'Sign in required.' };
    }
    if (payload.action === '131' && !hasRoleOrAdmin(activeUser.roles, 'production')) {
      return {
        ok: false,
        error: 'Only Production Department or Admin can post 131 FG Receipts to MPKP / QUAL INS.',
      };
    }
    if (payload.action === '311' && !hasRoleOrAdmin(activeUser.roles, 'production', 'warehouse')) {
      return {
        ok: false,
        error: 'Only Production, Warehouse, or Admin can transfer 311 FG from MPKP to MPKW.',
      };
    }

    const target = store.materials.find((m) => m.id === payload.materialId);
    if (!target) {
      return { ok: false, error: 'Selected material no longer exists.' };
    }
    if (payload.quantity <= 0 || Number.isNaN(payload.quantity)) {
      return { ok: false, error: 'Quantity must be greater than zero.' };
    }
    if (!payload.reference.trim()) {
      return { ok: false, error: 'Production Order / Transfer Slip reference is required.' };
    }

    const now = new Date();
    const chosenDate = payload.date ? new Date(`${payload.date}T${now.toTimeString().slice(0, 8)}`) : now;
    const timestamp = Number.isNaN(chosenDate.getTime()) ? now.toISOString() : chosenDate.toISOString();

    if (payload.action === '131') {
      if (!isFinishedGood(target)) {
        return {
          ok: false,
          error: `MPKP / QUAL INS is strictly ONLY FOR FG. ${target.sku} is classified as RM.`,
        };
      }
      const prevQi = target.mpkpQualInsQty || 0;
      const nextQi = Number((prevQi + payload.quantity).toFixed(2));
      const mpkpUnres = target.mpkpUnrestrictedQty || 0;

      const fgTxn: Transaction = {
        id: createUniqueId('TXN'),
        timestamp,
        type: 'FG_MOVEMENT',
        movementCode: '131',
        factoryLocation: 'MPKP',
        fromLocation: 'PRODUCTION LINE',
        toLocation: 'MPKP / QUAL INS',
        materialId: target.id,
        sku: target.sku,
        materialName: target.name,
        quantity: payload.quantity,
        unit: target.unit,
        previousStock: mpkpUnres,
        resultingStock: mpkpUnres,
        qiPrevious: prevQi,
        qiResulting: nextQi,
        reference: payload.reference.trim(),
        counterparty: 'Production Line → MPKP / QUAL INS (FG)',
        batchOrLot: payload.batchOrLot.trim() || 'FG-PROD-LOT',
        remarks: `${payload.remarks.trim()} (Awaiting FQC 321 Approval · Value ₹${(
          payload.quantity * resolveMaterialUnitPrice(target, fgSalesPriceMap)
        ).toFixed(2)})`,
        operatorName: activeUser.name,
        operatorRole: activeUser.role,
      };

      setStore((prev) => ({
        ...prev,
        materials: prev.materials.map((m) =>
          m.id === target.id
            ? {
                ...m,
                mpkpQualInsQty: nextQi,
                lastUpdatedBy: activeUser.name,
                lastUpdatedAt: timestamp,
              }
            : m
        ),
        transactions: [fgTxn, ...prev.transactions],
      }));

      pushToast(
        'success',
        `131 FG Posted → MPKP / QUAL INS`,
        `${target.sku}: +${payload.quantity} ${target.unit} queued for Quality Dept FQC (321/350)`
      );
      return { ok: true };
    }

    // 311: MPKP / UNRESTRICTED -> MPKW / UNRESTRICTED
    const prevMpkp = target.mpkpUnrestrictedQty || 0;
    const prevMpkw = target.mpkwUnrestrictedQty || 0;
    if (payload.quantity > prevMpkp) {
      return {
        ok: false,
        error: `Transfer quantity exceeds MPKP / UNRESTRICTED balance (${prevMpkp} ${target.unit}).`,
      };
    }

    const nextMpkp = Number((prevMpkp - payload.quantity).toFixed(2));
    const nextMpkw = Number((prevMpkw + payload.quantity).toFixed(2));

    const transferTxn: Transaction = {
      id: createUniqueId('TXN'),
      timestamp,
      type: 'FG_MOVEMENT',
      movementCode: '311',
      factoryLocation: 'MPKP',
      fromLocation: 'MPKP / UNRESTRICTED',
      toLocation: 'MPKW / UNRESTRICTED',
      materialId: target.id,
      sku: target.sku,
      materialName: target.name,
      quantity: payload.quantity,
      unit: target.unit,
      previousStock: prevMpkp,
      resultingStock: nextMpkp,
      reference: payload.reference.trim(),
      counterparty: 'MPKP Production → MPKW Warehouse',
      batchOrLot: payload.batchOrLot.trim() || 'FG-XFER-MPKW',
      remarks: `${payload.remarks.trim()} (MPKW Unrestricted: ${prevMpkw} → ${nextMpkw} ${target.unit})`,
      operatorName: activeUser.name,
      operatorRole: activeUser.role,
    };

    setStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) =>
        m.id === target.id
          ? {
              ...m,
              mpkpUnrestrictedQty: nextMpkp,
              mpkwUnrestrictedQty: nextMpkw,
              lastUpdatedBy: activeUser.name,
              lastUpdatedAt: timestamp,
            }
          : m
      ),
      transactions: [transferTxn, ...prev.transactions],
    }));

    pushToast(
      'success',
      `311 FG Transferred (MPKP → MPKW)`,
      `${target.sku}: ${payload.quantity} ${target.unit} moved into MPKW / UNRESTRICTED`
    );
    return { ok: true };
  };

  const handleWarehouseMovement = (
    payload: WarehouseMovementPayload
  ): { ok: boolean; error?: string } => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'warehouse')) {
      return {
        ok: false,
        error: 'Only Warehouse Department (MPKW) or Admin can post 601/651 Warehouse movements.',
      };
    }
    const target = store.materials.find((m) => m.id === payload.materialId);
    if (!target) {
      return { ok: false, error: 'Selected material no longer exists.' };
    }
    if (payload.quantity <= 0 || Number.isNaN(payload.quantity)) {
      return { ok: false, error: 'Quantity must be greater than zero.' };
    }
    if (!payload.reference.trim()) {
      return { ok: false, error: 'Delivery / Return document reference is required.' };
    }
    if (!payload.customer.trim()) {
      return { ok: false, error: 'Customer / Distributor name is required.' };
    }

    const now = new Date();
    const chosenDate = payload.date ? new Date(`${payload.date}T${now.toTimeString().slice(0, 8)}`) : now;
    const timestamp = Number.isNaN(chosenDate.getTime()) ? now.toISOString() : chosenDate.toISOString();

    const prevMpkw = target.mpkwUnrestrictedQty || 0;
    const prevReserve = target.mpkwReserveQty || 0;
    const prevReturn = target.mpkwReturnQty || 0;

    if (payload.action === '601') {
      const dispatchFromReserve = payload.source === 'RESERVE';
      if (dispatchFromReserve) {
        if (payload.quantity > prevReserve) {
          return {
            ok: false,
            error: `Dispatch quantity exceeds MPKW / RESERVE balance (${prevReserve} ${target.unit}).`,
          };
        }
        const customerLower = payload.customer.trim().toLowerCase();
        let remaining = Number(payload.quantity.toFixed(2));
        const currentReservations = [...(target.mpkwReservations || [])];
        const updatedReservations: WarehouseReservation[] = [];

        // First deduct from reservations matching the dispatched customer
        const matchingIndices: number[] = [];
        const otherIndices: number[] = [];
        currentReservations.forEach((r, idx) => {
          if (r.customer.trim().toLowerCase() === customerLower) {
            matchingIndices.push(idx);
          } else {
            otherIndices.push(idx);
          }
        });

        const deductions = new Map<number, number>();
        for (const idx of [...matchingIndices, ...otherIndices]) {
          if (remaining <= 0) break;
          const availInEntry = currentReservations[idx].qty;
          const take = Math.min(availInEntry, remaining);
          deductions.set(idx, Number(take.toFixed(2)));
          remaining = Number((remaining - take).toFixed(2));
        }

        currentReservations.forEach((r, idx) => {
          const deducted = deductions.get(idx) || 0;
          const nextEntryQty = Number((r.qty - deducted).toFixed(2));
          if (nextEntryQty > 0) {
            updatedReservations.push({
              ...r,
              qty: nextEntryQty,
              updatedBy: activeUser.name,
              updatedAt: timestamp,
            });
          }
        });

        const nextReserve = Number((prevReserve - payload.quantity).toFixed(2));
        const dispatchTxn: Transaction = {
          id: createUniqueId('TXN'),
          timestamp,
          type: 'WAREHOUSE_MOVEMENT',
          movementCode: '601',
          factoryLocation: 'MPKW',
          fromLocation: 'MPKW / RESERVE',
          toLocation: 'CUSTOMER',
          materialId: target.id,
          sku: target.sku,
          materialName: target.name,
          quantity: payload.quantity,
          unit: target.unit,
          previousStock: prevReserve,
          resultingStock: nextReserve,
          reference: payload.reference.trim(),
          counterparty: payload.customer.trim(),
          batchOrLot: payload.batchOrLot.trim() || 'RESERVE-DISPATCH',
          remarks: `${payload.remarks.trim()} (From MPKW Reserve · Value ₹${(
            payload.quantity * resolveMaterialUnitPrice(target, fgSalesPriceMap)
          ).toFixed(2)})`,
          operatorName: activeUser.name,
          operatorRole: activeUser.role,
        };

        setStore((prev) => ({
          ...prev,
          materials: prev.materials.map((m) =>
            m.id === target.id
              ? {
                  ...m,
                  mpkwReserveQty: nextReserve,
                  mpkwReservations: updatedReservations,
                  lastUpdatedBy: activeUser.name,
                  lastUpdatedAt: timestamp,
                }
              : m
          ),
          transactions: [dispatchTxn, ...prev.transactions],
        }));

        pushToast(
          'success',
          `601 Reserved Dispatch (MPKW / RESERVE → CUSTOMER)`,
          `${target.sku}: ${payload.quantity} ${target.unit} dispatched to ${payload.customer.trim()}`
        );
        return { ok: true };
      }

      if (payload.quantity > prevMpkw) {
        return {
          ok: false,
          error: `Dispatch quantity exceeds MPKW / UNRESTRICTED balance (${prevMpkw} ${target.unit}).`,
        };
      }
      const nextMpkw = Number((prevMpkw - payload.quantity).toFixed(2));
      const dispatchTxn: Transaction = {
        id: createUniqueId('TXN'),
        timestamp,
        type: 'WAREHOUSE_MOVEMENT',
        movementCode: '601',
        factoryLocation: 'MPKW',
        fromLocation: 'MPKW / UNRESTRICTED',
        toLocation: 'CUSTOMER',
        materialId: target.id,
        sku: target.sku,
        materialName: target.name,
        quantity: payload.quantity,
        unit: target.unit,
        previousStock: prevMpkw,
        resultingStock: nextMpkw,
        reference: payload.reference.trim(),
        counterparty: payload.customer.trim(),
        batchOrLot: payload.batchOrLot.trim() || 'CUST-DISPATCH',
        remarks: `${payload.remarks.trim()} (Dispatch Value ₹${(
          payload.quantity * resolveMaterialUnitPrice(target, fgSalesPriceMap)
        ).toFixed(2)})`,
        operatorName: activeUser.name,
        operatorRole: activeUser.role,
      };

      setStore((prev) => ({
        ...prev,
        materials: prev.materials.map((m) =>
          m.id === target.id
            ? {
                ...m,
                mpkwUnrestrictedQty: nextMpkw,
                lastUpdatedBy: activeUser.name,
                lastUpdatedAt: timestamp,
              }
            : m
        ),
        transactions: [dispatchTxn, ...prev.transactions],
      }));

      pushToast(
        'success',
        `601 Customer Dispatch (MPKW → CUSTOMER)`,
        `${target.sku}: ${payload.quantity} ${target.unit} dispatched to ${payload.customer.trim()}`
      );
      return { ok: true };
    }

    // 651: CUSTOMER -> MPKW / RETURN
    const nextReturn = Number((prevReturn + payload.quantity).toFixed(2));
    const returnTxn: Transaction = {
      id: createUniqueId('TXN'),
      timestamp,
      type: 'WAREHOUSE_MOVEMENT',
      movementCode: '651',
      factoryLocation: 'MPKW',
      fromLocation: 'CUSTOMER',
      toLocation: 'MPKW / RETURN',
      materialId: target.id,
      sku: target.sku,
      materialName: target.name,
      quantity: payload.quantity,
      unit: target.unit,
      previousStock: prevReturn,
      resultingStock: nextReturn,
      reference: payload.reference.trim(),
      counterparty: payload.customer.trim(),
      batchOrLot: payload.batchOrLot.trim() || 'CUST-RETURN',
      remarks: `${payload.remarks.trim()} (MPKW / RETURN: ${prevReturn} → ${nextReturn} ${target.unit})`,
      operatorName: activeUser.name,
      operatorRole: activeUser.role,
    };

    setStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) =>
        m.id === target.id
          ? {
              ...m,
              mpkwReturnQty: nextReturn,
              lastUpdatedBy: activeUser.name,
              lastUpdatedAt: timestamp,
            }
          : m
      ),
      transactions: [returnTxn, ...prev.transactions],
    }));

    pushToast(
      'info',
      `651 Customer Return (CUSTOMER → MPKW / RETURN)`,
      `${target.sku}: +${payload.quantity} ${target.unit} logged in MPKW / RETURN`
    );
    return { ok: true };
  };

  const handleCreateMpkwReservation = (
    payload: CreateMpkwReservationPayload
  ): { ok: boolean; error?: string } => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'warehouse', 'planning')) {
      return {
        ok: false,
        error: 'Only Warehouse (MPKW), Planning, or Admin can reserve FG stock.',
      };
    }
    const target = store.materials.find((m) => m.id === payload.materialId);
    if (!target) {
      return { ok: false, error: 'Selected material no longer exists.' };
    }
    const qty = Number(payload.qty);
    if (!Number.isFinite(qty) || qty <= 0) {
      return { ok: false, error: 'Reserve quantity must be greater than zero.' };
    }
    const customer = payload.customer.trim();
    if (!customer) {
      return { ok: false, error: 'Customer / Party name is required.' };
    }
    const prevUnrestricted = target.mpkwUnrestrictedQty || 0;
    if (qty > prevUnrestricted) {
      return {
        ok: false,
        error: `Reserve qty exceeds MPKW / UNRESTRICTED (${prevUnrestricted} ${target.unit}).`,
      };
    }

    const timestamp = new Date().toISOString();
    const nextUnrestricted = Number((prevUnrestricted - qty).toFixed(2));
    const newEntry: WarehouseReservation = {
      id: createUniqueId('RSV'),
      customer,
      qty: Number(qty.toFixed(2)),
      soNumber: payload.soNumber?.trim() || undefined,
      remarks: payload.remarks?.trim() || undefined,
      reservedBy: activeUser.name,
      reservedAt: timestamp,
    };
    const nextReservations = [...(target.mpkwReservations || []), newEntry];
    const nextReserveQty = Number(
      nextReservations.reduce((sum, r) => sum + r.qty, 0).toFixed(2)
    );

    const txn: Transaction = {
      id: createUniqueId('TXN'),
      timestamp,
      type: 'WAREHOUSE_MOVEMENT',
      movementCode: '311',
      factoryLocation: 'MPKW',
      fromLocation: 'MPKW / UNRESTRICTED',
      toLocation: 'MPKW / RESERVE',
      materialId: target.id,
      sku: target.sku,
      materialName: target.name,
      quantity: newEntry.qty,
      unit: target.unit,
      previousStock: prevUnrestricted,
      resultingStock: nextUnrestricted,
      reference: newEntry.soNumber ? `RSV-${newEntry.soNumber}` : `RSV-${target.sku}`,
      counterparty: customer,
      batchOrLot: 'MPKW-RESERVE',
      remarks: [
        `Reserved for ${customer}`,
        newEntry.soNumber ? `SO ${newEntry.soNumber}` : '',
        newEntry.remarks || '',
      ]
        .filter(Boolean)
        .join(' · '),
      operatorName: activeUser.name,
      operatorRole: activeUser.role,
    };

    setStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) =>
        m.id === target.id
          ? {
              ...m,
              mpkwUnrestrictedQty: nextUnrestricted,
              mpkwReserveQty: nextReserveQty,
              mpkwReservations: nextReservations,
              lastUpdatedBy: activeUser.name,
              lastUpdatedAt: timestamp,
            }
          : m
      ),
      transactions: [txn, ...prev.transactions],
    }));

    pushToast(
      'success',
      `Moved to MPKW / RESERVE`,
      `${target.sku}: ${newEntry.qty} ${target.unit} reserved for ${customer}`
    );
    return { ok: true };
  };

  const handleUpdateMpkwReservation = (
    payload: UpdateMpkwReservationPayload
  ): { ok: boolean; error?: string } => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'warehouse', 'planning')) {
      return {
        ok: false,
        error: 'Only Warehouse (MPKW), Planning, or Admin can edit MPKW reservations.',
      };
    }
    const target = store.materials.find((m) => m.id === payload.materialId);
    if (!target) {
      return { ok: false, error: 'Selected material no longer exists.' };
    }
    const existingList = target.mpkwReservations || [];
    const existing = existingList.find((r) => r.id === payload.reservationId);
    if (!existing) {
      return { ok: false, error: 'Reservation entry no longer exists.' };
    }
    const customer = payload.customer.trim();
    if (!customer) {
      return { ok: false, error: 'Customer / Party name is required.' };
    }
    const nextQty = Number(payload.qty);
    if (!Number.isFinite(nextQty) || nextQty <= 0) {
      return { ok: false, error: 'Quantity must be greater than zero (or use Release).' };
    }

    const delta = Number((nextQty - existing.qty).toFixed(2));
    const prevUnrestricted = target.mpkwUnrestrictedQty || 0;
    if (delta > prevUnrestricted) {
      return {
        ok: false,
        error: `Increase of ${delta} ${target.unit} exceeds MPKW / UNRESTRICTED (${prevUnrestricted} ${target.unit}).`,
      };
    }

    const timestamp = new Date().toISOString();
    const nextUnrestricted = Number((prevUnrestricted - delta).toFixed(2));
    const nextReservations = existingList.map((r) =>
      r.id === existing.id
        ? {
            ...r,
            customer,
            qty: Number(nextQty.toFixed(2)),
            soNumber: payload.soNumber?.trim() || undefined,
            remarks: payload.remarks?.trim() || undefined,
            updatedBy: activeUser.name,
            updatedAt: timestamp,
          }
        : r
    );
    const nextReserveQty = Number(
      nextReservations.reduce((sum, r) => sum + r.qty, 0).toFixed(2)
    );

    const txn: Transaction = {
      id: createUniqueId('TXN'),
      timestamp,
      type: 'WAREHOUSE_MOVEMENT',
      movementCode: '311',
      factoryLocation: 'MPKW',
      fromLocation: delta >= 0 ? 'MPKW / UNRESTRICTED' : 'MPKW / RESERVE',
      toLocation: delta >= 0 ? 'MPKW / RESERVE' : 'MPKW / UNRESTRICTED',
      materialId: target.id,
      sku: target.sku,
      materialName: target.name,
      quantity: Math.abs(delta),
      unit: target.unit,
      previousStock: prevUnrestricted,
      resultingStock: nextUnrestricted,
      reference: payload.soNumber?.trim()
        ? `RSV-EDIT-${payload.soNumber.trim()}`
        : `RSV-EDIT-${target.sku}`,
      counterparty: customer,
      batchOrLot: 'MPKW-RESERVE',
      remarks: [
        `Updated reservation for ${customer} (${existing.qty} → ${nextQty} ${target.unit})`,
        payload.remarks?.trim() || '',
      ]
        .filter(Boolean)
        .join(' · '),
      operatorName: activeUser.name,
      operatorRole: activeUser.role,
    };

    setStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) =>
        m.id === target.id
          ? {
              ...m,
              mpkwUnrestrictedQty: nextUnrestricted,
              mpkwReserveQty: nextReserveQty,
              mpkwReservations: nextReservations,
              lastUpdatedBy: activeUser.name,
              lastUpdatedAt: timestamp,
            }
          : m
      ),
      transactions: [txn, ...prev.transactions],
    }));

    pushToast(
      'success',
      `MPKW Reservation Updated`,
      `${target.sku}: ${customer} → ${nextQty} ${target.unit}`
    );
    return { ok: true };
  };

  const handleReleaseMpkwReservation = (
    materialId: string,
    reservationId: string
  ): { ok: boolean; error?: string } => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'warehouse', 'planning')) {
      return {
        ok: false,
        error: 'Only Warehouse (MPKW), Planning, or Admin can release MPKW reservations.',
      };
    }
    const target = store.materials.find((m) => m.id === materialId);
    if (!target) {
      return { ok: false, error: 'Selected material no longer exists.' };
    }
    const existingList = target.mpkwReservations || [];
    const existing = existingList.find((r) => r.id === reservationId);
    if (!existing) {
      return { ok: false, error: 'Reservation entry no longer exists.' };
    }

    const timestamp = new Date().toISOString();
    const prevUnrestricted = target.mpkwUnrestrictedQty || 0;
    const nextUnrestricted = Number((prevUnrestricted + existing.qty).toFixed(2));
    const nextReservations = existingList.filter((r) => r.id !== reservationId);
    const nextReserveQty = Number(
      nextReservations.reduce((sum, r) => sum + r.qty, 0).toFixed(2)
    );

    const txn: Transaction = {
      id: createUniqueId('TXN'),
      timestamp,
      type: 'WAREHOUSE_MOVEMENT',
      movementCode: '311',
      factoryLocation: 'MPKW',
      fromLocation: 'MPKW / RESERVE',
      toLocation: 'MPKW / UNRESTRICTED',
      materialId: target.id,
      sku: target.sku,
      materialName: target.name,
      quantity: existing.qty,
      unit: target.unit,
      previousStock: prevUnrestricted,
      resultingStock: nextUnrestricted,
      reference: existing.soNumber
        ? `RSV-REL-${existing.soNumber}`
        : `RSV-REL-${target.sku}`,
      counterparty: existing.customer,
      batchOrLot: 'MPKW-RESERVE',
      remarks: `Released ${existing.qty} ${target.unit} reserved for ${existing.customer} back to MPKW / UNRESTRICTED`,
      operatorName: activeUser.name,
      operatorRole: activeUser.role,
    };

    setStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) =>
        m.id === target.id
          ? {
              ...m,
              mpkwUnrestrictedQty: nextUnrestricted,
              mpkwReserveQty: nextReserveQty,
              mpkwReservations: nextReservations,
              lastUpdatedBy: activeUser.name,
              lastUpdatedAt: timestamp,
            }
          : m
      ),
      transactions: [txn, ...prev.transactions],
    }));

    pushToast(
      'info',
      `Released from MPKW / RESERVE`,
      `${target.sku}: ${existing.qty} ${target.unit} (${existing.customer}) returned to MPKW / UNRESTRICTED`
    );
    return { ok: true };
  };

  const handleSaveSupplierProfile = (
    payload: SaveSupplierProfilePayload
  ): { ok: boolean; error?: string; profile?: SupplierProfile } => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning')) {
      return { ok: false, error: 'Only Planning or Admin can save Supplier Address profiles.' };
    }
    const cleanName = payload.supplierName.trim();
    if (!cleanName) {
      return { ok: false, error: 'Supplier Name is required.' };
    }
    const now = new Date().toISOString();
    const existing =
      (payload.id && store.supplierProfiles.find((s) => s.id === payload.id)) ||
      store.supplierProfiles.find(
        (s) => s.supplierName.toLowerCase() === cleanName.toLowerCase()
      );

    const profile: SupplierProfile = {
      id: existing ? existing.id : createUniqueId('SUP'),
      supplierName: cleanName,
      addressName: payload.addressName.trim() || `${cleanName}-Billing-1`,
      address: payload.address.trim(),
      phone: payload.phone.trim(),
      gstin: payload.gstin.trim().toUpperCase(),
      gstCategory: payload.gstCategory,
      stateNameAndCode: payload.stateNameAndCode.trim(),
      updatedAt: now,
    };

    setStore((prev) => ({
      ...prev,
      supplierProfiles: existing
        ? prev.supplierProfiles.map((s) => (s.id === existing.id ? profile : s))
        : [profile, ...prev.supplierProfiles],
    }));

    pushToast(
      'success',
      'Supplier Address Saved',
      `${profile.supplierName} (${profile.gstin || profile.gstCategory})`
    );
    return { ok: true, profile };
  };

  const handleDeleteSupplierProfile = (profileId: string) => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning')) return;
    setStore((prev) => ({
      ...prev,
      supplierProfiles: prev.supplierProfiles.filter((s) => s.id !== profileId),
    }));
    pushToast('warning', 'Supplier Address Deleted', 'Removed from saved supplier profiles');
  };

  const handleCreatePo = (
    payload: CreatePoPayload
  ): { ok: boolean; error?: string; createdPo?: PurchaseOrder } => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning')) {
      return { ok: false, error: 'Only Planning Department or Admin can release Purchase Orders.' };
    }
    if (
      store.purchaseOrders.some(
        (po) => po.poNumber.toLowerCase() === payload.poNumber.trim().toLowerCase()
      )
    ) {
      return { ok: false, error: `Purchase Order "${payload.poNumber}" already exists.` };
    }

    const materialMap = new Map(store.materials.map((m) => [m.id, m]));
    const items = [];
    for (let i = 0; i < payload.items.length; i += 1) {
      const line = payload.items[i];
      const mat = materialMap.get(line.materialId);
      if (!mat) {
        return { ok: false, error: `Line ${i + 1}: Selected material not found.` };
      }
      items.push({
        materialId: mat.id,
        sku: mat.sku,
        materialName: mat.name,
        unit: mat.unit,
        orderedQty: line.orderedQty,
        receivedQty: 0,
        unitPrice: line.unitPrice,
        dueDate: line.dueDate || payload.expectedDate,
        hsnCode: line.hsnCode || mat.hsnCode,
        discountPercent: line.discountPercent,
        gstRate: line.gstRate,
        taxableAmount: line.taxableAmount,
        cgstRate: line.cgstRate,
        cgstAmount: line.cgstAmount,
        sgstRate: line.sgstRate,
        sgstAmount: line.sgstAmount,
        igstRate: line.igstRate,
        igstAmount: line.igstAmount,
        totalTaxAmount: line.totalTaxAmount,
        grandTotal: line.grandTotal,
      });
    }

    const now = new Date().toISOString();
    const newPo: PurchaseOrder = {
      id: createUniqueId('PO'),
      poNumber: payload.poNumber,
      referenceNo: payload.referenceNo || payload.poNumber,
      supplier: payload.supplier,
      orderDate: payload.orderDate,
      expectedDate: payload.expectedDate,
      status: 'OPEN',
      approvalStatus: 'PENDING_ADMIN',
      paymentTerms: payload.paymentTerms,
      dispatchedThrough: payload.dispatchedThrough,
      destination: payload.destination,
      termsOfDelivery: payload.termsOfDelivery,
      taxTemplate: payload.taxTemplate,
      discountPercent: payload.discountPercent,
      discountAmount: payload.discountAmount,
      taxableTotal: payload.taxableTotal,
      totalCgst: payload.totalCgst,
      totalSgst: payload.totalSgst,
      totalIgst: payload.totalIgst,
      totalTaxAmount: payload.totalTaxAmount,
      grandTotal: payload.grandTotal,
      roundingAdjustment: payload.roundingAdjustment,
      roundedTotal: payload.roundedTotal,
      amountInWords: payload.amountInWords,
      supplierAddressName: payload.supplierAddressName,
      supplierAddress: payload.supplierAddress,
      supplierPhone: payload.supplierPhone,
      supplierGstin: payload.supplierGstin,
      supplierGstCategory: payload.supplierGstCategory,
      supplierState: payload.supplierState,
      companyName: payload.companyName,
      companyAddressName: payload.companyAddressName,
      companyAddress: payload.companyAddress,
      companyPhone: payload.companyPhone,
      companyEmail: payload.companyEmail,
      companyGstin: payload.companyGstin,
      companyState: payload.companyState,
      companyCin: payload.companyCin,
      companyPan: payload.companyPan,
      deliverySchedule: payload.deliverySchedule,
      remarks: payload.remarks,
      createdBy: activeUser.name,
      createdAt: now,
      items,
    };

    const poPriceByMatId = new Map<string, number>();
    payload.items.forEach((it) => {
      if (Number.isFinite(it.unitPrice) && it.unitPrice >= 0) {
        poPriceByMatId.set(it.materialId, it.unitPrice);
      }
    });

    const poCreatorAccount = store.users.find((u) => u.id === activeUser.id);
    const pendingPoNotification: AdminNotification = {
      id: createUniqueId('NTF'),
      type: 'PO_PENDING_APPROVAL',
      severity: 'info',
      title: `PO Awaiting Verification & Approval · ${newPo.poNumber}`,
      detail: `${newPo.supplier} · ${newPo.items.length} item(s) · Grand Total ₹${(
        newPo.roundedTotal ??
        newPo.grandTotal ??
        0
      ).toLocaleString('en-IN', { maximumFractionDigits: 2 })} · Open View & Approve to verify and generate PDF.`,
      userId: activeUser.id,
      userName: activeUser.name,
      employeeCode: activeUser.employeeCode,
      username: poCreatorAccount?.username || activeUser.employeeCode,
      userRole: activeUser.role,
      userPosition: poCreatorAccount?.position || activeUser.title,
      poId: newPo.id,
      poNumber: newPo.poNumber,
      supplier: newPo.supplier,
      valueImpact: newPo.roundedTotal ?? newPo.grandTotal ?? 0,
      timestamp: now,
      read: false,
    };

    setStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) => {
        const notedPrice = poPriceByMatId.get(m.id);
        if (typeof notedPrice !== 'number') return m;
        const shouldSyncMaster =
          Boolean(payload.syncMasterUnitPrice) || (m.unitPrice === 0 && notedPrice > 0);
        return {
          ...m,
          lastPoPrice: notedPrice,
          lastPoNumber: newPo.poNumber,
          lastPoDate: newPo.orderDate,
          lastPoSupplier: newPo.supplier,
          ...(shouldSyncMaster ? { unitPrice: notedPrice } : {}),
          lastUpdatedBy: activeUser.name,
          lastUpdatedAt: now,
        };
      }),
      purchaseOrders: [newPo, ...prev.purchaseOrders],
      notifications: [pendingPoNotification, ...prev.notifications],
    }));

    pushToast(
      'warning',
      `PO Submitted · ${newPo.poNumber}`,
      `${newPo.supplier} · Waiting for Admin "View & Approve" verification before PDF generation`
    );
    return { ok: true, createdPo: newPo };
  };

  const handleApprovePo = (
    poId: string
  ): { ok: boolean; error?: string; approvedPo?: PurchaseOrder } => {
    if (!activeUser || !hasRole(activeUser.roles, 'admin')) {
      return { ok: false, error: 'Only Admin can approve Purchase Orders and generate the PDF.' };
    }
    const target = store.purchaseOrders.find((p) => p.id === poId);
    if (!target) {
      return { ok: false, error: 'Purchase Order no longer exists.' };
    }
    const now = new Date().toISOString();
    const approvedPo: PurchaseOrder = {
      ...target,
      approvalStatus: 'APPROVED',
      approvedBy: activeUser.name,
      approvedAt: now,
      updatedBy: activeUser.name,
      updatedAt: now,
    };

    setStore((prev) => ({
      ...prev,
      purchaseOrders: prev.purchaseOrders.map((p) => (p.id === poId ? approvedPo : p)),
      notifications: prev.notifications.map((n) =>
        n.type === 'PO_PENDING_APPROVAL' && n.poId === poId ? { ...n, read: true } : n
      ),
    }));

    pushToast(
      'success',
      `PO Verified, Approved & PDF Generated · ${approvedPo.poNumber}`,
      `Approved by ${activeUser.name} · ${approvedPo.supplier}`
    );
    return { ok: true, approvedPo };
  };

  const handleUpdatePo = (
    poId: string,
    payload: CreatePoPayload
  ): { ok: boolean; error?: string; updatedPo?: PurchaseOrder } => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning')) {
      return { ok: false, error: 'Only Planning Department or Admin can edit Purchase Orders.' };
    }
    const target = store.purchaseOrders.find((p) => p.id === poId);
    if (!target) {
      return { ok: false, error: 'Purchase Order no longer exists.' };
    }
    if (
      store.purchaseOrders.some(
        (po) =>
          po.id !== poId &&
          po.poNumber.toLowerCase() === payload.poNumber.trim().toLowerCase()
      )
    ) {
      return { ok: false, error: `Purchase Order "${payload.poNumber}" already exists.` };
    }

    const materialMap = new Map(store.materials.map((m) => [m.id, m]));
    const usedPrevIndices = new Set<number>();
    const items = [];
    for (let i = 0; i < payload.items.length; i += 1) {
      const line = payload.items[i];
      const mat = materialMap.get(line.materialId);
      if (!mat) {
        return { ok: false, error: `Line ${i + 1}: Selected material not found.` };
      }

      // Preserve receivedQty from matching original PO line
      let matchedPrevIdx = -1;
      if (
        i < target.items.length &&
        !usedPrevIndices.has(i) &&
        target.items[i].materialId === mat.id
      ) {
        matchedPrevIdx = i;
      } else {
        matchedPrevIdx = target.items.findIndex(
          (prevLine, idx) => !usedPrevIndices.has(idx) && prevLine.materialId === mat.id
        );
      }
      let prevReceived = 0;
      let prevShortClosedFrom: number | undefined;
      if (matchedPrevIdx !== -1) {
        usedPrevIndices.add(matchedPrevIdx);
        prevReceived = target.items[matchedPrevIdx].receivedQty || 0;
        prevShortClosedFrom = target.items[matchedPrevIdx].shortClosedFromQty;
      }

      if (line.orderedQty < prevReceived) {
        return {
          ok: false,
          error: `${mat.sku}: Ordered Qty (${line.orderedQty}) cannot be lower than already received 101 Qty (${prevReceived}).`,
        };
      }

      items.push({
        materialId: mat.id,
        sku: mat.sku,
        materialName: mat.name,
        unit: mat.unit,
        orderedQty: line.orderedQty,
        receivedQty: prevReceived,
        unitPrice: line.unitPrice,
        dueDate: line.dueDate || payload.expectedDate,
        hsnCode: line.hsnCode || mat.hsnCode,
        discountPercent: line.discountPercent,
        gstRate: line.gstRate,
        taxableAmount: line.taxableAmount,
        cgstRate: line.cgstRate,
        cgstAmount: line.cgstAmount,
        sgstRate: line.sgstRate,
        sgstAmount: line.sgstAmount,
        igstRate: line.igstRate,
        igstAmount: line.igstAmount,
        totalTaxAmount: line.totalTaxAmount,
        grandTotal: line.grandTotal,
        ...(prevShortClosedFrom ? { shortClosedFromQty: prevShortClosedFrom } : {}),
      });
    }

    // Ensure no line with already-received 101 qty was silently removed
    const droppedReceivedLine = target.items.find(
      (prevLine, idx) => !usedPrevIndices.has(idx) && (prevLine.receivedQty || 0) > 0
    );
    if (droppedReceivedLine) {
      return {
        ok: false,
        error: `Cannot remove ${droppedReceivedLine.sku} because ${droppedReceivedLine.receivedQty} ${droppedReceivedLine.unit} has already been inwarded via 101.`,
      };
    }

    const allReceived =
      items.length > 0 && items.every((l) => l.receivedQty >= l.orderedQty);
    const anyReceived = items.some((l) => l.receivedQty > 0);
    const nextStatus: PurchaseOrder['status'] = allReceived
      ? 'RECEIVED'
      : anyReceived
        ? 'PARTIAL'
        : 'OPEN';

    const now = new Date().toISOString();
    const updatedPo: PurchaseOrder = {
      ...target,
      poNumber: payload.poNumber,
      referenceNo: payload.referenceNo || payload.poNumber,
      supplier: payload.supplier,
      orderDate: payload.orderDate,
      expectedDate: payload.expectedDate,
      status: nextStatus,
      paymentTerms: payload.paymentTerms,
      dispatchedThrough: payload.dispatchedThrough,
      destination: payload.destination,
      termsOfDelivery: payload.termsOfDelivery,
      taxTemplate: payload.taxTemplate,
      discountPercent: payload.discountPercent,
      discountAmount: payload.discountAmount,
      taxableTotal: payload.taxableTotal,
      totalCgst: payload.totalCgst,
      totalSgst: payload.totalSgst,
      totalIgst: payload.totalIgst,
      totalTaxAmount: payload.totalTaxAmount,
      grandTotal: payload.grandTotal,
      roundingAdjustment: payload.roundingAdjustment,
      roundedTotal: payload.roundedTotal,
      amountInWords: payload.amountInWords,
      supplierAddressName: payload.supplierAddressName,
      supplierAddress: payload.supplierAddress,
      supplierPhone: payload.supplierPhone,
      supplierGstin: payload.supplierGstin,
      supplierGstCategory: payload.supplierGstCategory,
      supplierState: payload.supplierState,
      companyName: payload.companyName,
      companyAddressName: payload.companyAddressName,
      companyAddress: payload.companyAddress,
      companyPhone: payload.companyPhone,
      companyEmail: payload.companyEmail,
      companyGstin: payload.companyGstin,
      companyState: payload.companyState,
      companyCin: payload.companyCin,
      companyPan: payload.companyPan,
      deliverySchedule: payload.deliverySchedule,
      remarks: payload.remarks,
      updatedBy: activeUser.name,
      updatedAt: now,
      items,
    };

    const poPriceByMatId = new Map<string, number>();
    payload.items.forEach((it) => {
      if (Number.isFinite(it.unitPrice) && it.unitPrice >= 0) {
        poPriceByMatId.set(it.materialId, it.unitPrice);
      }
    });

    setStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) => {
        const notedPrice = poPriceByMatId.get(m.id);
        if (typeof notedPrice !== 'number') return m;
        const shouldSyncMaster =
          Boolean(payload.syncMasterUnitPrice) || (m.unitPrice === 0 && notedPrice > 0);
        return {
          ...m,
          lastPoPrice: notedPrice,
          lastPoNumber: updatedPo.poNumber,
          lastPoDate: updatedPo.orderDate,
          lastPoSupplier: updatedPo.supplier,
          ...(shouldSyncMaster ? { unitPrice: notedPrice } : {}),
          lastUpdatedBy: activeUser.name,
          lastUpdatedAt: now,
        };
      }),
      purchaseOrders: prev.purchaseOrders.map((p) => (p.id === poId ? updatedPo : p)),
    }));

    pushToast(
      'success',
      `Purchase Order Updated · ${updatedPo.poNumber}`,
      `${updatedPo.supplier} · Status: ${updatedPo.status}`
    );
    return { ok: true, updatedPo };
  };

  const handleShortClosePo = (
    poId: string,
    options?: { lineIndex?: number; note?: string }
  ): { ok: boolean; error?: string; updatedPo?: PurchaseOrder } => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning')) {
      return { ok: false, error: 'Only Planning Department or Admin can close Purchase Orders.' };
    }
    const target = store.purchaseOrders.find((p) => p.id === poId);
    if (!target) {
      return { ok: false, error: 'Purchase Order no longer exists.' };
    }

    let changedCount = 0;
    const adjustedSummaries: string[] = [];
    const adjustedSkuQtyMap = new Map<string, { oldQty: number; newQty: number }>();

    const adjustedLines = target.items.map((line, idx) => {
      const isTargetLine =
        typeof options?.lineIndex === 'number' ? idx === options.lineIndex : true;
      if (!isTargetLine) return line;
      const canClosePartial = line.receivedQty > 0 && line.orderedQty > line.receivedQty;
      const isZeroLineInFullClose =
        typeof options?.lineIndex !== 'number' &&
        line.receivedQty === 0 &&
        line.orderedQty > 0 &&
        target.items.some((other) => other.receivedQty > 0);

      if (!canClosePartial && !isZeroLineInFullClose) return line;
      changedCount += 1;
      const origQty = line.shortClosedFromQty ?? line.orderedQty;
      const newQty = Number(line.receivedQty.toFixed(2));
      adjustedSummaries.push(`${line.sku}: ${line.orderedQty} → ${newQty}`);
      adjustedSkuQtyMap.set(line.sku.trim().toUpperCase(), {
        oldQty: line.orderedQty,
        newQty,
      });
      return {
        ...line,
        orderedQty: newQty,
        shortClosedFromQty: origQty,
      };
    });

    if (changedCount === 0) {
      return {
        ok: false,
        error: 'No partial lines with received 101 qty found to short-close.',
      };
    }

    const taxSummary = computeOrderTaxes(
      adjustedLines.map((l) => ({
        hsnCode: l.hsnCode || '39269099',
        quantity: l.orderedQty,
        unitPrice: l.unitPrice,
        discountPercent: l.discountPercent || 0,
        gstRate: l.gstRate ?? 18,
      })),
      target.taxTemplate || 'OUT_STATE',
      target.discountPercent || 0,
      target.roundingAdjustment === 0 && target.grandTotal !== target.roundedTotal,
      'INPUT'
    );

    const recomputedItems = adjustedLines.map((line, idx) => {
      const lt = taxSummary.lineTaxes[idx];
      if (!lt) return line;
      return {
        ...line,
        taxableAmount: lt.taxableAmount,
        cgstRate: lt.cgstRate,
        cgstAmount: lt.cgstAmount,
        sgstRate: lt.sgstRate,
        sgstAmount: lt.sgstAmount,
        igstRate: lt.igstRate,
        igstAmount: lt.igstAmount,
        totalTaxAmount: lt.totalTaxAmount,
        grandTotal: lt.grandTotal,
      };
    });

    // Update single-row delivery schedule entry if it matched the original ordered qty
    const nextSchedule = (target.deliverySchedule || []).map((s) => {
      const adj = adjustedSkuQtyMap.get(s.itemCode.trim().toUpperCase());
      if (adj && Math.abs(s.scheduledQty - adj.oldQty) < 0.01) {
        return { ...s, scheduledQty: adj.newQty };
      }
      return s;
    });

    const allReceived =
      recomputedItems.length > 0 &&
      recomputedItems.every((l) => l.receivedQty >= l.orderedQty);
    const anyReceived = recomputedItems.some((l) => l.receivedQty > 0);
    const nextStatus: PurchaseOrder['status'] = allReceived
      ? 'RECEIVED'
      : anyReceived
        ? 'PARTIAL'
        : 'OPEN';

    const now = new Date().toISOString();
    const noteText =
      options?.note?.trim() || `Short-closed at received qty (${adjustedSummaries.join(', ')})`;
    const nextRemarks = target.remarks
      ? `${target.remarks} · [${noteText}]`
      : `[${noteText}]`;

    const updatedPo: PurchaseOrder = {
      ...target,
      status: nextStatus,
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
      deliverySchedule: nextSchedule,
      remarks: nextRemarks,
      shortClosedAt: now,
      shortClosedBy: activeUser.name,
      shortCloseNote: noteText,
      updatedAt: now,
      updatedBy: activeUser.name,
      items: recomputedItems,
    };

    setStore((prev) => ({
      ...prev,
      purchaseOrders: prev.purchaseOrders.map((p) => (p.id === poId ? updatedPo : p)),
    }));

    pushToast(
      'success',
      `PO Closed at Received Qty · ${updatedPo.poNumber}`,
      adjustedSummaries.join(' · ')
    );
    return { ok: true, updatedPo };
  };

  const handleDeletePo = (poId: string) => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning')) {
      pushToast('error', 'Permission Denied', 'Only Planning or Admin can delete Purchase Orders.');
      return;
    }
    const target = store.purchaseOrders.find((p) => p.id === poId);
    if (!target) return;

    setStore((prev) => ({
      ...prev,
      purchaseOrders: prev.purchaseOrders.filter((p) => p.id !== poId),
    }));
    if (prefilledPo?.id === poId) setPrefilledPo(null);
    if (editingPoIdForNav === poId) setEditingPoIdForNav(null);

    pushToast(
      'warning',
      `Purchase Order Deleted · ${target.poNumber}`,
      `${target.supplier} (${target.items.length} line(s))`
    );
  };

  const handleRunPoRetentionCleanup = () => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning')) {
      pushToast('error', 'Permission Denied', 'Only Planning or Admin can clean up expired POs.');
      return;
    }
    const pruned = pruneExpiredPurchaseOrders(store, { force: true });
    if (!pruned.changed || pruned.removedPos.length === 0) {
      pushToast(
        'info',
        'No Expired POs Found',
        `All current PO PDF records are within the last ${
          store.poRetentionMonths || DEFAULT_PO_RETENTION_MONTHS
        } months (cutoff ${pruned.cutoffIso}).`
      );
      return;
    }

    const removedIds = new Set(pruned.removedPos.map((p) => p.id));
    setStore(pruned.state);
    if (prefilledPo && removedIds.has(prefilledPo.id)) setPrefilledPo(null);
    if (editingPoIdForNav && removedIds.has(editingPoIdForNav)) setEditingPoIdForNav(null);

    pushToast(
      'success',
      `Cleaned ${pruned.removedPos.length} Expired PO(s)`,
      `Deleted PO & PDF history prior to ${pruned.cutoffIso}; latest material PO rates preserved.`
    );
  };

  const handleUpdatePoRetentionPolicy = (patch: {
    poAutoDeleteEnabled?: boolean;
    poRetentionMonths?: number;
  }) => {
    if (!activeUser || !activeUser.roles.includes('admin')) {
      pushToast('error', 'Admin Only', 'Only Admins can change PO retention policy.');
      return;
    }

    const nextMonths =
      typeof patch.poRetentionMonths === 'number' && patch.poRetentionMonths >= 1
        ? Math.floor(patch.poRetentionMonths)
        : store.poRetentionMonths || DEFAULT_PO_RETENTION_MONTHS;
    const nextEnabled =
      typeof patch.poAutoDeleteEnabled === 'boolean'
        ? patch.poAutoDeleteEnabled
        : store.poAutoDeleteEnabled !== false;

    const updatedBase: PersistedStoreState = {
      ...store,
      poRetentionMonths: nextMonths,
      poAutoDeleteEnabled: nextEnabled,
    };

    const pruned = nextEnabled
      ? pruneExpiredPurchaseOrders(updatedBase, { months: nextMonths })
      : { state: updatedBase, removedPos: [], cutoffIso: '', changed: false };

    setStore(pruned.state);
    if (pruned.removedPos.length > 0) {
      const removedIds = new Set(pruned.removedPos.map((p) => p.id));
      if (prefilledPo && removedIds.has(prefilledPo.id)) setPrefilledPo(null);
      if (editingPoIdForNav && removedIds.has(editingPoIdForNav)) setEditingPoIdForNav(null);
      pushToast(
        'success',
        `PO Retention Updated · Cleaned ${pruned.removedPos.length} Old PO(s)`,
        `Kept last ${nextMonths} months of PO PDF history.`
      );
    } else {
      pushToast(
        'info',
        'PO Retention Policy Updated',
        nextEnabled
          ? `Auto-delete enabled: keeps last ${nextMonths} months of PO PDF history.`
          : 'Auto-delete paused (manual cleanup still available).'
      );
    }
  };

  const handlePostScrap = (payload: {
    materialId: string;
    location?: FactoryLocationCode;
    quantity: number;
    source: 'store' | 'bloc';
    reference: string;
    costCenter: string;
    date: string;
    remarks: string;
  }): { ok: boolean; error?: string } => {
    const loc: FactoryLocationCode = payload.location || 'MPKS';
    if (
      !activeUser ||
      !hasRoleOrAdmin(activeUser.roles, 'quality', 'production', 'warehouse')
    ) {
      return {
        ok: false,
        error: 'Only Quality, Production, Warehouse, or Admin can post 551 Scrap Write-Offs.',
      };
    }

    const target = store.materials.find((m) => m.id === payload.materialId);
    if (!target) {
      return { ok: false, error: 'Selected material no longer exists.' };
    }
    if (payload.quantity <= 0 || Number.isNaN(payload.quantity)) {
      return { ok: false, error: 'Scrap quantity must be greater than zero.' };
    }

    const prevUnrestricted =
      loc === 'MPKS'
        ? target.currentStock
        : loc === 'MPKP'
          ? target.mpkpUnrestrictedQty || 0
          : target.mpkwUnrestrictedQty || 0;
    const prevBloc =
      loc === 'MPKS'
        ? target.blocLocQty || 0
        : loc === 'MPKP'
          ? target.mpkpBlocLocQty || 0
          : target.mpkwBlocLocQty || 0;

    if (payload.source === 'store' && payload.quantity > prevUnrestricted) {
      return {
        ok: false,
        error: `Scrap quantity exceeds available ${loc} / UNRESTRICTED stock (${prevUnrestricted} ${target.unit}).`,
      };
    }
    if (payload.source === 'bloc' && payload.quantity > prevBloc) {
      return {
        ok: false,
        error: `Scrap quantity exceeds ${loc} / BLOC LOC balance (${prevBloc} ${target.unit}).`,
      };
    }

    const now = new Date();
    const chosenDate = payload.date
      ? new Date(`${payload.date}T${now.toTimeString().slice(0, 8)}`)
      : now;
    const timestamp = Number.isNaN(chosenDate.getTime()) ? now.toISOString() : chosenDate.toISOString();

    const nextUnrestricted =
      payload.source === 'store'
        ? Number((prevUnrestricted - payload.quantity).toFixed(2))
        : prevUnrestricted;
    const nextBloc =
      payload.source === 'bloc'
        ? Number((prevBloc - payload.quantity).toFixed(2))
        : prevBloc;

    const fromSub = payload.source === 'bloc' ? 'BLOC LOC' : 'UNRESTRICTED';
    const scrapTxn: Transaction = {
      id: createUniqueId('TXN'),
      timestamp,
      type: 'SCRAP',
      movementCode: '551',
      factoryLocation: loc,
      fromLocation: `${loc} / ${fromSub}`,
      toLocation: 'SCRAP',
      materialId: target.id,
      sku: target.sku,
      materialName: target.name,
      quantity: payload.quantity,
      unit: target.unit,
      previousStock: prevUnrestricted,
      resultingStock: nextUnrestricted,
      ...(payload.source === 'bloc'
        ? { blocLocPrevious: prevBloc, blocLocResulting: nextBloc }
        : {}),
      reference: payload.reference.trim(),
      counterparty: `Scrap (${loc}) · ${payload.costCenter}`,
      batchOrLot: payload.source === 'bloc' ? `${loc}-SCRAP-BLOC` : `${loc}-SCRAP-UNRES`,
      remarks: `${payload.remarks.trim()} (Write-Off Value ₹${(
        payload.quantity * resolveMaterialUnitPrice(target, fgSalesPriceMap)
      ).toFixed(2)})`,
      operatorName: activeUser.name,
      operatorRole: activeUser.role,
    };

    setStore((prev) => ({
      ...prev,
      materials: prev.materials.map((m) =>
        m.id === target.id
          ? {
              ...m,
              ...(loc === 'MPKS'
                ? { currentStock: nextUnrestricted, blocLocQty: nextBloc }
                : loc === 'MPKP'
                  ? { mpkpUnrestrictedQty: nextUnrestricted, mpkpBlocLocQty: nextBloc }
                  : { mpkwUnrestrictedQty: nextUnrestricted, mpkwBlocLocQty: nextBloc }),
              lastUpdatedBy: activeUser.name,
              lastUpdatedAt: timestamp,
            }
          : m
      ),
      transactions: [scrapTxn, ...prev.transactions],
    }));

    pushToast(
      'warning',
      `551 Scrap Write-Off (${loc} / ${fromSub}) · ${target.sku}`,
      `${payload.quantity} ${target.unit} written off to ${payload.costCenter}`
    );
    return { ok: true };
  };

  const handleResetFactoryData = async () => {
    const fresh = await resetStoreStateAsync(store.activeRole, store.activeUserId, store.users);
    prevStoreRef.current = fresh;
    skipNextSyncRef.current = true;
    setStore(fresh);
    setIsResetConfirmOpen(false);
    setActiveTab('inventory');
    pushToast('info', 'Store Data Reset', 'Restored 12 cookware raw materials and baseline audit logs.');
  };

  const handleClearCompanyData = async () => {
    if (!activeUser || !activeUser.roles.includes('admin')) {
      setIsClearDataConfirmOpen(false);
      return;
    }
    const cleared = await clearCompanyDataAsync(
      store.users,
      store.activeRole,
      store.activeUserId
    );
    prevStoreRef.current = cleared;
    skipNextSyncRef.current = true;
    setStore(cleared);
    setIsClearDataConfirmOpen(false);
    setActiveTab('inventory');
    pushToast(
      'info',
      'Old Company Data Deleted',
      'Cleared all MPKS, MPKP & MPKW stock, orders, BOM, and audit logs. Operator logins preserved — ready for new data import.'
    );
  };

  const handleRestoreBackup = async (restored: PersistedStoreState) => {
    const res = await replaceStoreStateAsync(restored);
    if (!res.ok) {
      pushToast('error', 'Backup Restore Failed', res.error);
      return;
    }
    prevStoreRef.current = restored;
    skipNextSyncRef.current = true;
    setStore(restored);
    setActiveTab('inventory');
    pushToast(
      'success',
      'Full Store Backup Restored',
      `${restored.materials.length.toLocaleString('en-IN')} materials & ${restored.transactions.length.toLocaleString('en-IN')} transactions loaded into IndexedDB.`
    );
  };

  const handleCreateUser = async (payload: {
    name: string;
    employeeCode: string;
    position: string;
    role: Role;
    roles?: Role[];
    department: string;
    username: string;
    password: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!activeUser || !activeUser.roles.includes('admin')) {
      return { ok: false, error: 'Only Admins can create operator logins.' };
    }
    if (store.users.some((u) => u.username.toLowerCase() === payload.username.toLowerCase())) {
      return { ok: false, error: `Username "${payload.username}" is already assigned.` };
    }
    if (
      store.users.some((u) => u.employeeCode.toLowerCase() === payload.employeeCode.toLowerCase())
    ) {
      return { ok: false, error: `Employee code "${payload.employeeCode}" already exists.` };
    }

    const normalizedRoles =
      payload.roles && payload.roles.length > 0
        ? Array.from(new Set(payload.roles))
        : [payload.role];
    const primaryRole = pickPrimaryRole(normalizedRoles);

    const newUser: UserAccount = {
      id: `usr-${Date.now().toString(36)}`,
      name: payload.name,
      employeeCode: payload.employeeCode,
      position: payload.position,
      department: payload.department,
      username: payload.username,
      role: primaryRole,
      roles: normalizedRoles,
      isActive: true,
      createdAt: new Date().toISOString(),
    };

    try {
      const { user: createdUser } = await createServerUser(newUser, payload.password.trim());
      setStore((prev) => ({ ...prev, users: [createdUser, ...prev.users] }));
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Unable to create the account on the ERP server.',
      };
    }

    pushToast(
      'success',
      `Login Created for ${newUser.name}`,
      `${newUser.position} → ${normalizedRoles.map((r) => r.toUpperCase()).join(' + ')} access (${newUser.username})`
    );
    return { ok: true };
  };

  const handleUpdateUser = async (
    userId: string,
    payload: {
      name: string;
      employeeCode: string;
      position: string;
      role: Role;
      roles?: Role[];
      department: string;
      username: string;
      password: string;
    }
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!activeUser || !activeUser.roles.includes('admin')) {
      return { ok: false, error: 'Only Admins can update operator logins.' };
    }
    if (
      store.users.some(
        (u) => u.id !== userId && u.username.toLowerCase() === payload.username.toLowerCase()
      )
    ) {
      return { ok: false, error: `Username "${payload.username}" is already taken.` };
    }
    const normalizedRoles =
      payload.roles && payload.roles.length > 0
        ? Array.from(new Set(payload.roles))
        : [payload.role];
    const primaryRole = pickPrimaryRole(normalizedRoles);

    if (userId === activeUser.id && !normalizedRoles.includes('admin')) {
      return { ok: false, error: 'Cannot downgrade your own active Admin session.' };
    }

    const existing = store.users.find((u) => u.id === userId);
    if (!existing) return { ok: false, error: 'Operator account not found.' };
    const updatedUser: UserAccount = {
      ...existing,
      name: payload.name,
      employeeCode: payload.employeeCode,
      position: payload.position,
      department: payload.department,
      username: payload.username,
      role: primaryRole,
      roles: normalizedRoles,
    };
    try {
      const { user: savedUser } = await updateServerUser(updatedUser, payload.password.trim() || undefined);
      setStore((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === userId ? savedUser : u)),
      }));
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Unable to update the account on the ERP server.',
      };
    }
    pushToast(
      'success',
      `Updated Account · ${payload.name}`,
      `${payload.position} (${normalizedRoles.map((r) => r.toUpperCase()).join(' + ')})`
    );
    return { ok: true };
  };

  const handleToggleUserActive = async (userId: string) => {
    if (!activeUser || !activeUser.roles.includes('admin') || userId === activeUser.id) return;
    const target = store.users.find((u) => u.id === userId);
    if (!target) return;

    const nextActive = !target.isActive;
    try {
      await setServerUserActive(userId, nextActive);
      setStore((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === userId ? { ...u, isActive: nextActive } : u)),
      }));
    } catch (error) {
      pushToast('error', 'Account Update Failed', error instanceof Error ? error.message : undefined);
      return;
    }
    pushToast(
      nextActive ? 'success' : 'warning',
      nextActive ? `Account Enabled · ${target.name}` : `Account Disabled · ${target.name}`,
      `${target.username} (${target.position})`
    );
  };

  const handleConfirmDeleteUser = async () => {
    if (!deletingUser || !activeUser || !activeUser.roles.includes('admin')) return;
    if (deletingUser.id === activeUser.id) return;

    try {
      await deleteServerUser(deletingUser.id);
    } catch (error) {
      pushToast('error', 'Account Deletion Failed', error instanceof Error ? error.message : undefined);
      return;
    }
    setStore((prev) => ({
      ...prev,
      users: prev.users.filter((u) => u.id !== deletingUser.id),
    }));
    pushToast(
      'warning',
      `Removed Operator Account`,
      `${deletingUser.name} (${deletingUser.username})`
    );
    setDeletingUser(null);
  };

  const handleBulkPriceUpdate = (updates: ParsedPriceUpdate[], fileName: string) => {
    if (!activeUser || !activeUser.roles.includes('admin')) return;
    const now = new Date().toISOString();
    const updateMap = new Map(updates.map((u) => [u.materialId, u.newPrice]));
    const unitById = new Map(store.materials.map((m) => [m.id, m.unit]));
    const changedItems = updates.filter((u) => u.newPrice !== u.oldPrice);

    const updatedMaterials = store.materials.map((m) => {
      const nextPrice = updateMap.get(m.id);
      if (nextPrice === undefined) return m;
      return {
        ...m,
        unitPrice: nextPrice,
        lastUpdatedBy: activeUser.name,
        lastUpdatedAt: now,
      };
    });

    const priceAuditEntries: Transaction[] = changedItems.map((u) => ({
      id: createUniqueId('TXN'),
      timestamp: now,
      type: 'OVERRIDE',
      movementCode: 'MR21',
      materialId: u.materialId,
      sku: u.sku,
      materialName: u.name,
      quantity: u.currentStock,
      unit: (unitById.get(u.materialId) || 'Kg') as UnitType,
      previousStock: u.currentStock,
      resultingStock: u.currentStock,
      reference: `PRICE-XLSX-${now.slice(0, 10).replace(/-/g, '')}`,
      counterparty: `Excel Upload (${fileName})`,
      batchOrLot: 'UNIT-PRICE-REVISION',
      remarks: `Unit price updated from ₹${u.oldPrice} to ₹${u.newPrice}`,
      operatorName: activeUser.name,
      operatorRole: activeUser.role,
    }));

    setStore((prev) => ({
      ...prev,
      materials: updatedMaterials,
      transactions: [...priceAuditEntries, ...prev.transactions],
    }));

    pushToast(
      'success',
      `Updated ${changedItems.length} Raw Material Price(s)`,
      `Current values recalculated from ${fileName}`
    );
  };

  const handleBulkStockUpdate = (updates: ParsedStockUpdate[], fileName: string) => {
    if (!activeUser || !activeUser.roles.includes('admin')) return;
    const now = new Date().toISOString();
    const dateStamp = now.slice(0, 10).replace(/-/g, '');
    const existingById = new Map<string, ParsedStockUpdate>();
    updates.forEach((u) => {
      if (u.materialId) existingById.set(u.materialId, u);
    });

    const updatedMaterials = store.materials.map((m) => {
      const upd = existingById.get(m.id);
      if (!upd) return m;
      return {
        ...m,
        name: upd.name,
        materialCategory: upd.materialCategory,
        unit: upd.unit,
        currentStock: upd.newStock,
        qualityInspectionQty: upd.newQualityInspection,
        blocLocQty: upd.newBlocLoc,
        mpkpUnrestrictedQty: upd.newMpkpUnrestricted,
        mpkpQualInsQty: upd.newMpkpQualIns,
        mpkpBlocLocQty: upd.newMpkpBlocLoc,
        mpkwUnrestrictedQty: upd.newMpkwUnrestricted,
        mpkwBlocLocQty: upd.newMpkwBlocLoc,
        mpkwReturnQty: upd.newMpkwReturn,
        unitPrice: upd.newPrice,
        minReorderLevel: upd.hasMslCol ? upd.newMsl : m.minReorderLevel,
        lastUpdatedBy: activeUser.name,
        lastUpdatedAt: now,
      };
    });

    const newMaterials: RawMaterial[] = [];
    const newMatIdBySku = new Map<string, string>();
    updates.forEach((u) => {
      if (!u.isNew) return;
      const newId = createUniqueId('MAT');
      newMatIdBySku.set(u.sku, newId);
      newMaterials.push({
        id: newId,
        sku: u.sku,
        name: u.name,
        grade: '',
        materialCategory: u.materialCategory,
        currentStock: u.newStock,
        qualityInspectionQty: u.newQualityInspection,
        blocLocQty: u.newBlocLoc,
        mpkpUnrestrictedQty: u.newMpkpUnrestricted,
        mpkpQualInsQty: u.newMpkpQualIns,
        mpkpBlocLocQty: u.newMpkpBlocLoc,
        mpkwUnrestrictedQty: u.newMpkwUnrestricted,
        mpkwBlocLocQty: u.newMpkwBlocLoc,
        mpkwReturnQty: u.newMpkwReturn,
        unit: u.unit,
        minReorderLevel: u.hasMslCol ? u.newMsl : undefined,
        binLocation: '',
        unitPrice: u.newPrice,
        lastUpdatedBy: activeUser.name,
        lastUpdatedAt: now,
      });
    });

    const stockAuditEntries: Transaction[] = [];
    updates.forEach((u) => {
      const mpksChanged =
        u.newStock !== u.oldStock ||
        u.newQualityInspection !== u.oldQualityInspection ||
        u.newBlocLoc !== u.oldBlocLoc;
      const mpkpChanged =
        u.newMpkpUnrestricted !== u.oldMpkpUnrestricted ||
        u.newMpkpQualIns !== u.oldMpkpQualIns ||
        u.newMpkpBlocLoc !== u.oldMpkpBlocLoc;
      const mpkwChanged =
        u.newMpkwUnrestricted !== u.oldMpkwUnrestricted ||
        u.newMpkwBlocLoc !== u.oldMpkwBlocLoc ||
        u.newMpkwReturn !== u.oldMpkwReturn;
      const priceChanged = !u.isNew && u.newPrice !== u.oldPrice;
      const mslChanged = Boolean(u.hasMslCol && u.newMsl !== u.oldMsl);

      if (!u.isNew && !mpksChanged && !mpkpChanged && !mpkwChanged && !priceChanged && !mslChanged) {
        return;
      }

      const matId =
        u.materialId || newMatIdBySku.get(u.sku) || createUniqueId('MAT');

      const totalOldU = u.oldStock + u.oldMpkpUnrestricted + u.oldMpkwUnrestricted;
      const totalNewU = u.newStock + u.newMpkpUnrestricted + u.newMpkwUnrestricted;

      const movementCode = u.isNew
        ? '561'
        : totalNewU > totalOldU
          ? '701'
          : totalNewU < totalOldU
            ? '702'
            : u.newBlocLoc !== u.oldBlocLoc ||
                u.newMpkpBlocLoc !== u.oldMpkpBlocLoc ||
                u.newMpkwBlocLoc !== u.oldMpkwBlocLoc
              ? '344'
              : 'MR21';

      const txnType = u.isNew ? 'INWARD' : 'OVERRIDE';

      const primaryFactoryLoc: FactoryLocationCode =
        mpksChanged || u.newStock > 0 || u.newQualityInspection > 0 || u.newBlocLoc > 0
          ? 'MPKS'
          : mpkpChanged ||
              u.newMpkpUnrestricted > 0 ||
              u.newMpkpQualIns > 0 ||
              u.newMpkpBlocLoc > 0
            ? 'MPKP'
            : 'MPKW';

      const notes: string[] = [];
      if (u.isNew) {
        notes.push(
          `New ${u.materialCategory} imported via Excel · MPKS:${u.newStock}/${u.newQualityInspection}/${u.newBlocLoc}, MPKP:${u.newMpkpUnrestricted}/${u.newMpkpQualIns}/${u.newMpkpBlocLoc}, MPKW:${u.newMpkwUnrestricted}/${u.newMpkwBlocLoc}/${u.newMpkwReturn} ${u.unit}`
        );
      } else {
        if (mpksChanged) {
          notes.push(
            `MPKS: ${u.oldStock}/${u.oldQualityInspection}/${u.oldBlocLoc} → ${u.newStock}/${u.newQualityInspection}/${u.newBlocLoc} ${u.unit}`
          );
        }
        if (mpkpChanged) {
          notes.push(
            `MPKP: ${u.oldMpkpUnrestricted}/${u.oldMpkpQualIns}/${u.oldMpkpBlocLoc} → ${u.newMpkpUnrestricted}/${u.newMpkpQualIns}/${u.newMpkpBlocLoc} ${u.unit}`
          );
        }
        if (mpkwChanged) {
          notes.push(
            `MPKW: ${u.oldMpkwUnrestricted}/${u.oldMpkwBlocLoc}/${u.oldMpkwReturn} → ${u.newMpkwUnrestricted}/${u.newMpkwBlocLoc}/${u.newMpkwReturn} ${u.unit}`
          );
        }
      }
      if (priceChanged) {
        notes.push(`Rate: ₹${u.oldPrice} → ₹${u.newPrice}`);
      }
      if (mslChanged) {
        notes.push(`MSL: ${u.oldMsl ?? 'Optional'} → ${u.newMsl ?? 'Optional'}`);
      }

      const movedQty = u.isNew
        ? totalNewU ||
          u.newQualityInspection + u.newBlocLoc + u.newMpkpQualIns + u.newMpkpBlocLoc + u.newMpkwBlocLoc + u.newMpkwReturn
        : Math.abs(totalNewU - totalOldU) ||
          Math.abs(u.newQualityInspection - u.oldQualityInspection) ||
          Math.abs(u.newBlocLoc - u.oldBlocLoc) ||
          Math.abs(u.newMpkpQualIns - u.oldMpkpQualIns) ||
          Math.abs(u.newMpkpBlocLoc - u.oldMpkpBlocLoc) ||
          Math.abs(u.newMpkwBlocLoc - u.oldMpkwBlocLoc) ||
          Math.abs(u.newMpkwReturn - u.oldMpkwReturn);

      stockAuditEntries.push({
        id: createUniqueId('TXN'),
        timestamp: now,
        type: txnType,
        movementCode,
        factoryLocation: primaryFactoryLoc,
        materialId: matId,
        sku: u.sku,
        materialName: u.name,
        quantity: Number(movedQty.toFixed(2)),
        unit: u.unit,
        previousStock: totalOldU,
        resultingStock: totalNewU,
        ...(u.newQualityInspection !== u.oldQualityInspection
          ? { qiPrevious: u.oldQualityInspection, qiResulting: u.newQualityInspection }
          : {}),
        ...(u.newBlocLoc !== u.oldBlocLoc
          ? { blocLocPrevious: u.oldBlocLoc, blocLocResulting: u.newBlocLoc }
          : {}),
        ...(priceChanged ? { previousUnitPrice: u.oldPrice, unitPrice: u.newPrice } : {}),
        reference: `STOCK-XLSX-${dateStamp}`,
        counterparty: `Admin Multi-Location Import (${fileName})`,
        batchOrLot: u.isNew ? 'INITIAL-STOCK-UPLOAD' : 'ADMIN-STOCK-UPLOAD',
        remarks: notes.join(' · '),
        operatorName: activeUser.name,
        operatorRole: activeUser.role,
      });
    });

    // Also sync updated description/unit into BOM items automatically
    const updatedBomItems = store.bomItems.map((b) => {
      const updByFg = existingById.get(b.fgMaterialId);
      const updByRm = existingById.get(b.rmMaterialId);
      if (!updByFg && !updByRm) return b;
      return {
        ...b,
        ...(updByFg ? { fgDescription: updByFg.name } : {}),
        ...(updByRm ? { rmDescription: updByRm.name, uom: updByRm.unit } : {}),
        updatedBy: activeUser.name,
        updatedAt: now,
      };
    });

    const nextMaterials = [...newMaterials, ...updatedMaterials];
    setStore((prev) => ({
      ...prev,
      materials: nextMaterials,
      bomItems: updatedBomItems,
      transactions: [...stockAuditEntries, ...prev.transactions],
      skipDemoSeed: true,
    }));

    const importMismatches = detectCatalogAndBomMismatches(nextMaterials, updatedBomItems);
    pushToast(
      'success',
      `All-Location Stock Imported from Excel`,
      `${stockAuditEntries.length} movement(s) logged across MPKS/MPKP/MPKW from ${fileName}${
        newMaterials.length > 0 ? ` · ${newMaterials.length} new SKU(s) added` : ''
      }`
    );
    if (importMismatches.length > 0) {
      pushToast(
        'warning',
        `${importMismatches.length} RM / FG Mismatch${importMismatches.length > 1 ? 'es' : ''} Detected`,
        'Check Materials List or Master Inventory to resolve conflicting codes/descriptions.'
      );
    }
  };

  // --- Bill of Material (BOM) Handlers with Bidirectional Materials List Sync ---
  const upsertCatalogMaterialFromBom = (
    catalog: RawMaterial[],
    params: {
      materialId?: string;
      code: string;
      description: string;
      category: MaterialCategory;
      uom: UnitType;
      userName: string;
      now: string;
      allowOverwriteExistingDesc?: boolean;
    }
  ): { material: RawMaterial; changed: boolean } => {
    const cleanCode = params.code.trim().toUpperCase();
    const cleanDesc = params.description.trim() || cleanCode;
    const existingIdx = catalog.findIndex(
      (m) =>
        (params.materialId && m.id === params.materialId) ||
        m.sku.toUpperCase() === cleanCode
    );

    if (existingIdx >= 0) {
      const existing = catalog[existingIdx];
      const shouldSyncUnit = params.category === 'RM';
      const allowDescUpdate = Boolean(params.allowOverwriteExistingDesc);
      const nextName = allowDescUpdate ? cleanDesc : existing.name;
      if (
        existing.sku !== cleanCode ||
        existing.name !== nextName ||
        (shouldSyncUnit && existing.unit !== params.uom)
      ) {
        const updated: RawMaterial = {
          ...existing,
          sku: cleanCode,
          name: nextName,
          unit: shouldSyncUnit ? params.uom : existing.unit,
          lastUpdatedBy: params.userName,
          lastUpdatedAt: params.now,
        };
        catalog[existingIdx] = updated;
        return { material: updated, changed: true };
      }
      return { material: existing, changed: false };
    }

    const created: RawMaterial = {
      id: createUniqueId('MAT'),
      sku: cleanCode,
      name: cleanDesc,
      grade: 'Synced via Bill of Material',
      materialCategory: params.category,
      currentStock: 0,
      qualityInspectionQty: 0,
      blocLocQty: 0,
      mpkpUnrestrictedQty: 0,
      mpkpQualInsQty: 0,
      mpkpBlocLocQty: 0,
      mpkwUnrestrictedQty: 0,
      mpkwBlocLocQty: 0,
      mpkwReturnQty: 0,
      unit: params.uom,
      minReorderLevel: undefined,
      binLocation: params.category === 'FG' ? 'MPKP · FG Line' : 'MPKS · Main Store',
      unitPrice: 0,
      lastUpdatedBy: params.userName,
      lastUpdatedAt: params.now,
    };
    catalog.unshift(created);
    return { material: created, changed: true };
  };

  const handleSaveBomItem = (
    payload: SaveBomItemPayload
  ): { ok: boolean; error?: string } => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning')) {
      return { ok: false, error: 'Only Planning Department or Admin can edit Bill of Material.' };
    }
    const cleanFgCode = payload.fgCode.trim().toUpperCase();
    const cleanRmCode = payload.rmCode.trim().toUpperCase();
    if (!cleanFgCode || !cleanRmCode) {
      return { ok: false, error: 'Both FG_Code and RM_Code are required.' };
    }
    if (!Number.isFinite(payload.qtyPerUnit) || payload.qtyPerUnit <= 0) {
      return { ok: false, error: 'BOM Consumption Qty must be greater than zero.' };
    }

    const duplicate = store.bomItems.find(
      (b) =>
        b.id !== payload.id &&
        b.fgCode.toUpperCase() === cleanFgCode &&
        b.rmCode.toUpperCase() === cleanRmCode
    );
    if (duplicate) {
      return {
        ok: false,
        error: `${cleanRmCode} is already mapped under ${cleanFgCode}. Edit the existing row instead.`,
      };
    }

    const now = new Date().toISOString();
    const isAdminUser = activeUser.roles.includes('admin');
    const nextMaterials = [...store.materials];
    const fgSync = upsertCatalogMaterialFromBom(nextMaterials, {
      materialId: payload.fgMaterialId,
      code: cleanFgCode,
      description: payload.fgDescription,
      category: 'FG',
      uom: 'Pcs',
      userName: activeUser.name,
      now,
      allowOverwriteExistingDesc: isAdminUser,
    });
    const rmSync = upsertCatalogMaterialFromBom(nextMaterials, {
      materialId: payload.rmMaterialId,
      code: cleanRmCode,
      description: payload.rmDescription,
      category: 'RM',
      uom: payload.uom,
      userName: activeUser.name,
      now,
      allowOverwriteExistingDesc: isAdminUser,
    });

    const resolvedFgDesc = isAdminUser ? payload.fgDescription.trim() || fgSync.material.name : fgSync.material.name;
    const resolvedRmDesc = isAdminUser ? payload.rmDescription.trim() || rmSync.material.name : rmSync.material.name;

    const newItem: BomItem = {
      id: payload.id || createUniqueId('BOM'),
      fgMaterialId: fgSync.material.id,
      fgCode: fgSync.material.sku,
      fgDescription: resolvedFgDesc,
      rmMaterialId: rmSync.material.id,
      rmCode: rmSync.material.sku,
      rmDescription: resolvedRmDesc,
      qtyPerUnit: Number(payload.qtyPerUnit.toFixed(4)),
      uom: payload.uom,
      updatedBy: activeUser.name,
      updatedAt: now,
    };

    const baseBomItems = payload.id
      ? store.bomItems.map((b) => (b.id === payload.id ? newItem : b))
      : [newItem, ...store.bomItems];

    // Keep descriptions consistent across all BOM lines sharing the same FG or RM code when Admin updates
    const nextBomItems = isAdminUser
      ? baseBomItems.map((b) => {
          const sameFg =
            b.fgMaterialId === newItem.fgMaterialId ||
            b.fgCode.toUpperCase() === newItem.fgCode.toUpperCase();
          const sameRm =
            b.rmMaterialId === newItem.rmMaterialId ||
            b.rmCode.toUpperCase() === newItem.rmCode.toUpperCase();
          if (!sameFg && !sameRm) return b;
          return {
            ...b,
            ...(sameFg ? { fgDescription: resolvedFgDesc } : {}),
            ...(sameRm ? { rmDescription: resolvedRmDesc } : {}),
            updatedBy: activeUser.name,
            updatedAt: now,
          };
        })
      : baseBomItems;

    setStore((prev) => ({
      ...prev,
      materials: fgSync.changed || rmSync.changed ? nextMaterials : prev.materials,
      bomItems: nextBomItems,
    }));

    pushToast(
      'success',
      payload.id ? 'BOM Line Updated' : 'BOM Line Added',
      `${newItem.fgCode} ← ${newItem.rmCode} (${newItem.qtyPerUnit} ${newItem.uom})`
    );
    const mismatches = detectCatalogAndBomMismatches(nextMaterials, nextBomItems);
    if (mismatches.length > 0 && isAdminUser) {
      pushToast(
        'warning',
        `${mismatches.length} Catalog Mismatch${mismatches.length > 1 ? 'es' : ''} Detected`,
        mismatches[0].title
      );
    }
    return { ok: true };
  };

  const handleUpdateBomDescription = (
    payload: UpdateBomDescriptionPayload
  ): { ok: boolean; error?: string } => {
    if (!activeUser || !activeUser.roles.includes('admin')) {
      return { ok: false, error: 'Only Admin can change descriptions in the Master BOM List.' };
    }
    const cleanCode = normalizeItemCode(payload.code);
    const cleanDesc = payload.newDescription.trim();
    if (!cleanCode || !cleanDesc) {
      return { ok: false, error: 'Description cannot be empty.' };
    }

    const now = new Date().toISOString();
    let updatedMaterialsCount = 0;
    const nextMaterials = store.materials.map((m) => {
      const matches =
        (payload.materialId && m.id === payload.materialId) ||
        normalizeItemCode(m.sku) === cleanCode;
      if (!matches) return m;
      updatedMaterialsCount += 1;
      return {
        ...m,
        name: cleanDesc,
        lastUpdatedBy: activeUser.name,
        lastUpdatedAt: now,
      };
    });

    let updatedBomCount = 0;
    const nextBomItems = store.bomItems.map((b) => {
      const matches =
        payload.targetType === 'FG'
          ? (payload.materialId && b.fgMaterialId === payload.materialId) ||
            normalizeItemCode(b.fgCode) === cleanCode
          : (payload.materialId && b.rmMaterialId === payload.materialId) ||
            normalizeItemCode(b.rmCode) === cleanCode;
      if (!matches) return b;
      updatedBomCount += 1;
      return {
        ...b,
        ...(payload.targetType === 'FG'
          ? { fgDescription: cleanDesc }
          : { rmDescription: cleanDesc }),
        updatedBy: activeUser.name,
        updatedAt: now,
      };
    });

    setStore((prev) => ({
      ...prev,
      materials: updatedMaterialsCount > 0 ? nextMaterials : prev.materials,
      bomItems: nextBomItems,
    }));

    pushToast(
      'success',
      `${payload.targetType} Description Updated (${cleanCode})`,
      `"${cleanDesc}" synced across ${updatedBomCount} BOM line(s) and Master Catalog.`
    );

    const remaining = detectCatalogAndBomMismatches(nextMaterials, nextBomItems);
    if (remaining.length > 0) {
      pushToast(
        'warning',
        `${remaining.length} Mismatch${remaining.length > 1 ? 'es' : ''} Remaining`,
        remaining[0].title
      );
    }
    return { ok: true };
  };

  const handleSyncMasterDescToBom = (code: string) => {
    if (!activeUser || !activeUser.roles.includes('admin')) return;
    const cleanCode = normalizeItemCode(code);
    const masterMat = store.materials.find((m) => normalizeItemCode(m.sku) === cleanCode);
    if (!masterMat) return;
    const now = new Date().toISOString();
    let syncedLines = 0;
    const nextBomItems = store.bomItems.map((b) => {
      const matchFg =
        b.fgMaterialId === masterMat.id || normalizeItemCode(b.fgCode) === cleanCode;
      const matchRm =
        b.rmMaterialId === masterMat.id || normalizeItemCode(b.rmCode) === cleanCode;
      if (!matchFg && !matchRm) return b;
      syncedLines += 1;
      return {
        ...b,
        ...(matchFg ? { fgMaterialId: masterMat.id, fgDescription: masterMat.name } : {}),
        ...(matchRm ? { rmMaterialId: masterMat.id, rmDescription: masterMat.name } : {}),
        updatedBy: activeUser.name,
        updatedAt: now,
      };
    });
    if (syncedLines === 0) return;
    setStore((prev) => ({
      ...prev,
      bomItems: nextBomItems,
    }));
    pushToast(
      'success',
      `Master Description Synced to BOM (${masterMat.sku})`,
      `Updated ${syncedLines} BOM line(s) to "${masterMat.name}".`
    );
  };

  const handleDeleteBomItem = (bomId: string) => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning')) return;
    const target = store.bomItems.find((b) => b.id === bomId);
    if (!target) return;
    setStore((prev) => ({
      ...prev,
      bomItems: prev.bomItems.filter((b) => b.id !== bomId),
    }));
    pushToast(
      'warning',
      'BOM Component Removed',
      `${target.rmCode} removed from ${target.fgCode}`
    );
  };

  const handleBulkImportBom = async (
    rows: ImportedBomRowInput[],
    file: File
  ): Promise<{ ok: boolean; error?: string; added?: number; updated?: number; materialsSynced?: number }> => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning')) {
      return { ok: false, error: 'Only Planning Department or Admin can import BOM Excel.' };
    }
    try {
      await uploadBomWorkbook(file);
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Unable to archive the BOM workbook.',
      };
    }

    const now = new Date().toISOString();
    const nextMaterials = [...store.materials];
    const nextBomItems = [...store.bomItems];
    let added = 0;
    let updated = 0;
    let materialsSynced = 0;

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      const fgSync = upsertCatalogMaterialFromBom(nextMaterials, {
        code: row.fgCode,
        description: row.fgDescription,
        category: 'FG',
        uom: 'Pcs',
        userName: activeUser.name,
        now,
        allowOverwriteExistingDesc: false,
      });
      const rmSync = upsertCatalogMaterialFromBom(nextMaterials, {
        code: row.rmCode,
        description: row.rmDescription,
        category: 'RM',
        uom: row.uom,
        userName: activeUser.name,
        now,
        allowOverwriteExistingDesc: false,
      });
      if (fgSync.changed) materialsSynced += 1;
      if (rmSync.changed) materialsSynced += 1;

      const existingBomIdx = nextBomItems.findIndex(
        (b) =>
          b.fgCode.toUpperCase() === fgSync.material.sku.toUpperCase() &&
          b.rmCode.toUpperCase() === rmSync.material.sku.toUpperCase()
      );

      const bomRecord: BomItem = {
        id: existingBomIdx >= 0 ? nextBomItems[existingBomIdx].id : createUniqueId('BOM'),
        fgMaterialId: fgSync.material.id,
        fgCode: fgSync.material.sku,
        fgDescription: row.fgDescription.trim() || fgSync.material.name,
        rmMaterialId: rmSync.material.id,
        rmCode: rmSync.material.sku,
        rmDescription: row.rmDescription.trim() || rmSync.material.name,
        qtyPerUnit: row.qtyPerUnit,
        uom: row.uom,
        updatedBy: activeUser.name,
        updatedAt: now,
      };

      if (existingBomIdx >= 0) {
        nextBomItems[existingBomIdx] = bomRecord;
        updated += 1;
      } else {
        nextBomItems.unshift(bomRecord);
        added += 1;
      }
    }

    setStore((prev) => ({
      ...prev,
      materials: nextMaterials,
      bomItems: nextBomItems,
    }));

    const bomMismatches = detectCatalogAndBomMismatches(nextMaterials, nextBomItems);
    pushToast(
      'success',
      `BOM Excel Imported (${file.name})`,
      `${added} added · ${updated} updated · Workbook archived · Materials List auto-synced`
    );
    if (bomMismatches.length > 0) {
      pushToast(
        'warning',
        `${bomMismatches.length} Code / Description Mismatch${bomMismatches.length > 1 ? 'es' : ''} Detected`,
        'Review mismatches in Bill of Material or Materials List and update accordingly.'
      );
    }
    return { ok: true, added, updated, materialsSynced };
  };

  // --- SAP Order-to-Production-to-FG Interlinked Handlers (VA01 -> MD04 -> PRD -> CO11N) ---
  const nextSequentialOrderCode = (
    prefix: string,
    existingCodes: string[],
    startSeq: number
  ): string => {
    const year = new Date().getFullYear();
    let maxSeq = startSeq;
    existingCodes.forEach((code) => {
      const m = code.match(/(\d+)$/);
      if (m) {
        const n = Number(m[1]);
        if (!Number.isNaN(n) && n > maxSeq) maxSeq = n;
      }
    });
    return `${prefix}-${year}-${maxSeq + 1}`;
  };

  const handleSaveCustomerProfile = (
    payload: SaveCustomerProfilePayload
  ): { ok: boolean; error?: string; profile?: CustomerProfile } => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning')) {
      return { ok: false, error: 'Only Planning or Admin can save Customer Address profiles.' };
    }
    const cleanName = payload.customerName.trim();
    if (!cleanName) {
      return { ok: false, error: 'Customer Name is required.' };
    }
    const now = new Date().toISOString();
    const existing =
      (payload.id && store.customerProfiles.find((c) => c.id === payload.id)) ||
      store.customerProfiles.find(
        (c) => c.customerName.toLowerCase() === cleanName.toLowerCase()
      );

    const profile: CustomerProfile = {
      id: existing ? existing.id : createUniqueId('CUST'),
      customerName: cleanName,
      billingAddressName: payload.billingAddressName.trim() || `${cleanName}-Billing-1`,
      billingAddress: payload.billingAddress.trim(),
      billingGstin: payload.billingGstin.trim().toUpperCase(),
      gstCategory: payload.gstCategory,
      placeOfSupply: payload.placeOfSupply.trim(),
      shippingAddressName:
        payload.shippingAddressName.trim() ||
        payload.billingAddressName.trim() ||
        `${cleanName}-Shipping-1`,
      shippingAddress: payload.shippingAddress.trim() || payload.billingAddress.trim(),
      shippingGstin: payload.shippingGstin?.trim().toUpperCase() || undefined,
      updatedAt: now,
    };

    setStore((prev) => ({
      ...prev,
      customerProfiles: existing
        ? prev.customerProfiles.map((c) => (c.id === existing.id ? profile : c))
        : [profile, ...prev.customerProfiles],
    }));

    pushToast('success', 'Customer Address Saved', `${profile.customerName} (${profile.billingGstin || profile.gstCategory})`);
    return { ok: true, profile };
  };

  const handleDeleteCustomerProfile = (profileId: string) => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning')) return;
    setStore((prev) => ({
      ...prev,
      customerProfiles: prev.customerProfiles.filter((c) => c.id !== profileId),
    }));
    pushToast('warning', 'Customer Address Deleted', 'Removed from saved VA01 customer profiles');
  };

  const handleCreateSalesOrder = (
    payload: CreateSalesOrderPayload
  ): { ok: boolean; error?: string; createdPlanNumbers?: string[] } => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning')) {
      return {
        ok: false,
        error: 'Only Planning Department or Admin can create Sales Orders (VA01).',
      };
    }
    if (!payload.lines || payload.lines.length === 0) {
      return { ok: false, error: 'Add at least one Finished Good pressure cooker SKU line.' };
    }

    const now = new Date().toISOString();
    const matMap = new Map(store.materials.map((m) => [m.id, m]));
    const newSalesOrders: SalesOrder[] = [];
    const newPlannedOrders: PlannedOrder[] = [];
    const runningPlanCodes = store.plannedOrders.map((p) => p.planOrderNumber);
    const createdPlanNumbers: string[] = [];

    for (let i = 0; i < payload.lines.length; i += 1) {
      const line = payload.lines[i];
      const fg = matMap.get(line.materialId);
      if (!fg || !isFinishedGood(fg)) {
        return {
          ok: false,
          error: `Line ${i + 1}: Select a valid Finished Good (FG) pressure cooker SKU.`,
        };
      }
      if (!Number.isFinite(line.orderedQty) || line.orderedQty <= 0) {
        return {
          ok: false,
          error: `Line ${i + 1} (${fg.sku}): Ordered quantity must be greater than zero.`,
        };
      }

      const soId = createUniqueId('SO');
      const itemNo = String((i + 1) * 10);
      const soRecord: SalesOrder = {
        id: soId,
        soNumber: payload.soNumber,
        itemNo,
        customer: payload.customer,
        customerPoRef: payload.customerPoRef,
        orderType: payload.orderType,
        sourceWarehouse: payload.sourceWarehouse,
        orderDate: payload.orderDate,
        deliveryDate: line.deliveryDate,
        materialId: fg.id,
        sku: fg.sku,
        materialName: fg.name,
        unit: fg.unit,
        orderedQty: line.orderedQty,
        unitPrice: line.unitPrice,
        hsnCode: line.hsnCode,
        gstRate: line.gstRate,
        taxTemplate: payload.taxTemplate,
        discountPercent: payload.discountPercent,
        discountAmount: payload.discountAmount,
        taxableAmount: line.taxableAmount,
        cgstRate: line.cgstRate,
        cgstAmount: line.cgstAmount,
        sgstRate: line.sgstRate,
        sgstAmount: line.sgstAmount,
        igstRate: line.igstRate,
        igstAmount: line.igstAmount,
        totalTaxAmount: line.totalTaxAmount,
        grandTotal: line.grandTotal,
        roundingAdjustment: payload.roundingAdjustment,
        roundedTotal: payload.roundedTotal,
        amountInWords: payload.amountInWords,
        billingAddressName: payload.billingAddressName,
        billingAddress: payload.billingAddress,
        billingGstin: payload.billingGstin,
        gstCategory: payload.gstCategory,
        placeOfSupply: payload.placeOfSupply,
        shippingAddressName: payload.shippingAddressName,
        shippingAddress: payload.shippingAddress,
        shippingGstin: payload.shippingGstin,
        companyAddressName: payload.companyAddressName,
        companyGstin: payload.companyGstin,
        companyAddress: payload.companyAddress,
        remarks: payload.remarks,
        ...(Array.isArray(line.customBom) ? { customBom: line.customBom } : {}),
        createdBy: activeUser.name,
        createdAt: now,
      };
      newSalesOrders.push(soRecord);

      const planOrderNumber = generateCompactOrderNumber('PLD', runningPlanCodes);
      runningPlanCodes.push(planOrderNumber);
      createdPlanNumbers.push(planOrderNumber);

      const planRecord: PlannedOrder = {
        id: createUniqueId('PLD'),
        planOrderNumber,
        salesOrderId: soId,
        soNumber: payload.soNumber,
        customer: payload.customer,
        soDeliveryDate: line.deliveryDate,
        materialId: fg.id,
        sku: fg.sku,
        materialName: fg.name,
        unit: fg.unit,
        plannedQty: line.orderedQty,
        plannedDate: line.plannedDate || line.deliveryDate,
        remarks: payload.remarks
          ? `Auto-created from ${payload.soNumber}/${itemNo} · ${payload.remarks}`
          : `Auto-created from ${payload.soNumber}/${itemNo} (Delivery ${line.deliveryDate})`,
        ...(Array.isArray(line.customBom) ? { customBom: line.customBom } : {}),
        createdBy: activeUser.name,
        createdAt: now,
        updatedAt: now,
      };
      newPlannedOrders.push(planRecord);
    }

    const soPriceByMatId = new Map<string, number>();
    newSalesOrders.forEach((so) => {
      if (Number.isFinite(so.unitPrice) && so.unitPrice > 0) {
        soPriceByMatId.set(so.materialId, Number(so.unitPrice.toFixed(2)));
      }
    });

    setStore((prev) => ({
      ...prev,
      materials:
        soPriceByMatId.size > 0
          ? prev.materials.map((m) => {
              const soPrice = soPriceByMatId.get(m.id);
              if (soPrice === undefined || m.unitPrice === soPrice) return m;
              return {
                ...m,
                unitPrice: soPrice,
                lastUpdatedBy: activeUser.name,
                lastUpdatedAt: now,
              };
            })
          : prev.materials,
      salesOrders: [...newSalesOrders, ...prev.salesOrders],
      plannedOrders: [...newPlannedOrders, ...prev.plannedOrders],
    }));

    pushToast(
      'success',
      `Sales Order ${payload.soNumber} Saved → MD04 Synced`,
      `Auto-created ${createdPlanNumbers.join(', ')} for ${payload.customer}`
    );

    return { ok: true, createdPlanNumbers };
  };

  const handleCreatePlannedOrder = (
    payload: CreatePlannedOrderPayload
  ): { ok: boolean; error?: string } => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning')) {
      return { ok: false, error: 'Only Planning Department or Admin can create Planned Orders.' };
    }
    const fg = store.materials.find((m) => m.id === payload.materialId);
    if (!fg || !isFinishedGood(fg)) {
      return { ok: false, error: 'Select a valid Finished Good pressure cooker SKU.' };
    }
    if (!Number.isFinite(payload.plannedQty) || payload.plannedQty <= 0) {
      return { ok: false, error: 'Planned quantity must be greater than zero.' };
    }

    const now = new Date().toISOString();
    const planOrderNumber = generateCompactOrderNumber(
      'PLD',
      store.plannedOrders.map((p) => p.planOrderNumber)
    );

    const newPlan: PlannedOrder = {
      id: createUniqueId('PLD'),
      planOrderNumber,
      materialId: fg.id,
      sku: fg.sku,
      materialName: fg.name,
      unit: fg.unit,
      plannedQty: payload.plannedQty,
      plannedDate: payload.plannedDate,
      remarks: payload.remarks || 'Manual MTS planned order (MD04)',
      createdBy: activeUser.name,
      createdAt: now,
      updatedAt: now,
    };

    setStore((prev) => ({
      ...prev,
      plannedOrders: [newPlan, ...prev.plannedOrders],
    }));

    pushToast(
      'success',
      `Planned Order ${planOrderNumber} Created (MD04)`,
      `${fg.sku} · ${payload.plannedQty} ${fg.unit} scheduled for ${payload.plannedDate}`
    );
    return { ok: true };
  };

  const handleUpdatePlannedOrder = (
    payload: UpdatePlannedOrderPayload
  ): { ok: boolean; error?: string } => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning')) {
      return { ok: false, error: 'Only Planning Department or Admin can modify Planned Orders.' };
    }
    const target = store.plannedOrders.find((p) => p.id === payload.plannedOrderId);
    if (!target) {
      return { ok: false, error: 'Planned Order not found.' };
    }

    const linkedProdOrders = store.productionOrders.filter(
      (po) => po.plannedOrderId === target.id
    );
    const updateMap = new Map<
      string,
      {
        orderQty: number;
        hasCustomBomUpdate?: boolean;
        customBom?: ProductionOrder['customBom'];
      }
    >();
    if (payload.prodOrderUpdates) {
      for (const upd of payload.prodOrderUpdates) {
        if (!Number.isFinite(upd.orderQty) || upd.orderQty < 0) {
          return { ok: false, error: 'Issued quantity cannot be negative.' };
        }
        updateMap.set(upd.productionOrderId, {
          orderQty: Number(upd.orderQty.toFixed(2)),
          hasCustomBomUpdate: upd.hasCustomBomUpdate,
          customBom: upd.customBom,
        });
      }
    }

    let nextTotalReleased = 0;
    for (const po of linkedProdOrders) {
      const updEntry = updateMap.get(po.id);
      const nextQty = updEntry ? updEntry.orderQty : po.orderQty;
      const poMetrics = computeProductionOrderMetrics(po, store.fgConfirmations);
      if (nextQty < poMetrics.completedQty) {
        return {
          ok: false,
          error: `${po.prodOrderNumber} issued qty (${nextQty}) cannot be less than confirmed CO11N FG qty (${poMetrics.completedQty} ${po.unit}).`,
        };
      }
      nextTotalReleased = Number((nextTotalReleased + nextQty).toFixed(2));
    }

    if (payload.plannedQty < nextTotalReleased) {
      return {
        ok: false,
        error: `Planned Qty (${payload.plannedQty}) cannot be less than total Issued Qty (${nextTotalReleased} ${target.unit}).`,
      };
    }

    const now = new Date().toISOString();
    setStore((prev) => ({
      ...prev,
      plannedOrders: prev.plannedOrders.map((p) => {
        if (p.id !== target.id) return p;
        const nextPlan: PlannedOrder = {
          ...p,
          plannedQty: payload.plannedQty,
          plannedDate: payload.plannedDate,
          remarks: payload.remarks,
          updatedAt: now,
        };
        if (payload.hasCustomBomUpdate) {
          if (Array.isArray(payload.customBom)) {
            nextPlan.customBom = payload.customBom;
          } else {
            delete nextPlan.customBom;
          }
        }
        return nextPlan;
      }),
      productionOrders:
        updateMap.size > 0
          ? prev.productionOrders.flatMap((po) => {
              if (po.plannedOrderId !== target.id || !updateMap.has(po.id)) {
                return [po];
              }
              const updEntry = updateMap.get(po.id)!;
              if (updEntry.orderQty <= 0) {
                return [];
              }
              const nextPo: ProductionOrder = { ...po, orderQty: updEntry.orderQty };
              if (updEntry.hasCustomBomUpdate) {
                if (Array.isArray(updEntry.customBom)) {
                  nextPo.customBom = updEntry.customBom;
                } else {
                  delete nextPo.customBom;
                }
              }
              return [nextPo];
            })
          : prev.productionOrders,
    }));

    pushToast(
      'success',
      `Planned Order ${target.planOrderNumber} Modified (MD04)`,
      `Planned: ${payload.plannedQty} ${target.unit} · Issued: ${nextTotalReleased} ${target.unit} · Date ${payload.plannedDate}`
    );
    return { ok: true };
  };

  const handleReleaseToProduction = (
    payload: ReleaseToProductionPayload
  ): { ok: boolean; error?: string; prodOrderNumber?: string } => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'planning')) {
      return {
        ok: false,
        error: 'Only Planning Department or Admin can convert Planned Orders into Production Orders.',
      };
    }
    const plan = store.plannedOrders.find((p) => p.id === payload.plannedOrderId);
    if (!plan) {
      return { ok: false, error: 'Planned Order not found.' };
    }
    const planMetrics = computePlannedOrderMetrics(
      plan,
      store.productionOrders,
      store.fgConfirmations
    );
    if (!Number.isFinite(payload.releaseQty) || payload.releaseQty <= 0) {
      return { ok: false, error: 'Release quantity must be greater than zero.' };
    }
    if (payload.releaseQty > planMetrics.pendingReleaseQty) {
      return {
        ok: false,
        error: `Release qty (${payload.releaseQty}) exceeds pending balance (${planMetrics.pendingReleaseQty} ${plan.unit}).`,
      };
    }

    const now = new Date().toISOString();
    const prodOrderNumber = generateCompactOrderNumber(
      'PRD',
      store.productionOrders.map((p) => p.prodOrderNumber)
    );

    const resolvedOrderCustomBom = payload.hasCustomBomOverride
      ? payload.customBom
      : plan.customBom;

    const newProdOrder: ProductionOrder = {
      id: createUniqueId('PRD'),
      prodOrderNumber,
      plannedOrderId: plan.id,
      planOrderNumber: plan.planOrderNumber,
      salesOrderId: plan.salesOrderId,
      soNumber: plan.soNumber,
      customer: plan.customer,
      materialId: plan.materialId,
      sku: plan.sku,
      materialName: plan.materialName,
      unit: plan.unit,
      orderQty: payload.releaseQty,
      releaseDate: payload.releaseDate,
      dueDate: payload.dueDate || payload.releaseDate,
      productionLine: (payload.productionLine || '').trim(),
      remarks:
        payload.remarks ||
        `Released from ${plan.planOrderNumber}${plan.soNumber ? ` (${plan.soNumber})` : ''}`,
      ...(Array.isArray(resolvedOrderCustomBom) ? { customBom: resolvedOrderCustomBom } : {}),
      releasedBy: activeUser.name,
      createdAt: now,
    };

    setStore((prev) => ({
      ...prev,
      productionOrders: [newProdOrder, ...prev.productionOrders],
      plannedOrders: prev.plannedOrders.map((p) =>
        p.id === plan.id ? { ...p, updatedAt: now } : p
      ),
    }));

    const remainingAfter = Math.max(
      0,
      Number((planMetrics.pendingReleaseQty - payload.releaseQty).toFixed(2))
    );
    pushToast(
      'success',
      `Production Order ${prodOrderNumber} Released`,
      `${payload.releaseQty} ${plan.unit} of ${plan.sku} on ${payload.releaseDate} · Plan pending: ${remainingAfter} ${plan.unit}`
    );

    return { ok: true, prodOrderNumber };
  };

  const handlePostFgConfirmation = (
    payload: PostFgConfirmationPayload
  ): { ok: boolean; error?: string; confirmationNumber?: string } => {
    if (!activeUser || !hasRoleOrAdmin(activeUser.roles, 'production')) {
      return {
        ok: false,
        error: 'Only Production Department or Admin can post CO11N FG Confirmations.',
      };
    }
    const prodOrder = store.productionOrders.find((p) => p.id === payload.productionOrderId);
    if (!prodOrder) {
      return { ok: false, error: 'Selected Production Order not found.' };
    }
    const fgMaterial = store.materials.find((m) => m.id === prodOrder.materialId);
    if (!fgMaterial || !isFinishedGood(fgMaterial)) {
      return {
        ok: false,
        error: `FG material ${prodOrder.sku} not found in Master Inventory.`,
      };
    }

    const currentMetrics = computeProductionOrderMetrics(prodOrder, store.fgConfirmations);
    if (!Number.isFinite(payload.yieldQty) || payload.yieldQty <= 0) {
      return { ok: false, error: 'Good FG Yield Qty must be greater than zero.' };
    }
    if (payload.yieldQty > currentMetrics.pendingQty) {
      return {
        ok: false,
        error: `Yield Qty (${payload.yieldQty}) exceeds Production Order pending balance (${currentMetrics.pendingQty} ${prodOrder.unit}).`,
      };
    }

    const bomLines = payload.bomLines || [];
    const deductionByMatId = new Map<string, number>();
    for (let i = 0; i < bomLines.length; i += 1) {
      const line = bomLines[i];
      if (!Number.isFinite(line.requiredQty) || line.requiredQty < 0) {
        return { ok: false, error: `Invalid BOM required quantity for ${line.sku}.` };
      }
      if (line.requiredQty === 0) continue;
      deductionByMatId.set(
        line.materialId,
        Number(((deductionByMatId.get(line.materialId) || 0) + line.requiredQty).toFixed(4))
      );
    }

    const materialMap = new Map(store.materials.map((m) => [m.id, m]));
    for (const [matId, reqQty] of deductionByMatId.entries()) {
      const rmMat = materialMap.get(matId);
      if (!rmMat) {
        return { ok: false, error: 'One of the BOM RM items no longer exists in Master Inventory.' };
      }
      const mpkpAvail = rmMat.mpkpUnrestrictedQty || 0;
      if (reqQty > mpkpAvail + 0.0001) {
        return {
          ok: false,
          error: `Negative MPKP stock blocked for ${rmMat.sku} (${rmMat.name}): Required ${reqQty} ${rmMat.unit}, Available in MPKP ${mpkpAvail} ${rmMat.unit}.`,
        };
      }
    }

    const now = new Date();
    const chosenDate = payload.entryDate
      ? new Date(`${payload.entryDate}T${now.toTimeString().slice(0, 8)}`)
      : now;
    const timestamp = Number.isNaN(chosenDate.getTime()) ? now.toISOString() : chosenDate.toISOString();

    const confirmationNumber = nextSequentialOrderCode(
      'CNF',
      store.fgConfirmations.map((c) => c.confirmationNumber),
      7000
    );

    const newConfirmation: FgConfirmation = {
      id: createUniqueId('CNF'),
      confirmationNumber,
      productionOrderId: prodOrder.id,
      prodOrderNumber: prodOrder.prodOrderNumber,
      plannedOrderId: prodOrder.plannedOrderId,
      planOrderNumber: prodOrder.planOrderNumber,
      salesOrderId: prodOrder.salesOrderId,
      soNumber: prodOrder.soNumber,
      customer: prodOrder.customer,
      materialId: prodOrder.materialId,
      sku: prodOrder.sku,
      materialName: prodOrder.materialName,
      unit: prodOrder.unit,
      yieldQty: payload.yieldQty,
      scrapQty: payload.scrapQty || 0,
      entryDate: payload.entryDate,
      shift: payload.shift,
      productionLine: prodOrder.productionLine,
      batchOrLot: payload.batchOrLot,
      remarks: payload.remarks,
      operatorName: activeUser.name,
      timestamp,
      bomConsumption: bomLines,
    };

    const prevMpkpQi = fgMaterial.mpkpQualInsQty || 0;
    const nextMpkpQi = Number((prevMpkpQi + payload.yieldQty).toFixed(2));
    const prevMpkpBloc = fgMaterial.mpkpBlocLocQty || 0;
    const addedScrap = payload.scrapQty > 0 ? payload.scrapQty : 0;
    const nextMpkpBloc = Number((prevMpkpBloc + addedScrap).toFixed(2));

    const fgTxn: Transaction = {
      id: createUniqueId('TXN'),
      timestamp,
      type: 'FG_MOVEMENT',
      movementCode: '131',
      factoryLocation: 'MPKP',
      fromLocation: 'PRODUCTION LINE',
      toLocation: 'MPKP / QUAL INS',
      materialId: fgMaterial.id,
      sku: fgMaterial.sku,
      materialName: fgMaterial.name,
      quantity: payload.yieldQty,
      unit: fgMaterial.unit,
      previousStock: prevMpkpQi,
      resultingStock: nextMpkpQi,
      qiPrevious: prevMpkpQi,
      qiResulting: nextMpkpQi,
      ...(addedScrap > 0
        ? { blocLocPrevious: prevMpkpBloc, blocLocResulting: nextMpkpBloc }
        : {}),
      reference: `${prodOrder.prodOrderNumber} · ${confirmationNumber}`,
      counterparty:
        [prodOrder.productionLine, payload.shift].filter(Boolean).join(' · ') || 'Production Floor',
      batchOrLot: payload.batchOrLot.trim(),
      remarks: [
        `CO11N FG Confirmation against ${prodOrder.prodOrderNumber}`,
        prodOrder.soNumber ? `SO: ${prodOrder.soNumber}` : null,
        `Plan: ${prodOrder.planOrderNumber}`,
        bomLines.length > 0 ? `BOM Consumed (263): ${bomLines.length} RM(s) from MPKP` : null,
        addedScrap > 0 ? `Scrap logged to MPKP / BLOC LOC: ${addedScrap} ${fgMaterial.unit}` : null,
        payload.remarks || null,
      ]
        .filter(Boolean)
        .join(' · '),
      operatorName: activeUser.name,
      operatorRole: activeUser.role,
    };

    const rmConsumptionTxns: Transaction[] = [];
    for (const [matId, reqQty] of deductionByMatId.entries()) {
      const rmMat = materialMap.get(matId)!;
      const prevMpkp = rmMat.mpkpUnrestrictedQty || 0;
      const nextMpkp = Math.max(0, Number((prevMpkp - reqQty).toFixed(4)));
      rmConsumptionTxns.push({
        id: createUniqueId('TXN'),
        timestamp,
        type: 'OUTWARD',
        movementCode: '263',
        factoryLocation: 'MPKP',
        fromLocation: 'MPKP / UNRESTRICTED',
        toLocation: 'CO11N FG CONSUMPTION',
        materialId: rmMat.id,
        sku: rmMat.sku,
        materialName: rmMat.name,
        quantity: reqQty,
        unit: rmMat.unit,
        previousStock: prevMpkp,
        resultingStock: nextMpkp,
        reference: `${prodOrder.prodOrderNumber} · ${confirmationNumber}`,
        counterparty: prodOrder.productionLine
          ? `${fgMaterial.sku} (${prodOrder.productionLine})`
          : fgMaterial.sku,
        batchOrLot: payload.batchOrLot,
        remarks: `BOM consumption (263) for CO11N ${confirmationNumber} (${payload.yieldQty} good${
          addedScrap > 0 ? ` + ${addedScrap} scrap` : ''
        } ${fgMaterial.unit})`,
        operatorName: activeUser.name,
        operatorRole: activeUser.role,
      });
    }

    let nextBomItems = store.bomItems;
    const totalProdQty = Number((payload.yieldQty + addedScrap).toFixed(4));
    if (
      payload.syncMasterBom &&
      !Array.isArray(prodOrder.customBom) &&
      hasRoleOrAdmin(activeUser.roles, 'planning') &&
      totalProdQty > 0
    ) {
      const remainingOtherFgs = store.bomItems.filter(
        (b) =>
          b.fgMaterialId !== fgMaterial.id &&
          b.fgCode.toUpperCase() !== fgMaterial.sku.toUpperCase()
      );
      const updatedFgRecipe: BomItem[] = bomLines
        .filter((l) => l.requiredQty > 0)
        .map((line) => {
          const existing = store.bomItems.find(
            (b) =>
              (b.fgMaterialId === fgMaterial.id ||
                b.fgCode.toUpperCase() === fgMaterial.sku.toUpperCase()) &&
              (b.rmMaterialId === line.materialId ||
                b.rmCode.toUpperCase() === line.sku.toUpperCase())
          );
          return {
            id: existing?.id || createUniqueId('BOM'),
            fgMaterialId: fgMaterial.id,
            fgCode: fgMaterial.sku,
            fgDescription: fgMaterial.name,
            rmMaterialId: line.materialId,
            rmCode: line.sku,
            rmDescription: line.materialName,
            qtyPerUnit: Number((line.requiredQty / totalProdQty).toFixed(4)),
            uom: line.unit,
            updatedBy: activeUser.name,
            updatedAt: timestamp,
          };
        });
      nextBomItems = [...updatedFgRecipe, ...remainingOtherFgs];
    }

    setStore((prev) => ({
      ...prev,
      fgConfirmations: [newConfirmation, ...prev.fgConfirmations],
      bomItems: nextBomItems,
      materials: prev.materials.map((m) => {
        const deducted = deductionByMatId.get(m.id);
        if (m.id === fgMaterial.id) {
          return {
            ...m,
            mpkpQualInsQty: nextMpkpQi,
            mpkpBlocLocQty: nextMpkpBloc,
            lastUpdatedBy: activeUser.name,
            lastUpdatedAt: timestamp,
          };
        }
        if (deducted !== undefined) {
          const prevMpkp = m.mpkpUnrestrictedQty || 0;
          return {
            ...m,
            mpkpUnrestrictedQty: Math.max(0, Number((prevMpkp - deducted).toFixed(4))),
            lastUpdatedBy: activeUser.name,
            lastUpdatedAt: timestamp,
          };
        }
        return m;
      }),
      transactions: [fgTxn, ...rmConsumptionTxns, ...prev.transactions],
    }));

    const pendingAfter = Math.max(
      0,
      Number((currentMetrics.pendingQty - payload.yieldQty).toFixed(2))
    );
    pushToast(
      'success',
      `CO11N ${confirmationNumber} Posted → MPKP / QUAL INS (131)`,
      `+${payload.yieldQty} ${prodOrder.unit} ${prodOrder.sku}${
        deductionByMatId.size > 0
          ? ` · Consumed ${deductionByMatId.size} RM(s) from MPKP (263)`
          : ''
      } · Order pending: ${pendingAfter} ${prodOrder.unit}`
    );

    return { ok: true, confirmationNumber };
  };

  if (!isHydrated) {
    return (
      <div className="min-h-screen bg-[#f4f6f9] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl px-7 py-6 text-center max-w-sm w-full shadow-xs">
          <div className="w-10 h-10 mx-auto rounded-lg bg-[#0B1220] text-white flex items-center justify-center font-display font-bold text-xs tracking-wider mb-3">
            ERP
          </div>
          <div className="text-sm font-semibold text-slate-900 font-display">
            Loading Mpee Kitchenette ERP
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Preparing plant ledgers, stock balances &amp; order workspace...
          </div>
        </div>
      </div>
    );
  }

  if (serverSetupRequired) {
    return <FirstAdminSetup initialState={store} onSetup={handleInitialAdminSetup} />;
  }

  if (!activeUser) {
    return (
      <>
        <LoginModal
          currentUserId={null}
          users={store.users}
          isOpen={true}
          onLoginUser={handleLoginUser}
        />
        {toasts.length > 0 && (
          <div
            className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none"
            aria-live="polite"
          >
            {toasts.map((toast) => (
              <div
                key={toast.id}
                className="pointer-events-auto bg-slate-900 text-white border border-slate-700 rounded-lg px-4 py-3 shadow-lg flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-semibold">{toast.title}</div>
                    {toast.detail && (
                      <div className="text-[11px] text-slate-300 mt-0.5">{toast.detail}</div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                  className="text-slate-400 hover:text-white"
                  aria-label="Dismiss notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </>
    );
  }

  const role = activeUser.role;
  const activeRoles = activeUser.roles;
  const isAdmin = activeRoles.includes('admin');
  const canApproveQuality = canUserApproveQuality(activeUser);
  const unreadPasswordNotificationCount = store.notifications.filter(
    (n) => !n.read && n.type === 'PASSWORD_CHANGED'
  ).length;
  const unreadAdminNotificationCount = store.notifications.filter((n) => !n.read).length;
  const pendingPoApprovalCount = store.purchaseOrders.filter(
    (po) => po.approvalStatus === 'PENDING_ADMIN'
  ).length;
  const unreadNotificationCount = unreadAdminNotificationCount + catalogMismatches.length;
  const pendingQiCount = store.materials.filter(
    (m) => (m.qualityInspectionQty || 0) > 0 || (m.mpkpQualInsQty || 0) > 0
  ).length;
  const openPoCount = store.purchaseOrders.filter((po) => po.status !== 'RECEIVED').length;
  const pendingPoLineCount = store.purchaseOrders.reduce((sum, po) => {
    if (po.status === 'RECEIVED') return sum;
    return (
      sum +
      po.items.filter(
        (line) => Math.max(0, Number((line.orderedQty - line.receivedQty).toFixed(2))) > 0
      ).length
    );
  }, 0);
  const openSalesOrderCount = store.salesOrders.filter((so) => {
    const m = computeSalesOrderMetrics(
      so,
      store.plannedOrders,
      store.productionOrders,
      store.fgConfirmations
    );
    return m.pendingFgQty > 0;
  }).length;
  const pendingPlanOrderCount = store.plannedOrders.filter((plan) => {
    const m = computePlannedOrderMetrics(plan, store.productionOrders, store.fgConfirmations);
    return m.pendingReleaseQty > 0;
  }).length;
  const pendingProdOrderCount = store.productionOrders.filter((prod) => {
    const m = computeProductionOrderMetrics(prod, store.fgConfirmations);
    return m.pendingQty > 0;
  }).length;

  const singleRole = activeRoles.length === 1 ? activeRoles[0] : null;
  const movementNavLabel =
    singleRole === 'quality'
      ? 'Quality Gate (321/350)'
      : singleRole === 'production'
        ? 'Production (MPKP)'
        : singleRole === 'warehouse'
          ? 'Warehouse (MPKW)'
          : singleRole === 'store'
            ? 'Store (MPKS)'
            : 'ERP Movements';

  type NavGroupKey =
    | 'Store & Inventory'
    | 'Planning & Production'
    | 'Engineering & Procurement'
    | 'Finance, Audit & Admin';

  const navItems: Array<{
    id: AppTab;
    group: NavGroupKey;
    tcode: string;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
    badge?: number;
  }> = [
    {
      id: 'inventory',
      group: 'Store & Inventory',
      tcode: 'MMBE',
      label: 'Master Inventory',
      icon: <Boxes className="w-4 h-4 shrink-0" />,
      visible: true,
    },
    {
      id: 'materials_list',
      group: 'Store & Inventory',
      tcode: 'MM60',
      label: 'Materials List',
      icon: <List className="w-4 h-4 shrink-0" />,
      visible: true,
      badge: isAdmin && catalogMismatches.length > 0 ? catalogMismatches.length : undefined,
    },
    {
      id: 'store_movement',
      group: 'Store & Inventory',
      tcode: singleRole === 'quality' ? 'QA32' : 'MIGO',
      label: movementNavLabel,
      icon:
        singleRole === 'quality' ? (
          <ClipboardCheck className="w-4 h-4 shrink-0" />
        ) : singleRole === 'warehouse' ? (
          <Warehouse className="w-4 h-4 shrink-0" />
        ) : (
          <ArrowLeftRight className="w-4 h-4 shrink-0" />
        ),
      visible: hasRoleOrAdmin(activeRoles, 'store', 'quality', 'production', 'warehouse'),
      badge: hasRoleOrAdmin(activeRoles, 'quality') ? pendingQiCount : undefined,
    },
    {
      id: 'sales_orders',
      group: 'Planning & Production',
      tcode: 'VA01',
      label: 'Sales Orders',
      icon: <ShoppingBag className="w-4 h-4 shrink-0" />,
      visible: hasRoleOrAdmin(activeRoles, 'planning', 'production', 'warehouse', 'viewer'),
      badge: openSalesOrderCount,
    },
    {
      id: 'planned_orders',
      group: 'Planning & Production',
      tcode: 'MD04',
      label: 'Planned Orders',
      icon: <Layers className="w-4 h-4 shrink-0" />,
      visible: hasRoleOrAdmin(activeRoles, 'planning', 'production', 'store', 'viewer'),
      badge: pendingPlanOrderCount,
    },
    {
      id: 'fg_entry',
      group: 'Planning & Production',
      tcode: 'CO11N',
      label: 'FG Entry',
      icon: <PackageCheck className="w-4 h-4 shrink-0" />,
      visible: hasRoleOrAdmin(
        activeRoles,
        'production',
        'planning',
        'quality',
        'warehouse',
        'viewer'
      ),
      badge: pendingProdOrderCount,
    },
    {
      id: 'order_monitor',
      group: 'Planning & Production',
      tcode: 'COOIS',
      label: 'Order Monitor',
      icon: <Activity className="w-4 h-4 shrink-0" />,
      visible: true,
    },
    {
      id: 'bom',
      group: 'Engineering & Procurement',
      tcode: 'CS03',
      label: 'Bill of Material',
      icon: <FileSpreadsheet className="w-4 h-4 shrink-0" />,
      visible: true,
      badge: store.bomItems.length,
    },
    {
      id: 'planning_po',
      group: 'Engineering & Procurement',
      tcode: 'ME21N',
      label: 'Purchase Order',
      icon: <CalendarRange className="w-4 h-4 shrink-0" />,
      visible: hasRoleOrAdmin(activeRoles, 'planning', 'store'),
      badge: openPoCount,
    },
    {
      id: 'po_tracker',
      group: 'Engineering & Procurement',
      tcode: 'ME2N',
      label: 'PO Delivery Tracker',
      icon: <Truck className="w-4 h-4 shrink-0" />,
      visible: hasRoleOrAdmin(activeRoles, 'planning', 'store', 'viewer'),
      badge: pendingPoLineCount,
    },
    {
      id: 'ledger',
      group: 'Finance, Audit & Admin',
      tcode: 'MB51',
      label: 'Transaction Ledger',
      icon: <ClipboardList className="w-4 h-4 shrink-0" />,
      visible: true,
    },
    {
      id: 'valuation',
      group: 'Finance, Audit & Admin',
      tcode: 'MB52',
      label: 'Valuation & Variance',
      icon: <BarChart3 className="w-4 h-4 shrink-0" />,
      visible: hasRoleOrAdmin(activeRoles, 'planning'),
    },
    {
      id: 'notifications',
      group: 'Finance, Audit & Admin',
      tcode: 'ALRT',
      label: 'Notification Center',
      icon: <Bell className="w-4 h-4 shrink-0" />,
      visible: isAdmin,
      badge: unreadNotificationCount + pendingPoApprovalCount,
    },
    {
      id: 'users',
      group: 'Finance, Audit & Admin',
      tcode: 'SU01',
      label: 'User & Login Access',
      icon: <UserCog className="w-4 h-4 shrink-0" />,
      visible: isAdmin,
      badge: unreadPasswordNotificationCount,
    },
    {
      id: 'settings',
      group: 'Finance, Audit & Admin',
      tcode: 'CONF',
      label: 'System Settings',
      icon: <Settings className="w-4 h-4 shrink-0" />,
      visible: isAdmin,
    },
  ];

  const navGroupsOrder: NavGroupKey[] = [
    'Store & Inventory',
    'Planning & Production',
    'Engineering & Procurement',
    'Finance, Audit & Admin',
  ];

  const navigateToTabClean = (tabId: AppTab) => {
    if (tabId === 'store_movement') {
      if (singleRole === 'quality') {
        setStoreMovementMode('quality_approval');
      } else if (singleRole === 'production') {
        setStoreMovementMode('fg_transfer');
      } else if (singleRole === 'warehouse') {
        setStoreMovementMode('warehouse_ops');
      } else if (
        hasRole(activeRoles, 'store') &&
        !isAdmin &&
        !hasRole(activeRoles, 'quality', 'production', 'warehouse') &&
        (storeMovementMode === 'quality_approval' ||
          storeMovementMode === 'fg_transfer' ||
          storeMovementMode === 'warehouse_ops' ||
          storeMovementMode === 'scrap')
      ) {
        setStoreMovementMode('inward');
      }
    }
    if (tabId === 'sales_orders') {
      setSalesOrderJumpTarget(null);
    } else if (tabId === 'planned_orders') {
      setPlanOrderJumpFilter('');
    } else if (tabId === 'order_monitor') {
      setMonitorJumpFilter('');
    } else if (tabId === 'fg_entry') {
      setFgEntryJumpProdNumber(undefined);
    }
    setActiveTab(tabId);
    setIsMobileSidebarOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#0B1220] text-slate-100 select-none">
      {/* Obsidian Masthead */}
      <div className="px-4 h-14 border-b border-slate-800/90 flex items-center gap-3 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-white border border-slate-700 overflow-hidden shrink-0 flex items-center justify-center">
          {!logoError ? (
            <img
              src="/assets/aistudio/the_master_store_logo_44dd67db.jpg"
              alt="Mpee Kitchenette Master logo"
              referrerPolicy="no-referrer"
              onError={() => setLogoError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <span className="text-[9px] font-bold text-red-600">MK</span>
          )}
        </div>
        <div className="min-w-0">
          <div className="text-[13px] font-display font-semibold tracking-tight text-white truncate">
            Mpee Kitchenette
          </div>
          <div className="text-[11px] text-slate-400 truncate">
            Manufacturing ERP
          </div>
        </div>
      </div>

      {/* Quick T-Code Search Trigger inside Rail */}
      <div className="px-3 pt-3 pb-1 shrink-0">
        <button
          type="button"
          onClick={() => {
            setIsMobileSidebarOpen(false);
            setIsCommandPaletteOpen(true);
          }}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs text-slate-300 bg-slate-900/90 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 rounded-md transition-colors"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="truncate text-[11px] text-slate-400">Jump to T-Code / Order...</span>
          </span>
          <kbd className="font-mono text-[10px] text-slate-400 px-1 py-0.5 bg-slate-950 border border-slate-800 rounded shrink-0">
            ⌘K
          </kbd>
        </button>
      </div>

      {/* Grouped Navigation Rail */}
      <nav
        className="flex-1 px-2.5 py-2 space-y-4 overflow-y-auto erp-sidebar-scroll"
        aria-label="Primary navigation"
      >
        {navGroupsOrder.map((groupName) => {
          const groupItems = navItems.filter((item) => item.visible && item.group === groupName);
          if (groupItems.length === 0) return null;

          return (
            <div key={groupName}>
              <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {groupName}
              </div>
              <div className="space-y-0.5">
                {groupItems.map((item) => {
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateToTabClean(item.id)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 text-[13px] font-medium rounded-md transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-red-600 text-white shadow-xs'
                          : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className={isActive ? 'text-white' : 'text-slate-400'}>
                          {item.icon}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {typeof item.badge === 'number' && item.badge > 0 ? (
                          <span
                            className={`font-mono text-[11px] font-semibold tabular-nums ${
                              isActive ? 'text-red-100' : 'text-amber-400'
                            }`}
                          >
                            {item.badge}
                          </span>
                        ) : (
                          <span
                            className={`font-mono text-[10px] tracking-tight ${
                              isActive ? 'text-red-200' : 'text-slate-500'
                            }`}
                          >
                            {item.tcode}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Compact Active Operator Footer Strip */}
      <div className="px-3 py-2.5 border-t border-slate-800/90 bg-slate-950/40 shrink-0">
        <div className="text-[11px] font-medium text-slate-200 truncate">{activeUser.name}</div>
        <div className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
          {activeUser.employeeCode} · {activeRoles.map((r) => ROLE_META[r].shortLabel).join('+')}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f4f6f9] flex">
      {/* Desktop Collapsible Sidebar */}
      {isDesktopSidebarOpen && (
        <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-800 sticky top-0 h-screen">
          {renderSidebarContent()}
        </aside>
      )}

      {/* Mobile Sidebar Drawer */}
      {isMobileSidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={() => setIsMobileSidebarOpen(false)}
          />
          <aside className="relative z-50 w-64 max-w-full h-full shadow-2xl">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Menu + Breadcrumb + Active T-Code on Left, Command Palette + Role Switcher & Primary Action on Right */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-3 sm:px-5 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth >= 1024) {
                  setIsDesktopSidebarOpen((prev) => !prev);
                } else {
                  setIsMobileSidebarOpen((prev) => !prev);
                }
              }}
              className="p-1.5 -ml-1.5 text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-100 transition-colors shrink-0"
              aria-label="Toggle navigation menu"
              title="Toggle navigation rail"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap text-xs font-medium">
                Mpee ERP
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-slate-900 truncate">
                {TAB_TITLES[activeTab]}
              </h1>
              <span className="hidden md:inline font-mono text-[11px] font-semibold text-red-700 shrink-0">
                {TAB_TCODES[activeTab]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsCommandPaletteOpen(true)}
              className="inline-flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-50 hover:bg-slate-100 hover:text-slate-900 border border-slate-200 hover:border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0"
              aria-label="Open T-Code and command launcher"
              title="Jump to SAP T-Code, SKU, or Order (Ctrl+K / Cmd+K)"
            >
              <Search className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden xl:inline text-slate-500">T-Code / Search</span>
              <kbd className="hidden sm:inline font-mono text-[10px] text-slate-500 px-1 py-0.2 bg-white border border-slate-200 rounded">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={handleRefreshApp}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              aria-label="Refresh application"
              title="Refresh ERP workspace"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-slate-600 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline">Refresh</span>
            </button>

            <div className="flex items-center gap-1.5">
              <span className="hidden xl:inline text-[11px] text-slate-500">{activeUser.name}</span>
              <button
                type="button"
                onClick={() => setIsRoleSwitcherOpen(true)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-md"
              >
                Sign in as another user
              </button>
            </div>

            {isAdmin && (
              <div className="relative" ref={notificationsRef}>
                <button
                  type="button"
                  onClick={() => {
                    setIsAccountMenuOpen(false);
                    setIsNotificationsOpen((v) => !v);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    unreadNotificationCount > 0 || pendingPoApprovalCount > 0
                      ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                  aria-label={`Admin Notification Center (${unreadNotificationCount} unread)`}
                  title="Admin Notification Center — PO discrepancies, without-PO inwards & PO approvals"
                >
                  <Bell
                    className={`w-4 h-4 ${
                      unreadNotificationCount > 0 || pendingPoApprovalCount > 0
                        ? 'text-amber-700'
                        : 'text-slate-600'
                    }`}
                  />
                  {unreadNotificationCount > 0 && (
                    <span className="px-1.5 py-0.5 text-[11px] font-mono font-semibold bg-red-700 text-white rounded tabular-nums">
                      {unreadNotificationCount}
                    </span>
                  )}
                </button>

                {isNotificationsOpen && (
                  <div className="absolute right-0 mt-2 w-80 sm:w-[420px] bg-white border border-slate-200 rounded-lg shadow-xl z-40 overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50">
                      <div>
                        <div className="text-xs font-semibold text-slate-900">
                          Admin Notification Center
                        </div>
                        <div className="text-[11px] text-slate-500">
                          PO price/qty discrepancies, without-PO inwards &amp; approvals
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {unreadAdminNotificationCount > 0 && (
                          <button
                            type="button"
                            onClick={handleMarkAllNotificationsRead}
                            className="px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 rounded whitespace-nowrap"
                          >
                            Mark all read
                          </button>
                        )}
                        {store.notifications.length > 0 && (
                          <button
                            type="button"
                            onClick={handleClearNotifications}
                            className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 rounded whitespace-nowrap"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>

                    {pendingPoApprovalCount > 0 && (
                      <div className="border-b border-amber-200 bg-amber-50/70 px-4 py-2.5 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-amber-950">
                          {pendingPoApprovalCount} PO{pendingPoApprovalCount > 1 ? 's' : ''}{' '}
                          awaiting View &amp; Approve
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const firstPending = store.purchaseOrders.find(
                              (po) => po.approvalStatus === 'PENDING_ADMIN'
                            );
                            setIsNotificationsOpen(false);
                            if (firstPending) {
                              setInspectingPoIdForNav(firstPending.id);
                              setActiveTab('planning_po');
                            } else {
                              setActiveTab('notifications');
                            }
                          }}
                          className="px-2 py-1 text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded whitespace-nowrap"
                        >
                          View &amp; Approve
                        </button>
                      </div>
                    )}

                    {catalogMismatches.length > 0 && (
                      <div className="border-b border-amber-200 bg-amber-50/50 px-4 py-2.5 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-950">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                          <span>
                            {catalogMismatches.length} RM/FG Catalog Mismatch
                            {catalogMismatches.length > 1 ? 'es' : ''}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setIsNotificationsOpen(false);
                            setActiveTab('materials_list');
                          }}
                          className="text-[11px] font-medium text-red-700 hover:underline whitespace-nowrap"
                        >
                          Review
                        </button>
                      </div>
                    )}

                    {store.notifications.length === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-slate-500">
                        No discrepancy or admin alerts yet.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                        {store.notifications.slice(0, 15).map((ntf) => {
                          const tagLabel =
                            ntf.type === 'PO_PRICE_MISMATCH'
                              ? 'PO PRICE DIFF'
                              : ntf.type === 'PO_QTY_MISMATCH'
                                ? 'PO QTY DIFF'
                                : ntf.type === 'WITHOUT_PO_INWARD'
                                  ? 'WITHOUT PO'
                                  : ntf.type === 'PO_PENDING_APPROVAL'
                                    ? 'PO APPROVAL'
                                    : 'PASSWORD';
                          const tagClass =
                            ntf.type === 'PO_PRICE_MISMATCH'
                              ? 'bg-red-100 text-red-800'
                              : ntf.type === 'PO_QTY_MISMATCH'
                                ? 'bg-amber-100 text-amber-900'
                                : ntf.type === 'WITHOUT_PO_INWARD'
                                  ? 'bg-orange-100 text-orange-900'
                                  : ntf.type === 'PO_PENDING_APPROVAL'
                                    ? 'bg-indigo-100 text-indigo-800'
                                    : 'bg-slate-100 text-slate-700';

                          return (
                            <div
                              key={ntf.id}
                              className={`px-4 py-2.5 flex items-start justify-between gap-2.5 ${
                                !ntf.read ? 'bg-amber-50/40' : ''
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-900">
                                  <span
                                    className={`px-1.5 py-0.5 text-[9px] font-mono font-semibold rounded ${tagClass}`}
                                  >
                                    {tagLabel}
                                  </span>
                                  {!ntf.read && (
                                    <span className="text-[10px] font-semibold text-red-700">
                                      New
                                    </span>
                                  )}
                                  <span className="font-semibold truncate">
                                    {ntf.title || `${ntf.userName} changed password`}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">
                                  {ntf.detail ||
                                    `${ntf.username} (${ntf.userPosition}) changed login password`}
                                </div>
                                <div className="font-mono text-[10px] text-slate-400 mt-1 tabular-nums">
                                  {formatTimestamp(ntf.timestamp)}
                                </div>
                              </div>
                              {!ntf.read && (
                                <button
                                  type="button"
                                  onClick={() => handleMarkNotificationRead(ntf.id)}
                                  className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
                                >
                                  Read
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
                      <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {store.notifications.length} total alert(s)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsNotificationsOpen(false);
                          setActiveTab('notifications');
                        }}
                        className="text-xs font-semibold text-red-700 hover:underline whitespace-nowrap"
                      >
                        Open Notification Center
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setEditingMaterial(null);
                  setIsMaterialModalOpen(true);
                }}
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <PackagePlus className="w-3.5 h-3.5" />
                <span>Add Material</span>
              </button>
            )}

            {!isAdmin && hasRole(activeRoles, 'store') && (
              <button
                type="button"
                onClick={() => {
                  setPreselectedMatId(undefined);
                  setPrefilledPo(null);
                  setStoreMovementMode('inward');
                  setActiveTab('store_movement');
                }}
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>Store Movement</span>
              </button>
            )}

            {!isAdmin && hasRole(activeRoles, 'quality') && !hasRole(activeRoles, 'store') && (
              <button
                type="button"
                onClick={() => {
                  setPreselectedMatId(undefined);
                  setStoreMovementMode('quality_approval');
                  setActiveTab('store_movement');
                }}
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                <span>Quality Gate{pendingQiCount > 0 ? ` (${pendingQiCount})` : ''}</span>
              </button>
            )}

            {!isAdmin &&
              hasRole(activeRoles, 'production') &&
              !hasRole(activeRoles, 'store', 'quality') && (
                <button
                  type="button"
                  onClick={() => {
                    setPreselectedMatId(undefined);
                    setStoreMovementMode('fg_transfer');
                    setActiveTab('store_movement');
                  }}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-amber-700 hover:bg-amber-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Factory className="w-3.5 h-3.5" />
                  <span>Production (MPKP)</span>
                </button>
              )}

            {!isAdmin &&
              hasRole(activeRoles, 'planning') &&
              !hasRole(activeRoles, 'store', 'quality', 'production') && (
                <button
                  type="button"
                  onClick={() => {
                    setPreselectedMatId(undefined);
                    setActiveTab('planning_po');
                  }}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-indigo-700 hover:bg-indigo-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <CalendarRange className="w-3.5 h-3.5" />
                  <span>Create PO</span>
                </button>
              )}

            {!isAdmin &&
              hasRole(activeRoles, 'warehouse') &&
              !hasRole(activeRoles, 'store', 'quality', 'production', 'planning') && (
                <button
                  type="button"
                  onClick={() => {
                    setPreselectedMatId(undefined);
                    setStoreMovementMode('warehouse_ops');
                    setActiveTab('store_movement');
                  }}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Warehouse className="w-3.5 h-3.5" />
                  <span>Warehouse (MPKW)</span>
                </button>
              )}

            {singleRole === 'viewer' && (
              <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 border border-slate-200 rounded-md whitespace-nowrap shrink-0">
                <Lock className="w-3.5 h-3.5" />
                <span>Read-Only</span>
              </span>
            )}

            {/* Top-Right Compact Account Icon & Popover */}
            <div className="relative" ref={accountMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setIsNotificationsOpen(false);
                  setIsAccountMenuOpen((v) => !v);
                }}
                className={`w-9 h-9 inline-flex items-center justify-center rounded-full border transition-colors shrink-0 ${
                  isAccountMenuOpen
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200 hover:text-slate-900'
                }`}
                aria-label={`Account menu (${activeUser.name})`}
                aria-expanded={isAccountMenuOpen}
                aria-haspopup="menu"
                title={`${activeUser.name} · ${activeUser.employeeCode}`}
              >
                <UserCircle2 className="w-5 h-5" />
              </button>

              {isAccountMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-72 bg-white border border-slate-200 rounded-lg shadow-xl z-40 overflow-hidden"
                >
                  <div className="px-4 py-3.5 bg-slate-900 text-slate-100">
                    <div className="text-[11px] font-mono font-medium text-slate-400 truncate">
                      {activeUser.employeeCode} ·{' '}
                      {activeRoles.map((r) => ROLE_META[r].shortLabel.toUpperCase()).join(' + ')}
                    </div>
                    <div className="text-sm font-semibold text-white mt-0.5 truncate">
                      {activeUser.name}
                    </div>
                    <div className="text-xs text-slate-300 truncate">{activeUser.title}</div>
                    {activeUser.department && (
                      <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                        {activeUser.department}
                      </div>
                    )}
                    {activeRoles.length > 1 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {activeRoles.map((r) => (
                          <span
                            key={r}
                            className="px-1.5 py-0.5 text-[10px] font-mono font-medium bg-slate-800 text-slate-200 border border-slate-700 rounded"
                          >
                            {ROLE_META[r].deptLabel}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="p-3 bg-white space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsAccountMenuOpen(false);
                        setIsChangePasswordOpen(true);
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-slate-500" />
                      <span>Change Password</span>
                    </button>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setIsAccountMenuOpen(false);
                          setIsRoleSwitcherOpen(true);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-md transition-colors whitespace-nowrap"
                      >
                        <Users className="w-3.5 h-3.5 text-slate-500" />
                        <span>Switch</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-red-50/70 hover:bg-red-100/80 border border-red-200 rounded-md transition-colors whitespace-nowrap"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Active Module Viewport */}
        <main className="flex-1 p-3 sm:p-4 lg:p-5 max-w-[1440px] w-full mx-auto">
          {activeTab === 'inventory' && (
            <InventoryTable
              materials={store.materials}
              bomItems={store.bomItems}
              salesOrders={store.salesOrders}
              transactions={store.transactions}
              role={role}
              roles={activeRoles}
              canApproveQuality={canApproveQuality}
              onAddMaterial={() => {
                setEditingMaterial(null);
                setIsMaterialModalOpen(true);
              }}
              onEditMaterial={(mat) => {
                setEditingMaterial(mat);
                setIsMaterialModalOpen(true);
              }}
              onDeleteMaterial={(mat) => setDeletingMaterial(mat)}
              onApproveQuality={(mat, location) =>
                setApprovingQualityTarget({ material: mat, location })
              }
              onRejectMaterial={(mat) => setRejectingMaterial(mat)}
              onReturnToSupplier={(mat) => setReturningMaterial(mat)}
              onManageMpkwReserve={(mat) => setReservingMaterialId(mat.id)}
              onQuickInward={(matId) => {
                setPrefilledPo(null);
                setPreselectedMatId(matId);
                setStoreMovementMode('inward');
                setActiveTab('store_movement');
              }}
              onQuickOutward={(matId) => {
                setPrefilledPo(null);
                setPreselectedMatId(matId);
                setStoreMovementMode('outward');
                setActiveTab('store_movement');
              }}
              onNavigateInward={() => {
                setPrefilledPo(null);
                setPreselectedMatId(undefined);
                setStoreMovementMode('inward');
                setActiveTab('store_movement');
              }}
              onNavigateQualityApproval={(loc) => {
                setPreselectedMatId(undefined);
                setInitialQualityLocation(loc === 'MPKP' ? 'MPKP' : 'MPKS');
                setStoreMovementMode('quality_approval');
                setActiveTab('store_movement');
              }}
              onNavigateOutward={() => {
                setPrefilledPo(null);
                setPreselectedMatId(undefined);
                setStoreMovementMode('outward');
                setActiveTab('store_movement');
              }}
              onNavigateStoreMovement={() => {
                setPrefilledPo(null);
                setPreselectedMatId(undefined);
                setStoreMovementMode('inward');
                setActiveTab('store_movement');
              }}
              onNavigateFgTransfer={() => {
                setPrefilledPo(null);
                setPreselectedMatId(undefined);
                setStoreMovementMode('fg_transfer');
                setActiveTab('store_movement');
              }}
              onNavigateWarehouseOps={() => {
                setPrefilledPo(null);
                setPreselectedMatId(undefined);
                setStoreMovementMode('warehouse_ops');
                setActiveTab('store_movement');
              }}
              onNavigatePlanningPo={(matId) => {
                setPreselectedMatId(matId);
                setActiveTab('planning_po');
              }}
              onBulkPriceUpdate={handleBulkPriceUpdate}
              onBulkStockUpdate={handleBulkStockUpdate}
              onRequestClearAllData={() => setIsClearDataConfirmOpen(true)}
              onSyncMasterDescToBom={handleSyncMasterDescToBom}
              onUpdateMsl={handleUpdateMaterialMsl}
            />
          )}

          {activeTab === 'sales_orders' && (
            <SalesOrderPanel
              role={role}
              roles={activeRoles}
              materials={store.materials}
              bomItems={store.bomItems}
              salesOrders={store.salesOrders}
              plannedOrders={store.plannedOrders}
              productionOrders={store.productionOrders}
              fgConfirmations={store.fgConfirmations}
              customerProfiles={store.customerProfiles}
              initialJumpSo={salesOrderJumpTarget}
              onCreateSalesOrder={handleCreateSalesOrder}
              onSaveCustomerProfile={handleSaveCustomerProfile}
              onDeleteCustomerProfile={handleDeleteCustomerProfile}
              onOpenInPlannedOrders={(soNum) => {
                setPlanOrderJumpFilter(soNum);
                setActiveTab('planned_orders');
              }}
              onOpenInMonitor={(soNum) => {
                setMonitorJumpFilter(soNum);
                setActiveTab('order_monitor');
              }}
            />
          )}

          {activeTab === 'planned_orders' && (
            <PlannedOrderPanel
              role={role}
              roles={activeRoles}
              materials={store.materials}
              bomItems={store.bomItems}
              plannedOrders={store.plannedOrders}
              productionOrders={store.productionOrders}
              fgConfirmations={store.fgConfirmations}
              initialSearchFilter={planOrderJumpFilter}
              onCreatePlannedOrder={handleCreatePlannedOrder}
              onUpdatePlannedOrder={handleUpdatePlannedOrder}
              onReleaseToProduction={handleReleaseToProduction}
              onOpenInSalesOrder={(soNum) => {
                setSalesOrderJumpTarget({ soNumber: soNum, nonce: Date.now() });
                setActiveTab('sales_orders');
              }}
              onOpenInFgEntry={(prodNum) => {
                setFgEntryJumpProdNumber(prodNum);
                setActiveTab('fg_entry');
              }}
            />
          )}

          {activeTab === 'fg_entry' && (
            <FgProductionEntryPanel
              role={role}
              roles={activeRoles}
              materials={store.materials}
              bomItems={store.bomItems}
              productionOrders={store.productionOrders}
              fgConfirmations={store.fgConfirmations}
              initialProdOrderNumber={fgEntryJumpProdNumber}
              onPostFgConfirmation={handlePostFgConfirmation}
              onOpenInMonitor={(q) => {
                setMonitorJumpFilter(q);
                setActiveTab('order_monitor');
              }}
            />
          )}

          {activeTab === 'order_monitor' && (
            <OrderMonitorPanel
              salesOrders={store.salesOrders}
              plannedOrders={store.plannedOrders}
              productionOrders={store.productionOrders}
              fgConfirmations={store.fgConfirmations}
              initialSearchFilter={monitorJumpFilter}
              onJumpToPlannedOrders={(q) => {
                setPlanOrderJumpFilter(q);
                setActiveTab('planned_orders');
              }}
              onJumpToFgEntry={(prodNum) => {
                setFgEntryJumpProdNumber(prodNum);
                setActiveTab('fg_entry');
              }}
            />
          )}

          {activeTab === 'bom' && (
            <BillOfMaterialPanel
              role={role}
              roles={activeRoles}
              materials={store.materials}
              bomItems={store.bomItems}
              onSaveBomItem={handleSaveBomItem}
              onUpdateBomDescription={handleUpdateBomDescription}
              onDeleteBomItem={handleDeleteBomItem}
              onBulkImportBom={handleBulkImportBom}
              onEditMaterial={(mat) => {
                setEditingMaterial(mat);
                setIsMaterialModalOpen(true);
              }}
              onSyncMasterDescToBom={handleSyncMasterDescToBom}
            />
          )}

          {activeTab === 'planning_po' && (
            <PlanningOrdersPanel
              role={role}
              roles={activeRoles}
              materials={store.materials}
              purchaseOrders={store.purchaseOrders}
              supplierProfiles={store.supplierProfiles}
              poRetentionMonths={store.poRetentionMonths ?? DEFAULT_PO_RETENTION_MONTHS}
              poAutoDeleteEnabled={store.poAutoDeleteEnabled !== false}
              lastPoCleanupAt={store.lastPoCleanupAt}
              lastPoCleanupCount={store.lastPoCleanupCount}
              preselectedMaterialId={preselectedMatId}
              initialEditPoId={editingPoIdForNav}
              initialInspectPoId={inspectingPoIdForNav}
              onClearInspectPo={() => setInspectingPoIdForNav(null)}
              onClearEditPo={() => setEditingPoIdForNav(null)}
              onCreatePo={handleCreatePo}
              onUpdatePo={handleUpdatePo}
              onApprovePo={handleApprovePo}
              onShortClosePo={handleShortClosePo}
              onDeletePo={handleDeletePo}
              onRunPoCleanup={handleRunPoRetentionCleanup}
              onSaveSupplierProfile={handleSaveSupplierProfile}
              onDeleteSupplierProfile={handleDeleteSupplierProfile}
              onOpenPoTracker={() => setActiveTab('po_tracker')}
              onReceivePoToInward={(po) => {
                setPreselectedMatId(undefined);
                setPrefilledPo(po);
                setStoreMovementMode('inward');
                setActiveTab('store_movement');
              }}
            />
          )}

          {activeTab === 'po_tracker' && (
            <PoDeliveryTrackerPanel
              role={role}
              roles={activeRoles}
              purchaseOrders={store.purchaseOrders}
              transactions={store.transactions}
              onViewAndApprovePo={(po) => {
                setPreselectedMatId(undefined);
                setEditingPoIdForNav(null);
                setInspectingPoIdForNav(po.id);
                setActiveTab('planning_po');
              }}
              onReceivePoToInward={(po) => {
                setPreselectedMatId(undefined);
                setPrefilledPo(po);
                setStoreMovementMode('inward');
                setActiveTab('store_movement');
              }}
              onEditPo={(po) => {
                setPreselectedMatId(undefined);
                setEditingPoIdForNav(po.id);
                setActiveTab('planning_po');
              }}
              onShortClosePo={handleShortClosePo}
              onDeletePo={handleDeletePo}
            />
          )}

          {activeTab === 'materials_list' && (
            <MaterialsList
              materials={store.materials}
              bomItems={store.bomItems}
              salesOrders={store.salesOrders}
              role={role}
              roles={activeRoles}
              onAddMaterial={() => {
                setEditingMaterial(null);
                setIsMaterialModalOpen(true);
              }}
              onEditMaterial={(mat) => {
                setEditingMaterial(mat);
                setIsMaterialModalOpen(true);
              }}
              onDeleteMaterial={(mat) => setDeletingMaterial(mat)}
              onQuickInward={(matId) => {
                setPrefilledPo(null);
                setPreselectedMatId(matId);
                setStoreMovementMode('inward');
                setActiveTab('store_movement');
              }}
              onSyncMasterDescToBom={handleSyncMasterDescToBom}
              onUpdateMsl={handleUpdateMaterialMsl}
            />
          )}

          {activeTab === 'store_movement' && (
            <StoreMovementWorkflow
              role={role}
              roles={activeRoles}
              canApproveQuality={canApproveQuality}
              materials={store.materials}
              purchaseOrders={store.purchaseOrders}
              salesOrders={store.salesOrders}
              transactions={store.transactions}
              preselectedMaterialId={preselectedMatId}
              initialQualityLocation={initialQualityLocation}
              prefilledPo={prefilledPo}
              onClearPrefills={() => {
                setPrefilledPo(null);
              }}
              mode={storeMovementMode}
              onModeChange={setStoreMovementMode}
              onSubmitInwardOutward={handlePostMovement}
              onSubmitQualityApproval={handleQualityApproval}
              onSubmitFgMovement={handleFgMovement}
              onSubmitWarehouseMovement={handleWarehouseMovement}
              onSubmitInternalMove={handleStoreMoveToBlocLoc}
              onSubmitSupplierReturn={handleReturnToSupplier}
              onSubmitScrap={handlePostScrap}
            />
          )}

          {activeTab === 'ledger' && <AuditLedger transactions={store.transactions} />}

          {activeTab === 'valuation' && (
            <ValuationReport
              materials={store.materials}
              salesOrders={store.salesOrders}
              transactions={store.transactions}
              role={role}
              roles={activeRoles}
            />
          )}

          {activeTab === 'notifications' && isAdmin && (
            <AdminNotificationCenter
              notifications={store.notifications}
              purchaseOrders={store.purchaseOrders}
              catalogMismatches={catalogMismatches}
              onMarkRead={handleMarkNotificationRead}
              onMarkAllRead={handleMarkAllNotificationsRead}
              onClearNotifications={handleClearNotifications}
              onViewAndApprovePo={(po) => {
                setPreselectedMatId(undefined);
                setEditingPoIdForNav(null);
                setInspectingPoIdForNav(po.id);
                setActiveTab('planning_po');
              }}
              onOpenAuditLedger={() => setActiveTab('ledger')}
              onOpenMaterialsList={() => setActiveTab('materials_list')}
              onOpenBom={() => setActiveTab('bom')}
              onOpenUsers={() => setActiveTab('users')}
            />
          )}

          {activeTab === 'users' && (
            <UserManagement
              role={role}
              roles={activeRoles}
              currentUserId={activeUser.id}
              users={store.users}
              notifications={store.notifications}
              onMarkNotificationRead={handleMarkNotificationRead}
              onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
              onClearNotifications={handleClearNotifications}
              onCreateUser={handleCreateUser}
              onUpdateUser={handleUpdateUser}
              onToggleActive={handleToggleUserActive}
              onDeleteUser={(user) => setDeletingUser(user)}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsPanel
              role={role}
              roles={activeRoles}
              storeState={store}
              onRestoreBackup={handleRestoreBackup}
              onRequestReset={() => setIsResetConfirmOpen(true)}
              onRequestClearAllData={() => setIsClearDataConfirmOpen(true)}
              onRunPoCleanup={handleRunPoRetentionCleanup}
              onUpdatePoRetentionPolicy={handleUpdatePoRetentionPolicy}
            />
          )}
        </main>
      </div>

      {/* Role & Operator Switcher Modal */}
      <LoginModal
        currentUserId={activeUser.id}
        users={store.users}
        isOpen={isRoleSwitcherOpen}
        onLoginUser={handleLoginUser}
        onClose={() => setIsRoleSwitcherOpen(false)}
      />

      {/* Self-Service Change Password Modal (All Roles) */}
      {activeAccount && (
        <ChangePasswordModal
          isOpen={isChangePasswordOpen}
          user={activeAccount}
          onChangePassword={handleChangePassword}
          onClose={() => setIsChangePasswordOpen(false)}
        />
      )}

      {/* Admin Add / Edit / Override Modal */}
      <MaterialModal
        isOpen={isMaterialModalOpen}
        editingMaterial={editingMaterial}
        existingSkus={store.materials.map((m) => m.sku)}
        existingMaterials={store.materials}
        bomItems={store.bomItems}
        onSave={handleSaveMaterial}
        onClose={() => {
          setIsMaterialModalOpen(false);
          setEditingMaterial(null);
        }}
      />

      {/* Quality Inspection Approval Modal (SAP 321 / 350 · MPKS & MPKP) */}
      <QualityApprovalModal
        material={approvingQualityTarget?.material ?? null}
        location={approvingQualityTarget?.location ?? 'MPKS'}
        existingReferences={store.transactions.map((t) => t.reference)}
        onConfirmApproval={handleQualityApproval}
        onClose={() => setApprovingQualityTarget(null)}
      />

      {/* Move Rejected Material to Bloc Loc Modal */}
      <RejectModal
        material={rejectingMaterial}
        onConfirmReject={handleConfirmRejectMaterial}
        onClose={() => setRejectingMaterial(null)}
      />

      {/* Return Rejected Material to Supplier Modal */}
      <ReturnSupplierModal
        material={returningMaterial}
        onConfirmReturn={(payload) => {
          const res = handleReturnToSupplier(payload);
          if (res.ok) {
            setReturningMaterial(null);
          }
        }}
        onClose={() => setReturningMaterial(null)}
      />

      {/* MPKW Warehouse FG Reserve Area Modal (Editable Party Reservations) */}
      {(() => {
        const reservingMaterial = reservingMaterialId
          ? store.materials.find((m) => m.id === reservingMaterialId) || null
          : null;
        if (!reservingMaterial) return null;
        return (
          <MpkwReserveModal
            material={reservingMaterial}
            customerSuggestions={Array.from(
              new Set([
                ...APPROVED_CUSTOMERS,
                ...store.customerProfiles.map((c) => c.customerName),
                ...store.salesOrders.map((s) => s.customer),
              ])
            ).filter(Boolean)}
            onReserve={handleCreateMpkwReservation}
            onUpdateReservation={handleUpdateMpkwReservation}
            onReleaseReservation={handleReleaseMpkwReservation}
            onClose={() => setReservingMaterialId(null)}
          />
        );
      })()}

      {/* Confirm Delete RM Modal */}
      <ConfirmModal
        isOpen={Boolean(deletingMaterial)}
        title="Delete Raw Material"
        message={
          deletingMaterial
            ? `Remove ${deletingMaterial.sku} (${deletingMaterial.name}) from the Master Inventory? Existing audit ledger history will remain preserved.`
            : ''
        }
        confirmLabel="Delete Raw Material"
        variant="danger"
        onConfirm={handleConfirmDeleteMaterial}
        onCancel={() => setDeletingMaterial(null)}
      />

      {/* Confirm Delete User Account Modal */}
      <ConfirmModal
        isOpen={Boolean(deletingUser)}
        title="Delete Operator Login Account"
        message={
          deletingUser
            ? `Delete login access for ${deletingUser.name} (${deletingUser.username} · ${deletingUser.position})? Historical audit entries created by this operator will remain preserved.`
            : ''
        }
        confirmLabel="Delete Account"
        variant="danger"
        onConfirm={handleConfirmDeleteUser}
        onCancel={() => setDeletingUser(null)}
      />

      {/* Confirm Factory Reset Modal */}
      <ConfirmModal
        isOpen={isResetConfirmOpen}
        title="Reset Store Data to Factory Baseline"
        message="This will replace all current stock quantities and transaction logs in browser storage with the initial 12 pressure cooker raw materials."
        confirmLabel="Reset Store Data"
        variant="danger"
        onConfirm={handleResetFactoryData}
        onCancel={() => setIsResetConfirmOpen(false)}
      />

      {/* Confirm Delete All Old Company Data Modal (Go-Live Wipe) */}
      <ConfirmModal
        isOpen={isClearDataConfirmOpen}
        title="Delete All Old Company Data"
        message="This will permanently delete all existing materials and stock balances across MPKS (Store), MPKP (Production), and MPKW (Warehouse), along with all BOM items, Purchase Orders, Sales Orders, Planned Orders, Production Orders, CO11N Confirmations, Supplier/Customer Profiles, and Audit Ledger entries. Operator login accounts will be preserved so you can immediately import fresh data for all locations."
        confirmLabel="Delete All Old Data"
        variant="danger"
        onConfirm={handleClearCompanyData}
        onCancel={() => setIsClearDataConfirmOpen(false)}
      />

      {/* SAP-Grade Command & T-Code Launcher (Ctrl+K / Cmd+K) */}
      <CommandPaletteModal
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        activeRoles={activeRoles}
        canApproveQuality={canApproveQuality}
        materials={store.materials}
        salesOrders={store.salesOrders}
        plannedOrders={store.plannedOrders}
        productionOrders={store.productionOrders}
        purchaseOrders={store.purchaseOrders}
        onNavigateTab={(tab) => navigateToTabClean(tab)}
        onNavigateMovementMode={(mvtMode, materialId) => {
          setPrefilledPo(null);
          setPreselectedMatId(materialId);
          setStoreMovementMode(mvtMode);
          setActiveTab('store_movement');
        }}
        onJumpToPlannedOrders={(q) => {
          setPlanOrderJumpFilter(q);
          setActiveTab('planned_orders');
        }}
        onJumpToFgEntry={(prodNum) => {
          setFgEntryJumpProdNumber(prodNum);
          setActiveTab('fg_entry');
        }}
        onJumpToMonitor={(q) => {
          setMonitorJumpFilter(q);
          setActiveTab('order_monitor');
        }}
        onJumpToPo={(poId) => {
          setPreselectedMatId(undefined);
          setEditingPoIdForNav(poId);
          setActiveTab('planning_po');
        }}
        onQuickMaterialAction={(mat) => {
          if (hasRole(activeRoles, 'admin', 'store')) {
            setPrefilledPo(null);
            setPreselectedMatId(mat.id);
            setStoreMovementMode('inward');
            setActiveTab('store_movement');
          } else if (hasRole(activeRoles, 'planning')) {
            setPreselectedMatId(mat.id);
            setActiveTab('planning_po');
          } else {
            setActiveTab('inventory');
          }
        }}
      />

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none"
          aria-live="polite"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="pointer-events-auto bg-[#0B1220] text-white border border-slate-700/90 rounded-lg px-4 py-3 shadow-xl flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                {toast.kind === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : toast.kind === 'warning' || toast.kind === 'error' ? (
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      toast.kind === 'error' ? 'text-red-400' : 'text-amber-400'
                    }`}
                  />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="text-xs font-semibold">{toast.title}</div>
                  {toast.detail && (
                    <div className="text-[11px] text-slate-300 mt-0.5">{toast.detail}</div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                className="text-slate-400 hover:text-white"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
