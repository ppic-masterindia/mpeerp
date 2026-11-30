import * as XLSX from 'xlsx';
import {
  INITIAL_BOM_ITEMS,
  INITIAL_CUSTOMER_PROFILES,
  INITIAL_FG_CONFIRMATIONS,
  INITIAL_MATERIALS,
  INITIAL_PLANNED_ORDERS,
  INITIAL_PRODUCTION_ORDERS,
  INITIAL_PURCHASE_ORDERS,
  INITIAL_SALES_ORDERS,
  INITIAL_SUPPLIER_PROFILES,
  INITIAL_TRANSACTIONS,
  INITIAL_USERS,
} from '../data/publicSeedData';
import {
  AdminNotification,
  BomItem,
  CustomerProfile,
  FactoryLocationCode,
  FgConfirmation,
  PersistedStoreState,
  PlannedOrder,
  ProductionOrder,
  PurchaseOrder,
  RawMaterial,
  Role,
  SalesOrder,
  SupplierProfile,
  Transaction,
  UnitType,
  UserAccount,
} from '../types/inventory';
import {
  buildLocationAgingMap,
  formatAgingSummaryText,
  getMaterialLocationAging,
  LocationAgingRow,
} from './aging';
import { FACTORY_LOCATIONS, getLocationQty, isFinishedGood } from './locations';
import { evaluateMaterialMsl } from './msl';
import { resolveTransactionMovementMeta } from './movementCodes';
import { buildLatestFgSalesPriceMap, resolveMaterialUnitPrice } from './valuation';
import {
  computePlannedOrderMetrics,
  computeProductionOrderMetrics,
  computeSalesOrderMetrics,
} from './orderMetrics';
import { compactLegacyOrderNumbers } from './orderNumbers';
import { getServerSession, getServerStatus, saveServerState, ServerApiError } from './serverApi';

const VALID_ROLES = new Set<Role>([
  'admin',
  'planning',
  'store',
  'quality',
  'production',
  'warehouse',
  'viewer',
]);

function isValidRole(val: unknown): val is Role {
  return typeof val === 'string' && VALID_ROLES.has(val as Role);
}

function mergeDefaultDepartmentUsers(existing: UserAccount[]): {
  users: UserAccount[];
  changed: boolean;
} {
  const existingUsernames = new Set(existing.map((u) => u.username.toLowerCase()));
  const additions: UserAccount[] = [];
  for (let i = 0; i < INITIAL_USERS.length; i += 1) {
    const seed = INITIAL_USERS[i];
    if (!existingUsernames.has(seed.username.toLowerCase())) {
      // Auto-provision Store keeper + Quality, Production, Planning, Warehouse logins
      if (
        seed.role === 'quality' ||
        seed.role === 'production' ||
        seed.role === 'planning' ||
        seed.role === 'warehouse' ||
        seed.username === 'arjun.store'
      ) {
        additions.push(seed);
      }
    }
  }
  if (additions.length === 0) return { users: existing, changed: false };
  return { users: [...existing, ...additions], changed: true };
}

function mergeDefaultFgMaterials(existing: RawMaterial[]): {
  materials: RawMaterial[];
  changed: boolean;
} {
  const existingSkus = new Set(existing.map((m) => m.sku.trim().toUpperCase()));
  const missingFgs = INITIAL_MATERIALS.filter(
    (m) => m.materialCategory === 'FG' && !existingSkus.has(m.sku.trim().toUpperCase())
  );
  if (missingFgs.length === 0) return { materials: existing, changed: false };
  return { materials: [...existing, ...missingFgs], changed: true };
}

const LEGACY_STORAGE_KEY = 'apex_cookware_rms_v1';
const SESSION_STORAGE_KEY = 'apex_cookware_session_v1';
const IDB_NAME = 'mpee_kitchenette_rms_db';
const IDB_VERSION = 1;

const STORE_MATERIALS = 'materials';
const STORE_TRANSACTIONS = 'transactions';
const STORE_USERS = 'users';
const STORE_META = 'meta';

let idSeqCounter = 0;

export function createUniqueId(prefix: string): string {
  idSeqCounter = (idSeqCounter + 1) % 1_000_000;
  const timePart = Date.now().toString(36).toUpperCase();
  const seqPart = idSeqCounter.toString(36).toUpperCase().padStart(3, '0');
  const randPart = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${timePart}-${seqPart}${randPart}`;
}

export interface StorageStats {
  engine: 'ERP Server';
  usageBytes: number | null;
  quotaBytes: number | null;
  persistent: boolean;
}

function normalizeMaterial(m: RawMaterial): RawMaterial {
  const safeNum = (v: unknown) => (typeof v === 'number' && !Number.isNaN(v) ? v : 0);
  const category =
    m.materialCategory === 'FG' || m.materialCategory === 'RM'
      ? m.materialCategory
      : m.sku.trim().toUpperCase().startsWith('FG-')
        ? 'FG'
        : 'RM';
  const normalizedMsl =
    typeof m.minReorderLevel === 'number' &&
    !Number.isNaN(m.minReorderLevel) &&
    m.minReorderLevel > 0
      ? Number(m.minReorderLevel.toFixed(2))
      : undefined;
  return {
    ...m,
    materialCategory: category,
    minReorderLevel: normalizedMsl,
    currentStock: safeNum(m.currentStock),
    qualityInspectionQty: safeNum(m.qualityInspectionQty),
    blocLocQty: safeNum(m.blocLocQty),
    mpkpUnrestrictedQty: safeNum(m.mpkpUnrestrictedQty),
    mpkpQualInsQty: safeNum(m.mpkpQualInsQty),
    mpkpBlocLocQty: safeNum(m.mpkpBlocLocQty),
    mpkwUnrestrictedQty: safeNum(m.mpkwUnrestrictedQty),
    mpkwBlocLocQty: safeNum(m.mpkwBlocLocQty),
    mpkwReturnQty: safeNum(m.mpkwReturnQty),
    unitPrice: safeNum(m.unitPrice),
  };
}

export const DEFAULT_PO_RETENTION_MONTHS = 5;

export function getPoRetentionCutoffIso(
  months = DEFAULT_PO_RETENTION_MONTHS,
  now: Date = new Date()
): string {
  const safeMonths =
    Number.isFinite(months) && months >= 1 ? Math.floor(months) : DEFAULT_PO_RETENTION_MONTHS;
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();

  const totalMonths = year * 12 + month - safeMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;
  const daysInTargetMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
  const targetDay = Math.min(day, daysInTargetMonth);

  const mm = String(targetMonth + 1).padStart(2, '0');
  const dd = String(targetDay).padStart(2, '0');
  return `${targetYear}-${mm}-${dd}`;
}

export function getPoEffectiveDateIso(po: PurchaseOrder): string {
  const rawOrderDate = (po.orderDate || '').trim();
  const match = rawOrderDate.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const rawCreated = (po.createdAt || '').trim();
  const createdMatch = rawCreated.match(/^(\d{4}-\d{2}-\d{2})/);
  if (createdMatch) return createdMatch[1];
  return new Date().toISOString().slice(0, 10);
}

export function isPoExpiredByRetention(
  po: PurchaseOrder,
  months = DEFAULT_PO_RETENTION_MONTHS,
  now: Date = new Date()
): boolean {
  const cutoffIso = getPoRetentionCutoffIso(months, now);
  return getPoEffectiveDateIso(po) < cutoffIso;
}

export function pruneExpiredPurchaseOrders(
  state: PersistedStoreState,
  options?: { now?: Date; force?: boolean; months?: number }
): {
  state: PersistedStoreState;
  removedPos: PurchaseOrder[];
  cutoffIso: string;
  changed: boolean;
} {
  const now = options?.now ?? new Date();
  const months =
    typeof options?.months === 'number' && options.months >= 1
      ? Math.floor(options.months)
      : typeof state.poRetentionMonths === 'number' && state.poRetentionMonths >= 1
        ? Math.floor(state.poRetentionMonths)
        : DEFAULT_PO_RETENTION_MONTHS;
  const autoDeleteEnabled = state.poAutoDeleteEnabled !== false;
  const cutoffIso = getPoRetentionCutoffIso(months, now);

  if (!options?.force && !autoDeleteEnabled) {
    return {
      state: {
        ...state,
        poRetentionMonths: months,
        poAutoDeleteEnabled: false,
      },
      removedPos: [],
      cutoffIso,
      changed: false,
    };
  }

  const keptPos: PurchaseOrder[] = [];
  const removedPos: PurchaseOrder[] = [];

  for (let i = 0; i < state.purchaseOrders.length; i += 1) {
    const po = state.purchaseOrders[i];
    if (getPoEffectiveDateIso(po) < cutoffIso) {
      removedPos.push(po);
    } else {
      keptPos.push(po);
    }
  }

  if (removedPos.length === 0) {
    const needsDefaults =
      state.poRetentionMonths !== months || state.poAutoDeleteEnabled === undefined;
    return {
      state: needsDefaults
        ? {
            ...state,
            poRetentionMonths: months,
            poAutoDeleteEnabled: autoDeleteEnabled,
          }
        : state,
      removedPos: [],
      cutoffIso,
      changed: false,
    };
  }

  // Preserve the latest noted PO unit price from soon-to-be-deleted POs onto RawMaterial
  const latestRemovedPriceByMat = new Map<
    string,
    { unitPrice: number; poNumber: string; orderDate: string; supplier: string }
  >();
  const sortedRemoved = [...removedPos].sort(
    (a, b) =>
      getPoEffectiveDateIso(b).localeCompare(getPoEffectiveDateIso(a)) ||
      (b.createdAt || '').localeCompare(a.createdAt || '')
  );
  sortedRemoved.forEach((po) => {
    const effDate = getPoEffectiveDateIso(po);
    po.items.forEach((it) => {
      if (!Number.isFinite(it.unitPrice) || it.unitPrice < 0) return;
      if (!latestRemovedPriceByMat.has(it.materialId)) {
        latestRemovedPriceByMat.set(it.materialId, {
          unitPrice: it.unitPrice,
          poNumber: po.poNumber,
          orderDate: effDate,
          supplier: po.supplier,
        });
      }
    });
  });

  let materialsUpdated = false;
  const nextMaterials = state.materials.map((mat) => {
    const fallbackNote = latestRemovedPriceByMat.get(mat.id);
    if (!fallbackNote) return mat;
    const hasNewerOrEqual =
      typeof mat.lastPoPrice === 'number' &&
      !Number.isNaN(mat.lastPoPrice) &&
      (!mat.lastPoDate || mat.lastPoDate >= fallbackNote.orderDate);
    if (hasNewerOrEqual) return mat;
    materialsUpdated = true;
    return {
      ...mat,
      lastPoPrice: fallbackNote.unitPrice,
      lastPoNumber: fallbackNote.poNumber,
      lastPoDate: fallbackNote.orderDate,
      lastPoSupplier: fallbackNote.supplier,
    };
  });

  return {
    state: {
      ...state,
      materials: materialsUpdated ? nextMaterials : state.materials,
      purchaseOrders: keptPos,
      poRetentionMonths: months,
      poAutoDeleteEnabled: autoDeleteEnabled,
      lastPoCleanupAt: now.toISOString(),
      lastPoCleanupCount: removedPos.length,
    },
    removedPos,
    cutoffIso,
    changed: true,
  };
}

function createInitialState(): PersistedStoreState {
  return {
    materials: INITIAL_MATERIALS,
    transactions: INITIAL_TRANSACTIONS,
    users: INITIAL_USERS,
    notifications: [],
    purchaseOrders: INITIAL_PURCHASE_ORDERS,
    salesOrders: INITIAL_SALES_ORDERS,
    plannedOrders: INITIAL_PLANNED_ORDERS,
    productionOrders: INITIAL_PRODUCTION_ORDERS,
    fgConfirmations: INITIAL_FG_CONFIRMATIONS,
    customerProfiles: INITIAL_CUSTOMER_PROFILES,
    supplierProfiles: INITIAL_SUPPLIER_PROFILES,
    bomItems: INITIAL_BOM_ITEMS,
    activeRole: null,
    activeUserId: null,
    poRetentionMonths: DEFAULT_PO_RETENTION_MONTHS,
    poAutoDeleteEnabled: true,
  };
}

function readLegacyLocalStorage(): PersistedStoreState | null {
  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedStoreState>;
    const materials: RawMaterial[] = Array.isArray(parsed.materials)
      ? parsed.materials.map((m) => normalizeMaterial(m))
      : INITIAL_MATERIALS;
    const transactions = Array.isArray(parsed.transactions)
      ? parsed.transactions
      : INITIAL_TRANSACTIONS;
    const rawUsers: UserAccount[] =
      Array.isArray(parsed.users) && parsed.users.length > 0 ? parsed.users : INITIAL_USERS;
    const users = mergeDefaultDepartmentUsers(rawUsers).users;
    const notifications: AdminNotification[] = Array.isArray(parsed.notifications)
      ? parsed.notifications
      : [];
    const purchaseOrders: PurchaseOrder[] = Array.isArray(parsed.purchaseOrders)
      ? parsed.purchaseOrders
      : INITIAL_PURCHASE_ORDERS;
    const salesOrders: SalesOrder[] = Array.isArray(parsed.salesOrders)
      ? parsed.salesOrders
      : INITIAL_SALES_ORDERS;
    const plannedOrders: PlannedOrder[] = Array.isArray(parsed.plannedOrders)
      ? parsed.plannedOrders
      : INITIAL_PLANNED_ORDERS;
    const productionOrders: ProductionOrder[] = Array.isArray(parsed.productionOrders)
      ? parsed.productionOrders
      : INITIAL_PRODUCTION_ORDERS;
    const fgConfirmations: FgConfirmation[] = Array.isArray(parsed.fgConfirmations)
      ? parsed.fgConfirmations
      : INITIAL_FG_CONFIRMATIONS;
    const customerProfiles: CustomerProfile[] = Array.isArray(parsed.customerProfiles)
      ? parsed.customerProfiles
      : INITIAL_CUSTOMER_PROFILES;
    const supplierProfiles: SupplierProfile[] = Array.isArray(parsed.supplierProfiles)
      ? parsed.supplierProfiles
      : INITIAL_SUPPLIER_PROFILES;
    const bomItems: BomItem[] = Array.isArray(parsed.bomItems)
      ? parsed.bomItems
      : INITIAL_BOM_ITEMS;
    const activeRole: Role | null = isValidRole(parsed.activeRole) ? parsed.activeRole : null;
    let activeUserId: string | null =
      typeof parsed.activeUserId === 'string' && users.some((u) => u.id === parsed.activeUserId)
        ? parsed.activeUserId
        : null;
    if (activeRole && !activeUserId) {
      activeUserId = users.find((u) => u.role === activeRole && u.isActive)?.id || null;
    }
    const rawState: PersistedStoreState = {
      materials,
      transactions,
      users,
      notifications,
      purchaseOrders,
      salesOrders,
      plannedOrders,
      productionOrders,
      fgConfirmations,
      customerProfiles,
      supplierProfiles,
      bomItems,
      activeRole,
      activeUserId,
      skipDemoSeed: Boolean(parsed.skipDemoSeed),
      poRetentionMonths:
        typeof parsed.poRetentionMonths === 'number' && parsed.poRetentionMonths >= 1
          ? Math.floor(parsed.poRetentionMonths)
          : DEFAULT_PO_RETENTION_MONTHS,
      poAutoDeleteEnabled:
        typeof parsed.poAutoDeleteEnabled === 'boolean' ? parsed.poAutoDeleteEnabled : true,
      lastPoCleanupAt:
        typeof parsed.lastPoCleanupAt === 'string' ? parsed.lastPoCleanupAt : undefined,
      lastPoCleanupCount:
        typeof parsed.lastPoCleanupCount === 'number' ? parsed.lastPoCleanupCount : undefined,
    };
    const compacted = compactLegacyOrderNumbers(rawState);
    return pruneExpiredPurchaseOrders(compacted.state).state;
  } catch {
    return null;
  }
}

function saveLightweightSession(activeRole: Role | null, activeUserId: string | null): void {
  try {
    window.localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({ activeRole, activeUserId })
    );
  } catch {
    // ignore small session write errors
  }
}

function readLightweightSession(): { activeRole: Role | null; activeUserId: string | null } | null {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { activeRole?: unknown; activeUserId?: unknown };
    const activeRole: Role | null = isValidRole(parsed.activeRole) ? parsed.activeRole : null;
    const activeUserId: string | null =
      typeof parsed.activeUserId === 'string' ? parsed.activeUserId : null;
    return { activeRole, activeUserId };
  } catch {
    return null;
  }
}

let dbPromise: Promise<IDBDatabase> | null = null;
let writeQueue: Promise<{ ok: boolean; error?: string }> = Promise.resolve({ ok: true });

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = window.indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_MATERIALS)) {
        db.createObjectStore(STORE_MATERIALS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_TRANSACTIONS)) {
        db.createObjectStore(STORE_TRANSACTIONS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_USERS)) {
        db.createObjectStore(STORE_USERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('Failed to open IndexedDB database.'));
    };
  });
  return dbPromise;
}

function idbRequestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed.'));
  });
}

function idbTransactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted.'));
  });
}

function reorderBySavedIds<T extends { id: string }>(items: T[], savedOrder?: string[]): T[] {
  if (!savedOrder || savedOrder.length === 0) return items;
  const byId = new Map<string, T>();
  items.forEach((item) => byId.set(item.id, item));
  const ordered: T[] = [];
  for (let i = 0; i < savedOrder.length; i += 1) {
    const found = byId.get(savedOrder[i]);
    if (found) {
      ordered.push(found);
      byId.delete(savedOrder[i]);
    }
  }
  byId.forEach((leftover) => ordered.push(leftover));
  return ordered;
}

async function replaceAllInDatabase(state: PersistedStoreState): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(
    [STORE_MATERIALS, STORE_TRANSACTIONS, STORE_USERS, STORE_META],
    'readwrite'
  );
  const matStore = tx.objectStore(STORE_MATERIALS);
  const txnStore = tx.objectStore(STORE_TRANSACTIONS);
  const usrStore = tx.objectStore(STORE_USERS);
  const metaStore = tx.objectStore(STORE_META);

  matStore.clear();
  txnStore.clear();
  usrStore.clear();

  for (let i = 0; i < state.materials.length; i += 1) {
    matStore.put(state.materials[i]);
  }
  for (let i = 0; i < state.transactions.length; i += 1) {
    txnStore.put(state.transactions[i]);
  }
  for (let i = 0; i < state.users.length; i += 1) {
    usrStore.put(state.users[i]);
  }

  metaStore.put({ key: 'initialized', value: true });
  metaStore.put({ key: 'skipDemoSeed', value: Boolean(state.skipDemoSeed) });
  metaStore.put({
    key: 'session',
    activeRole: state.activeRole,
    activeUserId: state.activeUserId,
  });
  metaStore.put({
    key: 'notifications',
    items: state.notifications,
  });
  metaStore.put({
    key: 'purchaseOrders',
    items: state.purchaseOrders,
  });
  metaStore.put({
    key: 'salesOrders',
    items: state.salesOrders,
  });
  metaStore.put({
    key: 'plannedOrders',
    items: state.plannedOrders,
  });
  metaStore.put({
    key: 'productionOrders',
    items: state.productionOrders,
  });
  metaStore.put({
    key: 'fgConfirmations',
    items: state.fgConfirmations,
  });
  metaStore.put({
    key: 'customerProfiles',
    items: state.customerProfiles,
  });
  metaStore.put({
    key: 'supplierProfiles',
    items: state.supplierProfiles,
  });
  metaStore.put({
    key: 'bomItems',
    items: state.bomItems,
  });
  metaStore.put({
    key: 'poRetentionPolicy',
    poRetentionMonths:
      typeof state.poRetentionMonths === 'number' && state.poRetentionMonths >= 1
        ? Math.floor(state.poRetentionMonths)
        : DEFAULT_PO_RETENTION_MONTHS,
    poAutoDeleteEnabled: state.poAutoDeleteEnabled !== false,
    lastPoCleanupAt: state.lastPoCleanupAt,
    lastPoCleanupCount: state.lastPoCleanupCount,
  });
  metaStore.put({
    key: 'order',
    materials: state.materials.map((m) => m.id),
    transactions: state.transactions.map((t) => t.id),
    users: state.users.map((u) => u.id),
  });

  await idbTransactionDone(tx);
  saveLightweightSession(state.activeRole, state.activeUserId);
}

function diffByReference<T extends { id: string }>(prev: T[], next: T[]) {
  const prevMap = new Map<string, T>();
  for (let i = 0; i < prev.length; i += 1) {
    prevMap.set(prev[i].id, prev[i]);
  }
  const nextIds = new Set<string>();
  const upserts: T[] = [];
  for (let i = 0; i < next.length; i += 1) {
    const item = next[i];
    nextIds.add(item.id);
    if (prevMap.get(item.id) !== item) {
      upserts.push(item);
    }
  }
  const deletes: string[] = [];
  for (let i = 0; i < prev.length; i += 1) {
    if (!nextIds.has(prev[i].id)) {
      deletes.push(prev[i].id);
    }
  }
  return { upserts, deletes };
}

async function applyIncrementalSync(
  prev: PersistedStoreState,
  next: PersistedStoreState
): Promise<void> {
  const db = await openDatabase();
  const materialsChanged = prev.materials !== next.materials;
  const transactionsChanged = prev.transactions !== next.transactions;
  const usersChanged = prev.users !== next.users;
  const notificationsChanged = prev.notifications !== next.notifications;
  const purchaseOrdersChanged = prev.purchaseOrders !== next.purchaseOrders;
  const salesOrdersChanged = prev.salesOrders !== next.salesOrders;
  const plannedOrdersChanged = prev.plannedOrders !== next.plannedOrders;
  const productionOrdersChanged = prev.productionOrders !== next.productionOrders;
  const fgConfirmationsChanged = prev.fgConfirmations !== next.fgConfirmations;
  const customerProfilesChanged = prev.customerProfiles !== next.customerProfiles;
  const supplierProfilesChanged = prev.supplierProfiles !== next.supplierProfiles;
  const bomItemsChanged = prev.bomItems !== next.bomItems;
  const skipDemoSeedChanged = Boolean(prev.skipDemoSeed) !== Boolean(next.skipDemoSeed);
  const poRetentionChanged =
    prev.poRetentionMonths !== next.poRetentionMonths ||
    prev.poAutoDeleteEnabled !== next.poAutoDeleteEnabled ||
    prev.lastPoCleanupAt !== next.lastPoCleanupAt ||
    prev.lastPoCleanupCount !== next.lastPoCleanupCount;
  const sessionChanged =
    prev.activeRole !== next.activeRole || prev.activeUserId !== next.activeUserId;

  if (
    !materialsChanged &&
    !transactionsChanged &&
    !usersChanged &&
    !notificationsChanged &&
    !purchaseOrdersChanged &&
    !salesOrdersChanged &&
    !plannedOrdersChanged &&
    !productionOrdersChanged &&
    !fgConfirmationsChanged &&
    !customerProfilesChanged &&
    !supplierProfilesChanged &&
    !bomItemsChanged &&
    !skipDemoSeedChanged &&
    !poRetentionChanged &&
    !sessionChanged
  ) {
    return;
  }

  const storesToOpen: string[] = [STORE_META];
  if (materialsChanged) storesToOpen.push(STORE_MATERIALS);
  if (transactionsChanged) storesToOpen.push(STORE_TRANSACTIONS);
  if (usersChanged) storesToOpen.push(STORE_USERS);

  const tx = db.transaction(storesToOpen, 'readwrite');
  const metaStore = tx.objectStore(STORE_META);

  if (materialsChanged) {
    const matStore = tx.objectStore(STORE_MATERIALS);
    const { upserts, deletes } = diffByReference(prev.materials, next.materials);
    for (let i = 0; i < upserts.length; i += 1) matStore.put(upserts[i]);
    for (let i = 0; i < deletes.length; i += 1) matStore.delete(deletes[i]);
  }

  if (transactionsChanged) {
    const txnStore = tx.objectStore(STORE_TRANSACTIONS);
    const { upserts, deletes } = diffByReference(prev.transactions, next.transactions);
    for (let i = 0; i < upserts.length; i += 1) txnStore.put(upserts[i]);
    for (let i = 0; i < deletes.length; i += 1) txnStore.delete(deletes[i]);
  }

  if (usersChanged) {
    const usrStore = tx.objectStore(STORE_USERS);
    const { upserts, deletes } = diffByReference(prev.users, next.users);
    for (let i = 0; i < upserts.length; i += 1) usrStore.put(upserts[i]);
    for (let i = 0; i < deletes.length; i += 1) usrStore.delete(deletes[i]);
  }

  if (materialsChanged || transactionsChanged || usersChanged) {
    metaStore.put({
      key: 'order',
      materials: next.materials.map((m) => m.id),
      transactions: next.transactions.map((t) => t.id),
      users: next.users.map((u) => u.id),
    });
  }

  if (notificationsChanged) {
    metaStore.put({
      key: 'notifications',
      items: next.notifications,
    });
  }

  if (purchaseOrdersChanged) {
    metaStore.put({
      key: 'purchaseOrders',
      items: next.purchaseOrders,
    });
  }

  if (salesOrdersChanged) {
    metaStore.put({
      key: 'salesOrders',
      items: next.salesOrders,
    });
  }

  if (plannedOrdersChanged) {
    metaStore.put({
      key: 'plannedOrders',
      items: next.plannedOrders,
    });
  }

  if (productionOrdersChanged) {
    metaStore.put({
      key: 'productionOrders',
      items: next.productionOrders,
    });
  }

  if (fgConfirmationsChanged) {
    metaStore.put({
      key: 'fgConfirmations',
      items: next.fgConfirmations,
    });
  }

  if (customerProfilesChanged) {
    metaStore.put({
      key: 'customerProfiles',
      items: next.customerProfiles,
    });
  }

  if (supplierProfilesChanged) {
    metaStore.put({
      key: 'supplierProfiles',
      items: next.supplierProfiles,
    });
  }

  if (bomItemsChanged) {
    metaStore.put({
      key: 'bomItems',
      items: next.bomItems,
    });
  }

  if (skipDemoSeedChanged) {
    metaStore.put({
      key: 'skipDemoSeed',
      value: Boolean(next.skipDemoSeed),
    });
  }

  if (poRetentionChanged) {
    metaStore.put({
      key: 'poRetentionPolicy',
      poRetentionMonths:
        typeof next.poRetentionMonths === 'number' && next.poRetentionMonths >= 1
          ? Math.floor(next.poRetentionMonths)
          : DEFAULT_PO_RETENTION_MONTHS,
      poAutoDeleteEnabled: next.poAutoDeleteEnabled !== false,
      lastPoCleanupAt: next.lastPoCleanupAt,
      lastPoCleanupCount: next.lastPoCleanupCount,
    });
  }

  if (sessionChanged) {
    metaStore.put({
      key: 'session',
      activeRole: next.activeRole,
      activeUserId: next.activeUserId,
    });
    saveLightweightSession(next.activeRole, next.activeUserId);
  }

  await idbTransactionDone(tx);
}

function emptyServerState(): PersistedStoreState {
  return {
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
}

export async function initStoreStateAsync(): Promise<PersistedStoreState> {
  const status = await getServerStatus();
  if (status.setupRequired) {
    const localState = await initLocalStoreStateAsync();
    return { ...localState, users: [], activeRole: null, activeUserId: null };
  }
  try {
    const session = await getServerSession();
    return {
      ...session.state,
      activeRole: session.user.role,
      activeUserId: session.user.id,
    };
  } catch (error) {
    if (error instanceof ServerApiError && error.status === 401) return emptyServerState();
    throw error;
  }
}

export async function clearLocalLoginDataAsync(): Promise<void> {
  if (isIndexedDbAvailable()) {
    const db = await openDatabase();
    const tx = db.transaction([STORE_USERS], 'readwrite');
    tx.objectStore(STORE_USERS).clear();
    await idbTransactionDone(tx);
  }
  try {
    const legacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy) as Partial<PersistedStoreState>;
      parsed.users = [];
      parsed.activeRole = null;
      parsed.activeUserId = null;
      window.localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(parsed));
    }
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch (error) {
    throw new Error(
      error instanceof Error ? `Unable to remove old browser login data: ${error.message}` : 'Unable to remove old browser login data.'
    );
  }
}

async function initLocalStoreStateAsync(): Promise<PersistedStoreState> {
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    navigator.storage.persist().catch(() => undefined);
  }

  if (!isIndexedDbAvailable()) {
    const fallback = readLegacyLocalStorage();
    return fallback || createInitialState();
  }

  try {
    const db = await openDatabase();
    const tx = db.transaction(
      [STORE_MATERIALS, STORE_TRANSACTIONS, STORE_USERS, STORE_META],
      'readonly'
    );

    const [
      initMeta,
      skipDemoSeedMeta,
      sessionMeta,
      orderMeta,
      notificationsMeta,
      purchaseOrdersMeta,
      salesOrdersMeta,
      plannedOrdersMeta,
      productionOrdersMeta,
      fgConfirmationsMeta,
      customerProfilesMeta,
      supplierProfilesMeta,
      bomItemsMeta,
      poRetentionMeta,
      rawMaterials,
      rawTransactions,
      rawUsers,
    ] = await Promise.all([
      idbRequestToPromise<{ key: string; value?: boolean } | undefined>(
        tx.objectStore(STORE_META).get('initialized')
      ),
      idbRequestToPromise<{ key: string; value?: boolean } | undefined>(
        tx.objectStore(STORE_META).get('skipDemoSeed')
      ),
      idbRequestToPromise<
        { key: string; activeRole?: Role | null; activeUserId?: string | null } | undefined
      >(tx.objectStore(STORE_META).get('session')),
      idbRequestToPromise<
        | {
            key: string;
            materials?: string[];
            transactions?: string[];
            users?: string[];
          }
        | undefined
      >(tx.objectStore(STORE_META).get('order')),
      idbRequestToPromise<{ key: string; items?: AdminNotification[] } | undefined>(
        tx.objectStore(STORE_META).get('notifications')
      ),
      idbRequestToPromise<{ key: string; items?: PurchaseOrder[] } | undefined>(
        tx.objectStore(STORE_META).get('purchaseOrders')
      ),
      idbRequestToPromise<{ key: string; items?: SalesOrder[] } | undefined>(
        tx.objectStore(STORE_META).get('salesOrders')
      ),
      idbRequestToPromise<{ key: string; items?: PlannedOrder[] } | undefined>(
        tx.objectStore(STORE_META).get('plannedOrders')
      ),
      idbRequestToPromise<{ key: string; items?: ProductionOrder[] } | undefined>(
        tx.objectStore(STORE_META).get('productionOrders')
      ),
      idbRequestToPromise<{ key: string; items?: FgConfirmation[] } | undefined>(
        tx.objectStore(STORE_META).get('fgConfirmations')
      ),
      idbRequestToPromise<{ key: string; items?: CustomerProfile[] } | undefined>(
        tx.objectStore(STORE_META).get('customerProfiles')
      ),
      idbRequestToPromise<{ key: string; items?: SupplierProfile[] } | undefined>(
        tx.objectStore(STORE_META).get('supplierProfiles')
      ),
      idbRequestToPromise<{ key: string; items?: BomItem[] } | undefined>(
        tx.objectStore(STORE_META).get('bomItems')
      ),
      idbRequestToPromise<
        | {
            key: string;
            poRetentionMonths?: number;
            poAutoDeleteEnabled?: boolean;
            lastPoCleanupAt?: string;
            lastPoCleanupCount?: number;
          }
        | undefined
      >(tx.objectStore(STORE_META).get('poRetentionPolicy')),
      idbRequestToPromise<RawMaterial[]>(tx.objectStore(STORE_MATERIALS).getAll()),
      idbRequestToPromise<Transaction[]>(tx.objectStore(STORE_TRANSACTIONS).getAll()),
      idbRequestToPromise<UserAccount[]>(tx.objectStore(STORE_USERS).getAll()),
    ]);

    if (!initMeta?.value) {
      const legacy = readLegacyLocalStorage();
      const seed = legacy || createInitialState();
      await replaceAllInDatabase(seed);
      if (legacy) {
        try {
          window.localStorage.removeItem(LEGACY_STORAGE_KEY);
        } catch {
          // ignore
        }
      }
      return seed;
    }

    const skipDemoSeed = Boolean(skipDemoSeedMeta?.value);
    const orderedMaterials = reorderBySavedIds(
      (rawMaterials || []).map((m) => normalizeMaterial(m)),
      orderMeta?.materials
    );
    const mergedMaterialsRes = skipDemoSeed
      ? { materials: orderedMaterials, changed: false }
      : mergeDefaultFgMaterials(orderedMaterials);
    const materials = mergedMaterialsRes.materials;

    const transactions = reorderBySavedIds(
      rawTransactions || [],
      orderMeta?.transactions
    );

    const orderedUsers = reorderBySavedIds(
      rawUsers && rawUsers.length > 0 ? rawUsers : INITIAL_USERS,
      orderMeta?.users
    );
    const mergedUsersRes = mergeDefaultDepartmentUsers(orderedUsers);
    const users = mergedUsersRes.users;

    const notifications: AdminNotification[] = Array.isArray(notificationsMeta?.items)
      ? notificationsMeta.items
      : [];

    const purchaseOrders: PurchaseOrder[] = Array.isArray(purchaseOrdersMeta?.items)
      ? purchaseOrdersMeta.items
      : INITIAL_PURCHASE_ORDERS;

    const salesOrders: SalesOrder[] = Array.isArray(salesOrdersMeta?.items)
      ? salesOrdersMeta.items
      : INITIAL_SALES_ORDERS;

    const plannedOrders: PlannedOrder[] = Array.isArray(plannedOrdersMeta?.items)
      ? plannedOrdersMeta.items
      : INITIAL_PLANNED_ORDERS;

    const productionOrders: ProductionOrder[] = Array.isArray(productionOrdersMeta?.items)
      ? productionOrdersMeta.items
      : INITIAL_PRODUCTION_ORDERS;

    const fgConfirmations: FgConfirmation[] = Array.isArray(fgConfirmationsMeta?.items)
      ? fgConfirmationsMeta.items
      : INITIAL_FG_CONFIRMATIONS;

    const customerProfiles: CustomerProfile[] = Array.isArray(customerProfilesMeta?.items)
      ? customerProfilesMeta.items
      : INITIAL_CUSTOMER_PROFILES;

    const supplierProfiles: SupplierProfile[] = Array.isArray(supplierProfilesMeta?.items)
      ? supplierProfilesMeta.items
      : INITIAL_SUPPLIER_PROFILES;

    const bomItems: BomItem[] = Array.isArray(bomItemsMeta?.items)
      ? bomItemsMeta.items
      : INITIAL_BOM_ITEMS;

    const lightSession = readLightweightSession();
    const rawRole = sessionMeta?.activeRole ?? lightSession?.activeRole ?? null;
    const activeRole: Role | null = isValidRole(rawRole) ? rawRole : null;

    const rawUserId = sessionMeta?.activeUserId ?? lightSession?.activeUserId ?? null;
    let activeUserId: string | null =
      typeof rawUserId === 'string' && users.some((u) => u.id === rawUserId) ? rawUserId : null;

    if (activeRole && !activeUserId) {
      activeUserId = users.find((u) => u.role === activeRole && u.isActive)?.id || null;
    }

    const rawLoadedState: PersistedStoreState = {
      materials,
      transactions,
      users,
      notifications,
      purchaseOrders,
      salesOrders,
      plannedOrders,
      productionOrders,
      fgConfirmations,
      customerProfiles,
      supplierProfiles,
      bomItems,
      activeRole,
      activeUserId,
      skipDemoSeed,
      poRetentionMonths:
        typeof poRetentionMeta?.poRetentionMonths === 'number' &&
        poRetentionMeta.poRetentionMonths >= 1
          ? Math.floor(poRetentionMeta.poRetentionMonths)
          : DEFAULT_PO_RETENTION_MONTHS,
      poAutoDeleteEnabled:
        typeof poRetentionMeta?.poAutoDeleteEnabled === 'boolean'
          ? poRetentionMeta.poAutoDeleteEnabled
          : true,
      lastPoCleanupAt:
        typeof poRetentionMeta?.lastPoCleanupAt === 'string'
          ? poRetentionMeta.lastPoCleanupAt
          : undefined,
      lastPoCleanupCount:
        typeof poRetentionMeta?.lastPoCleanupCount === 'number'
          ? poRetentionMeta.lastPoCleanupCount
          : undefined,
    };

    const compacted = compactLegacyOrderNumbers(rawLoadedState);
    const pruned = pruneExpiredPurchaseOrders(compacted.state);
    const loadedState = pruned.state;

    if (
      compacted.changed ||
      pruned.changed ||
      mergedUsersRes.changed ||
      mergedMaterialsRes.changed ||
      !purchaseOrdersMeta?.items ||
      !salesOrdersMeta?.items ||
      !plannedOrdersMeta?.items ||
      !productionOrdersMeta?.items ||
      !fgConfirmationsMeta?.items ||
      !customerProfilesMeta?.items ||
      !supplierProfilesMeta?.items ||
      !bomItemsMeta?.items ||
      !poRetentionMeta
    ) {
      replaceAllInDatabase(loadedState).catch(() => undefined);
    }

    return loadedState;
  } catch {
    const fallback = readLegacyLocalStorage();
    return fallback || createInitialState();
  }
}

export function syncStoreStateAsync(
  prev: PersistedStoreState,
  next: PersistedStoreState
): Promise<{ ok: boolean; error?: string }> {
  writeQueue = writeQueue
    .catch(() => ({ ok: true }))
    .then(async () => {
      try {
        const { users: _users, ...sharedState } = next;
        await saveServerState(sharedState);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to save data to the ERP server.',
        };
      }
    });

  return writeQueue;
}

export async function replaceStoreStateAsync(
  next: PersistedStoreState
): Promise<{ ok: boolean; error?: string }> {
  writeQueue = writeQueue
    .catch(() => ({ ok: true }))
    .then(async () => {
      try {
        const { users: _users, ...sharedState } = next;
        await saveServerState(sharedState);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to write dataset to the ERP server.',
        };
      }
    });
  return writeQueue;
}

export async function resetStoreStateAsync(
  keepRole: Role | null,
  keepUserId?: string | null,
  currentUsers: UserAccount[] = []
): Promise<PersistedStoreState> {
  const preservedUsers = currentUsers;
  const matchedUser =
    (keepUserId && preservedUsers.find((u) => u.id === keepUserId)) ||
    (keepRole ? preservedUsers.find((u) => u.role === keepRole) : null);
  const next: PersistedStoreState = {
    materials: INITIAL_MATERIALS,
    transactions: INITIAL_TRANSACTIONS,
    users: preservedUsers,
    notifications: [],
    purchaseOrders: INITIAL_PURCHASE_ORDERS,
    salesOrders: INITIAL_SALES_ORDERS,
    plannedOrders: INITIAL_PLANNED_ORDERS,
    productionOrders: INITIAL_PRODUCTION_ORDERS,
    fgConfirmations: INITIAL_FG_CONFIRMATIONS,
    customerProfiles: INITIAL_CUSTOMER_PROFILES,
    supplierProfiles: INITIAL_SUPPLIER_PROFILES,
    bomItems: INITIAL_BOM_ITEMS,
    activeRole: matchedUser ? matchedUser.role : keepRole,
    activeUserId: matchedUser ? matchedUser.id : null,
    skipDemoSeed: false,
    poRetentionMonths: DEFAULT_PO_RETENTION_MONTHS,
    poAutoDeleteEnabled: true,
  };
  await replaceStoreStateAsync(next);
  return next;
}

export async function clearCompanyDataAsync(
  currentUsers: UserAccount[],
  keepRole: Role | null,
  keepUserId?: string | null
): Promise<PersistedStoreState> {
  const preservedUsers = currentUsers.length > 0 ? currentUsers : INITIAL_USERS;
  const matchedUser =
    (keepUserId && preservedUsers.find((u) => u.id === keepUserId)) ||
    (keepRole ? preservedUsers.find((u) => u.role === keepRole) : null);

  const next: PersistedStoreState = {
    materials: [],
    transactions: [],
    users: preservedUsers,
    notifications: [],
    purchaseOrders: [],
    salesOrders: [],
    plannedOrders: [],
    productionOrders: [],
    fgConfirmations: [],
    customerProfiles: [],
    supplierProfiles: [],
    bomItems: [],
    activeRole: matchedUser ? matchedUser.role : keepRole,
    activeUserId: matchedUser ? matchedUser.id : null,
    skipDemoSeed: true,
    poRetentionMonths: DEFAULT_PO_RETENTION_MONTHS,
    poAutoDeleteEnabled: true,
  };
  await replaceStoreStateAsync(next);
  return next;
}

export async function getStorageStats(): Promise<StorageStats> {
  return { engine: 'ERP Server', usageBytes: null, quotaBytes: null, persistent: true };
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || Number.isNaN(bytes)) return 'N/A';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function exportStoreBackupJson(state: PersistedStoreState): void {
  const payload = {
    app: 'Mpee Kitchenette RMS',
    version: 3,
    exportedAt: new Date().toISOString(),
    materials: state.materials,
    transactions: state.transactions,
    users: state.users,
    notifications: state.notifications,
    purchaseOrders: state.purchaseOrders,
    salesOrders: state.salesOrders,
    plannedOrders: state.plannedOrders,
    productionOrders: state.productionOrders,
    fgConfirmations: state.fgConfirmations,
    customerProfiles: state.customerProfiles,
    supplierProfiles: state.supplierProfiles,
    bomItems: state.bomItems,
    poRetentionMonths: state.poRetentionMonths ?? DEFAULT_PO_RETENTION_MONTHS,
    poAutoDeleteEnabled: state.poAutoDeleteEnabled !== false,
    lastPoCleanupAt: state.lastPoCleanupAt,
    lastPoCleanupCount: state.lastPoCleanupCount,
  };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `mpee-kitchenette-full-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseStoreBackupJson(
  rawText: string,
  currentSession: { activeRole: Role | null; activeUserId: string | null }
): { ok: true; state: PersistedStoreState } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(rawText) as {
      materials?: unknown;
      transactions?: unknown;
      users?: unknown;
      notifications?: unknown;
      purchaseOrders?: unknown;
      salesOrders?: unknown;
      plannedOrders?: unknown;
      productionOrders?: unknown;
      fgConfirmations?: unknown;
      customerProfiles?: unknown;
      supplierProfiles?: unknown;
      bomItems?: unknown;
      poRetentionMonths?: unknown;
      poAutoDeleteEnabled?: unknown;
      lastPoCleanupAt?: unknown;
      lastPoCleanupCount?: unknown;
    };
    if (!Array.isArray(parsed.materials) || !Array.isArray(parsed.transactions)) {
      return {
        ok: false,
        error: 'Invalid backup file. Missing materials or transactions arrays.',
      };
    }

    const validUnits = new Set<UnitType>(['Kg', 'Pcs', 'Nos', 'Sets']);
    const materials: RawMaterial[] = parsed.materials
      .filter((item): item is RawMaterial => Boolean(item && typeof item === 'object'))
      .map((m, idx) =>
        normalizeMaterial({
          id: typeof m.id === 'string' && m.id.trim() ? m.id : createUniqueId(`MAT-${idx}`),
          sku: String(m.sku ?? '').trim(),
          name: String(m.name ?? '').trim(),
          grade: String(m.grade ?? ''),
          materialCategory: m.materialCategory === 'FG' ? 'FG' : 'RM',
          currentStock: Number(m.currentStock) || 0,
          mpkpUnrestrictedQty: Number(m.mpkpUnrestrictedQty) || 0,
          mpkpQualInsQty: Number(m.mpkpQualInsQty) || 0,
          mpkpBlocLocQty: Number(m.mpkpBlocLocQty) || 0,
          mpkwUnrestrictedQty: Number(m.mpkwUnrestrictedQty) || 0,
          mpkwBlocLocQty: Number(m.mpkwBlocLocQty) || 0,
          mpkwReturnQty: Number(m.mpkwReturnQty) || 0,
          unit: validUnits.has(m.unit) ? m.unit : 'Kg',
          minReorderLevel:
            typeof m.minReorderLevel === 'number' && m.minReorderLevel > 0
              ? Number(m.minReorderLevel.toFixed(2))
              : undefined,
          binLocation: String(m.binLocation ?? ''),
          qualityInspectionQty: Number(m.qualityInspectionQty) || 0,
          blocLocQty: Number(m.blocLocQty) || 0,
          unitPrice: Number(m.unitPrice) || 0,
          lastUpdatedBy: String(m.lastUpdatedBy ?? 'Backup Restore'),
          lastUpdatedAt: String(m.lastUpdatedAt ?? new Date().toISOString()),
        })
      )
      .filter((m) => m.sku.length > 0 && m.name.length > 0);

    const transactions: Transaction[] = parsed.transactions
      .filter((item): item is Transaction => Boolean(item && typeof item === 'object'))
      .map((t, idx) => ({
        ...t,
        id: typeof t.id === 'string' && t.id.trim() ? t.id : createUniqueId(`TXN-${idx}`),
      }));

    const users: UserAccount[] =
      Array.isArray(parsed.users) && parsed.users.length > 0
        ? (parsed.users as UserAccount[])
        : INITIAL_USERS;

    const notifications: AdminNotification[] = Array.isArray(parsed.notifications)
      ? (parsed.notifications as AdminNotification[])
      : [];

    const purchaseOrders: PurchaseOrder[] = Array.isArray(parsed.purchaseOrders)
      ? (parsed.purchaseOrders as PurchaseOrder[])
      : [];

    const salesOrders: SalesOrder[] = Array.isArray(parsed.salesOrders)
      ? (parsed.salesOrders as SalesOrder[])
      : [];

    const plannedOrders: PlannedOrder[] = Array.isArray(parsed.plannedOrders)
      ? (parsed.plannedOrders as PlannedOrder[])
      : [];

    const productionOrders: ProductionOrder[] = Array.isArray(parsed.productionOrders)
      ? (parsed.productionOrders as ProductionOrder[])
      : [];

    const fgConfirmations: FgConfirmation[] = Array.isArray(parsed.fgConfirmations)
      ? (parsed.fgConfirmations as FgConfirmation[])
      : [];

    const customerProfiles: CustomerProfile[] = Array.isArray(parsed.customerProfiles)
      ? (parsed.customerProfiles as CustomerProfile[])
      : INITIAL_CUSTOMER_PROFILES;

    const supplierProfiles: SupplierProfile[] = Array.isArray(parsed.supplierProfiles)
      ? (parsed.supplierProfiles as SupplierProfile[])
      : INITIAL_SUPPLIER_PROFILES;

    const bomItems: BomItem[] = Array.isArray(parsed.bomItems)
      ? (parsed.bomItems as BomItem[])
      : INITIAL_BOM_ITEMS;

    const rawRestored: PersistedStoreState = {
      materials,
      transactions,
      users,
      notifications,
      purchaseOrders,
      salesOrders,
      plannedOrders,
      productionOrders,
      fgConfirmations,
      customerProfiles,
      supplierProfiles,
      bomItems,
      activeRole: currentSession.activeRole,
      activeUserId: currentSession.activeUserId,
      poRetentionMonths:
        typeof parsed.poRetentionMonths === 'number' && parsed.poRetentionMonths >= 1
          ? Math.floor(parsed.poRetentionMonths)
          : DEFAULT_PO_RETENTION_MONTHS,
      poAutoDeleteEnabled:
        typeof parsed.poAutoDeleteEnabled === 'boolean' ? parsed.poAutoDeleteEnabled : true,
      lastPoCleanupAt:
        typeof parsed.lastPoCleanupAt === 'string' ? parsed.lastPoCleanupAt : undefined,
      lastPoCleanupCount:
        typeof parsed.lastPoCleanupCount === 'number' ? parsed.lastPoCleanupCount : undefined,
    };

    return {
      ok: true,
      state: pruneExpiredPurchaseOrders(rawRestored).state,
    };
  } catch {
    return {
      ok: false,
      error: 'Unable to parse backup JSON file. Verify the file is a valid Mpee Kitchenette backup.',
    };
  }
}

export function formatCurrencyINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatNumber(val: number): string {
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 2,
  }).format(val);
}

export function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export interface ExcelSheetInput {
  name: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  currencyCols?: number[];
}

function buildWorksheet(
  headers: string[],
  rows: Array<Array<string | number>>,
  currencyCols?: number[]
): XLSX.WorkSheet {
  const aoa: Array<Array<string | number>> = [headers, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const currencyColSet = new Set(currencyCols || []);

  if (currencyColSet.size > 0) {
    for (let r = 1; r < aoa.length; r += 1) {
      currencyColSet.forEach((colIdx) => {
        const cellRef = XLSX.utils.encode_cell({ r, c: colIdx });
        const cell = ws[cellRef];
        if (cell && cell.t === 'n') {
          cell.z = '"₹"#,##0.00';
        }
      });
    }
  }

  const sampleLimit = Math.min(aoa.length, 500);
  ws['!cols'] = headers.map((header, colIdx) => {
    let maxLen = header.length;
    const isCurrency = currencyColSet.has(colIdx);
    for (let r = 1; r < sampleLimit; r += 1) {
      const val = aoa[r]?.[colIdx];
      const len =
        isCurrency && typeof val === 'number'
          ? formatCurrencyINR(val).length + 2
          : String(val ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(Math.max(maxLen + 3, 12), 48) };
  });
  return ws;
}

export function downloadExcelWorkbook(filename: string, sheets: ExcelSheetInput[]): void {
  const wb = XLSX.utils.book_new();
  sheets.forEach((sheet) => {
    const ws = buildWorksheet(sheet.headers, sheet.rows, sheet.currencyCols);
    const safeName = sheet.name.slice(0, 31);
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  });
  const finalName = filename.toLowerCase().endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  XLSX.writeFile(wb, finalName);
}

function buildMaterialsSheet(
  materials: RawMaterial[],
  includeValuation: boolean,
  salesOrders?: SalesOrder[]
): ExcelSheetInput {
  const fgSalesPriceMap = buildLatestFgSalesPriceMap(salesOrders);
  const headers = includeValuation
    ? [
        'RM/FG Code',
        'Type',
        'Description',
        'Unit',
        'MSL (Min Stock)',
        'Unit Price (INR)',
        'MPKS Unrestricted',
        'MPKS Qual Ins',
        'MPKS Bloc Loc',
        'MPKP Unrestricted',
        'MPKP Qual Ins (FG)',
        'MPKP Bloc Loc',
        'MPKW Unrestricted',
        'MPKW Reserve',
        'MPKW Reserve Party',
        'MPKW Bloc Loc',
        'MPKW Return (Cust.)',
        'Last Updated By',
        'Last Updated At',
      ]
    : [
        'RM/FG Code',
        'Type',
        'Description',
        'Unit',
        'MSL (Min Stock)',
        'MPKS Unrestricted',
        'MPKS Qual Ins',
        'MPKS Bloc Loc',
        'MPKP Unrestricted',
        'MPKP Qual Ins (FG)',
        'MPKP Bloc Loc',
        'MPKW Unrestricted',
        'MPKW Reserve',
        'MPKW Reserve Party',
        'MPKW Bloc Loc',
        'MPKW Return (Cust.)',
        'Last Updated By',
        'Last Updated At',
      ];

  const rows = materials.map((m) => {
    const cat = m.materialCategory || (m.sku.toUpperCase().startsWith('FG-') ? 'FG' : 'RM');
    const mslCell = m.minReorderLevel && m.minReorderLevel > 0 ? m.minReorderLevel : '';
    const effectivePrice = resolveMaterialUnitPrice(m, fgSalesPriceMap);
    const reserveSummary = (m.mpkwReservations || [])
      .filter((r) => r.qty > 0)
      .map((r) => `${r.customer}: ${r.qty}${r.soNumber ? ` (${r.soNumber})` : ''}`)
      .join('; ');
    return includeValuation
      ? [
          m.sku,
          cat,
          m.name,
          m.unit,
          mslCell,
          effectivePrice,
          m.currentStock || 0,
          m.qualityInspectionQty || 0,
          m.blocLocQty || 0,
          m.mpkpUnrestrictedQty || 0,
          m.mpkpQualInsQty || 0,
          m.mpkpBlocLocQty || 0,
          m.mpkwUnrestrictedQty || 0,
          m.mpkwReserveQty || 0,
          reserveSummary,
          m.mpkwBlocLocQty || 0,
          m.mpkwReturnQty || 0,
          m.lastUpdatedBy,
          m.lastUpdatedAt,
        ]
      : [
          m.sku,
          cat,
          m.name,
          m.unit,
          mslCell,
          m.currentStock || 0,
          m.qualityInspectionQty || 0,
          m.blocLocQty || 0,
          m.mpkpUnrestrictedQty || 0,
          m.mpkpQualInsQty || 0,
          m.mpkpBlocLocQty || 0,
          m.mpkwUnrestrictedQty || 0,
          m.mpkwReserveQty || 0,
          reserveSummary,
          m.mpkwBlocLocQty || 0,
          m.mpkwReturnQty || 0,
          m.lastUpdatedBy,
          m.lastUpdatedAt,
        ];
  });

  return { name: 'Master Stock', headers, rows };
}

function toLocalPostingDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function buildTransactionsSheet(transactions: Transaction[]): ExcelSheetInput {
  const headers = [
    'Transaction ID',
    'Posting Date',
    'Timestamp',
    'SAP Mvt Code',
    'Mvt Description',
    'Factory Loc',
    'From Location',
    'To Location',
    'Type',
    'Material Code',
    'Description',
    'Quantity',
    'Unit',
    'Previous Stock',
    'Resulting Stock',
    'Reference',
    'Counterparty / Line',
    'Batch / Lot',
    'Remarks',
    'Operator Name',
    'Operator Role',
  ];
  const rows = transactions.map((t) => {
    const mvt = resolveTransactionMovementMeta(t);
    return [
      t.id,
      toLocalPostingDate(t.timestamp),
      formatTimestamp(t.timestamp),
      mvt.code,
      mvt.shortLabel,
      t.factoryLocation || 'MPKS',
      t.fromLocation || '',
      t.toLocation || '',
      t.type,
      t.sku,
      t.materialName,
      t.quantity,
      t.unit,
      t.previousStock,
      t.resultingStock,
      t.reference,
      t.counterparty,
      t.batchOrLot,
      t.remarks,
      t.operatorName,
      t.operatorRole,
    ];
  });
  return { name: 'Audit Ledger', headers, rows };
}

export function exportPriceTemplateExcel(materials: RawMaterial[]): void {
  const headers = ['RM Code', 'Description', 'Unit', 'Unit Price (INR)'];
  const rows = materials.map((m) => [m.sku, m.name, m.unit, m.unitPrice]);
  downloadExcelWorkbook(
    `mpee-kitchenette-price-sheet-${new Date().toISOString().slice(0, 10)}.xlsx`,
    [{ name: 'Price Sheet', headers, rows }]
  );
}

export function exportStockTemplateExcel(materials: RawMaterial[]): void {
  const headers = [
    'RM/FG Code',
    'Description',
    'Category (RM/FG)',
    'Unit',
    'MSL (Min Stock)',
    'Unit Price (INR)',
    'MPKS Unrestricted',
    'MPKS Qual Ins',
    'MPKS Bloc Loc',
    'MPKP Unrestricted',
    'MPKP Qual Ins',
    'MPKP Bloc Loc',
    'MPKW Unrestricted',
    'MPKW Bloc Loc',
    'MPKW Return',
  ];
  const rows = materials.map((m) => [
    m.sku,
    m.name,
    m.materialCategory || (m.sku.toUpperCase().startsWith('FG-') ? 'FG' : 'RM'),
    m.unit,
    m.minReorderLevel && m.minReorderLevel > 0 ? m.minReorderLevel : '',
    m.unitPrice,
    m.currentStock || 0,
    m.qualityInspectionQty || 0,
    m.blocLocQty || 0,
    m.mpkpUnrestrictedQty || 0,
    m.mpkpQualInsQty || 0,
    m.mpkpBlocLocQty || 0,
    m.mpkwUnrestrictedQty || 0,
    m.mpkwBlocLocQty || 0,
    m.mpkwReturnQty || 0,
  ]);
  downloadExcelWorkbook(
    `mpee-kitchenette-all-locations-stock-template-${new Date().toISOString().slice(0, 10)}.xlsx`,
    [{ name: 'All Locations Stock', headers, rows }]
  );
}

export function exportMaterialsExcel(
  materials: RawMaterial[],
  includeValuation: boolean,
  salesOrders?: SalesOrder[]
): void {
  downloadExcelWorkbook(
    `mpee-kitchenette-master-stock-${new Date().toISOString().slice(0, 10)}.xlsx`,
    [buildMaterialsSheet(materials, includeValuation, salesOrders)]
  );
}

export function exportLocationInventoryExcel(
  materials: RawMaterial[],
  location: FactoryLocationCode,
  salesOrders?: SalesOrder[],
  transactions?: Transaction[]
): void {
  const fgSalesPriceMap = buildLatestFgSalesPriceMap(salesOrders);
  const agingMap = buildLocationAgingMap(materials, transactions || []);
  const today = new Date().toISOString().slice(0, 10);
  const locMeta = FACTORY_LOCATIONS[location];

  let headers: string[];
  let currencyCols: number[];

  if (location === 'MPKW') {
    headers = [
      'Code',
      'Description',
      'UOM',
      'MPKW · Unrestricted',
      'Current Value',
      'MPKW · Reserve (Party)',
      'MPKW · Bloc Loc',
      'Bloc Loc Value',
      'MPKW · Return (Cust)',
      'Return Value',
      'MSL (Optional)',
      'Aging (Not Moved)',
      'Last Updated By',
    ];
    currencyCols = [4, 7, 9];
  } else {
    headers = [
      'Code',
      'Description',
      'UOM',
      `${location} · Unrestricted`,
      'Current Value',
      location === 'MPKP' ? 'Qual Ins (FG Only)' : 'Qual Ins Qty',
      'Qual Ins Value',
      'Bloc Loc',
      'Bloc Loc Value',
      'MSL (Optional)',
      'Aging (Not Moved)',
      'Last Updated By',
    ];
    currencyCols = [4, 6, 8];
  }

  const rows: Array<Array<string | number>> = materials.map((mat) => {
    const isFg = isFinishedGood(mat);
    const effectiveUnitPrice = resolveMaterialUnitPrice(mat, fgSalesPriceMap);
    const mslStatus = evaluateMaterialMsl(mat);
    const agingInfo = getMaterialLocationAging(agingMap, mat, location);
    const agingDisplay = formatAgingSummaryText(agingInfo);
    const unrestrictedQty = Number(getLocationQty(mat, location, 'UNRESTRICTED').toFixed(4));
    const unrestrictedValue = Number((unrestrictedQty * effectiveUnitPrice).toFixed(2));
    const blocQty = Number(getLocationQty(mat, location, 'BLOC_LOC').toFixed(4));
    const blocValue = Number((blocQty * effectiveUnitPrice).toFixed(2));
    const mslDisplay: string | number =
      mslStatus.hasMsl && mslStatus.msl !== undefined
        ? Number(mslStatus.msl.toFixed(4))
        : 'Optional';
    const updatedByDisplay = `${mat.lastUpdatedBy} · ${formatTimestamp(mat.lastUpdatedAt)}`;

    if (location === 'MPKW') {
      const reserveQty = Number(getLocationQty(mat, 'MPKW', 'RESERVE').toFixed(4));
      const reservations = (mat.mpkwReservations || []).filter((r) => r.qty > 0);
      const reserveDisplay: string | number =
        reservations.length > 0
          ? `${formatNumber(reserveQty)} (${reservations
              .map(
                (r) =>
                  `${r.customer}: ${formatNumber(r.qty)}${r.soNumber ? ` · ${r.soNumber}` : ''}`
              )
              .join(', ')})`
          : reserveQty;
      const returnQty = Number(getLocationQty(mat, 'MPKW', 'RETURN').toFixed(4));
      const returnValue = Number((returnQty * effectiveUnitPrice).toFixed(2));

      return [
        mat.sku,
        mat.name,
        mat.unit,
        unrestrictedQty,
        unrestrictedValue,
        reserveDisplay,
        blocQty,
        blocValue,
        returnQty,
        returnValue,
        mslDisplay,
        agingDisplay,
        updatedByDisplay,
      ];
    }

    const qiQty = Number(getLocationQty(mat, location, 'QUAL_INS').toFixed(4));
    const qiValue = Number((qiQty * effectiveUnitPrice).toFixed(2));
    const qiQtyDisplay: string | number = location === 'MPKP' && !isFg ? '—' : qiQty;
    const qiValDisplay: string | number = location === 'MPKP' && !isFg ? '—' : qiValue;

    return [
      mat.sku,
      mat.name,
      mat.unit,
      unrestrictedQty,
      unrestrictedValue,
      qiQtyDisplay,
      qiValDisplay,
      blocQty,
      blocValue,
      mslDisplay,
      agingDisplay,
      updatedByDisplay,
    ];
  });

  downloadExcelWorkbook(`mpee-kitchenette-${location.toLowerCase()}-inventory-${today}.xlsx`, [
    {
      name: `${location} - ${locMeta.department}`,
      headers,
      rows,
      currencyCols,
    },
  ]);
}

export function exportAgingStockExcel(rows: LocationAgingRow[]): void {
  const today = new Date().toISOString().slice(0, 10);
  const headers = [
    'Code',
    'Type',
    'Description',
    'Location',
    'UOM',
    'Stock Qty',
    'Stock Value (INR)',
    'Last Moved',
    'Not Moved (Days)',
    'Aging Bucket',
  ];
  const excelRows: Array<Array<string | number>> = rows.map((r) => [
    r.sku,
    r.category,
    r.name,
    `${r.location} · ${r.locationDepartment}`,
    r.unit,
    Number(r.totalQty.toFixed(4)),
    Number(r.stockValue.toFixed(2)),
    formatTimestamp(r.lastMovedAt),
    r.daysIdle,
    `${r.bucketLabel} (${r.statusText})`,
  ]);

  downloadExcelWorkbook(`mpee-kitchenette-stock-aging-${today}.xlsx`, [
    {
      name: 'Stock Aging (MPKS-MPKP-MPKW)',
      headers,
      rows: excelRows,
      currencyCols: [6],
    },
  ]);
}

export function exportMaterialsListExcel(
  materials: RawMaterial[],
  salesOrders?: SalesOrder[],
  bomItems?: BomItem[]
): void {
  const fgSalesPriceMap = buildLatestFgSalesPriceMap(salesOrders);
  const allBomItems = bomItems || [];
  const headers = [
    'RM / FG Code',
    'Description',
    'UOM',
    'Unit Price (INR)',
    'Current Stock',
    'MSL (Min Stock)',
    'Quality Insp.',
    'Bloc Loc',
    'BOM Usage',
    'Last Updated By',
  ];
  const rows: Array<Array<string | number>> = materials.map((mat) => {
    const isFg = isFinishedGood(mat);
    const mslStatus = evaluateMaterialMsl(mat);
    const effectiveUnitPrice = Number(
      resolveMaterialUnitPrice(mat, fgSalesPriceMap).toFixed(2)
    );
    const qiQty = Number((mat.qualityInspectionQty || 0).toFixed(4));
    const blocQty = Number((mat.blocLocQty || 0).toFixed(4));
    const matSkuUpper = mat.sku.toUpperCase();
    const linkedBoms = allBomItems.filter((b) =>
      isFg
        ? b.fgMaterialId === mat.id || b.fgCode.toUpperCase() === matSkuUpper
        : b.rmMaterialId === mat.id || b.rmCode.toUpperCase() === matSkuUpper
    );
    const bomUsageDisplay =
      linkedBoms.length === 0
        ? '—'
        : isFg
          ? `${linkedBoms.length} RM component${linkedBoms.length > 1 ? 's' : ''}`
          : linkedBoms
              .map((b) => `${b.fgCode}: ${Number(b.qtyPerUnit.toFixed(4))} ${b.uom}`)
              .join(', ');

    return [
      mat.sku,
      mat.name,
      mat.unit,
      effectiveUnitPrice,
      Number(mslStatus.basisStock.toFixed(4)),
      mslStatus.hasMsl && mslStatus.msl !== undefined
        ? Number(mslStatus.msl.toFixed(4))
        : 'Optional',
      qiQty,
      blocQty,
      bomUsageDisplay,
      `${mat.lastUpdatedBy} · ${formatTimestamp(mat.lastUpdatedAt)}`,
    ];
  });
  downloadExcelWorkbook(
    `mpee-kitchenette-materials-list-${new Date().toISOString().slice(0, 10)}.xlsx`,
    [{ name: 'Materials List', headers, rows, currencyCols: [3] }]
  );
}

export function exportBomExcel(bomItems: BomItem[]): void {
  const headers = [
    'FG_Code',
    'FG_Description',
    'RM_Code',
    'RM_Description',
    'Qty',
    'UOM',
  ];
  const rows = bomItems.map((b) => [
    b.fgCode,
    b.fgDescription,
    b.rmCode,
    b.rmDescription,
    Number(b.qtyPerUnit.toFixed(4)),
    b.uom,
  ]);
  downloadExcelWorkbook(
    `mpee-kitchenette-bill-of-materials-${new Date().toISOString().slice(0, 10)}.xlsx`,
    [{ name: 'Bill of Materials', headers, rows }]
  );
}

export interface Mb51ExportFilterMeta {
  locations?: string[];
  movementCodes?: string[];
  materialCodes?: string[];
  dateMode?: 'range' | 'multiple';
  dateFrom?: string;
  dateTo?: string;
  specificDates?: string[];
  searchQuery?: string;
}

export function exportTransactionsExcel(
  transactions: Transaction[],
  filterMeta?: Mb51ExportFilterMeta
): void {
  const today = new Date().toISOString().slice(0, 10);
  const hasFilters = Boolean(
    filterMeta &&
      ((filterMeta.locations && filterMeta.locations.length > 0) ||
        (filterMeta.movementCodes && filterMeta.movementCodes.length > 0) ||
        (filterMeta.materialCodes && filterMeta.materialCodes.length > 0) ||
        filterMeta.dateFrom ||
        filterMeta.dateTo ||
        (filterMeta.specificDates && filterMeta.specificDates.length > 0) ||
        (filterMeta.searchQuery && filterMeta.searchQuery.trim()))
  );

  const sheets: ExcelSheetInput[] = [buildTransactionsSheet(transactions)];

  if (hasFilters && filterMeta) {
    const summaryRows: Array<Array<string | number>> = [
      ['Exported At', formatTimestamp(new Date().toISOString())],
      ['Matching Rows Exported', transactions.length],
      [
        'Locations Selected',
        filterMeta.locations && filterMeta.locations.length > 0
          ? filterMeta.locations.join(', ')
          : 'ALL (MPKS, MPKP, MPKW)',
      ],
      [
        'SAP Movement Types',
        filterMeta.movementCodes && filterMeta.movementCodes.length > 0
          ? filterMeta.movementCodes.join(', ')
          : 'ALL Movement Types',
      ],
      [
        'Material Codes',
        filterMeta.materialCodes && filterMeta.materialCodes.length > 0
          ? filterMeta.materialCodes.join(', ')
          : 'ALL Material Codes',
      ],
      [
        'Date Selection',
        filterMeta.dateMode === 'multiple'
          ? filterMeta.specificDates && filterMeta.specificDates.length > 0
            ? `Custom Dates (${filterMeta.specificDates.join(', ')})`
            : 'ALL Dates'
          : filterMeta.dateFrom || filterMeta.dateTo
            ? `${filterMeta.dateFrom || 'Start'} to ${filterMeta.dateTo || 'Latest'}`
            : 'ALL Dates',
      ],
      ['Search Query', filterMeta.searchQuery?.trim() || '—'],
    ];
    sheets.push({
      name: 'MB51 Filter Summary',
      headers: ['Filter Criterion', 'Applied Value'],
      rows: summaryRows,
    });
  }

  downloadExcelWorkbook(
    hasFilters
      ? `mpee-kitchenette-mb51-filtered-${today}.xlsx`
      : `mpee-kitchenette-mb51-audit-ledger-${today}.xlsx`,
    sheets
  );
}

export function exportFullStoreWorkbookExcel(
  materials: RawMaterial[],
  transactions: Transaction[]
): void {
  downloadExcelWorkbook(
    `mpee-kitchenette-store-workbook-${new Date().toISOString().slice(0, 10)}.xlsx`,
    [buildMaterialsSheet(materials, true), buildTransactionsSheet(transactions)]
  );
}

export type CooisExportCategory = 'chain' | 'planned' | 'production' | 'fg_done' | 'sales' | 'all';

export interface CooisExportOptions {
  category?: CooisExportCategory;
  filteredSoIds?: Set<string>;
  filteredPlanIds?: Set<string>;
  filteredProdIds?: Set<string>;
  filteredConfIds?: Set<string>;
}

export function exportCooisExcel(
  salesOrders: SalesOrder[],
  plannedOrders: PlannedOrder[],
  productionOrders: ProductionOrder[],
  fgConfirmations: FgConfirmation[],
  options?: CooisExportOptions
): void {
  const category: CooisExportCategory = options?.category || 'all';
  const today = new Date().toISOString().slice(0, 10);

  const visibleSos = options?.filteredSoIds
    ? salesOrders.filter((s) => options.filteredSoIds!.has(s.id))
    : salesOrders;
  const visiblePlans = options?.filteredPlanIds
    ? plannedOrders.filter((p) => options.filteredPlanIds!.has(p.id))
    : plannedOrders;
  const visibleProds = options?.filteredProdIds
    ? productionOrders.filter((p) => options.filteredProdIds!.has(p.id))
    : productionOrders;
  const visibleConfs = options?.filteredConfIds
    ? fgConfirmations.filter((c) => options.filteredConfIds!.has(c.id))
    : fgConfirmations;

  const fullChainSheet: ExcelSheetInput = {
    name: 'Full Chain',
    headers: [
      'Sales Order',
      'Item',
      'Customer',
      'FG SKU',
      'Description',
      'Plan Order(s)',
      'Prod Order(s)',
      'Delivery Date',
      'SO Qty',
      'Issued Qty',
      'Plan Pending',
      'FG Done',
      'Scrap',
      'FG Pending',
      'Status',
    ],
    rows: visibleSos.map((so) => {
      const m = computeSalesOrderMetrics(so, plannedOrders, productionOrders, fgConfirmations);
      return [
        so.soNumber,
        so.itemNo,
        so.customer,
        so.sku,
        so.materialName,
        m.linkedPlanOrders.map((p) => p.planOrderNumber).join(', ') || '-',
        m.linkedProdOrders.map((p) => p.prodOrderNumber).join(', ') || '-',
        so.deliveryDate,
        so.orderedQty,
        m.releasedQty,
        m.pendingPlanReleaseQty,
        m.fgCompletedQty,
        m.fgScrapQty,
        m.pendingFgQty,
        m.status,
      ];
    }),
  };

  const planSheet: ExcelSheetInput = {
    name: 'MD04 Plan',
    headers: [
      'Plan Order #',
      'Linked SO #',
      'Customer',
      'FG SKU',
      'Description',
      'SO Delivery Date',
      'Planned Date',
      'Planned Qty',
      'Issued to Prod',
      'Pending Release',
      'FG Done',
      'Scrap',
      'FG Pending',
      'Status',
    ],
    rows: visiblePlans.map((po) => {
      const m = computePlannedOrderMetrics(po, productionOrders, fgConfirmations);
      return [
        po.planOrderNumber,
        po.soNumber || 'MTS (Manual)',
        po.customer || 'Internal Stock',
        po.sku,
        po.materialName,
        po.soDeliveryDate || '-',
        po.plannedDate,
        po.plannedQty,
        m.releasedQty,
        m.pendingReleaseQty,
        m.fgCompletedQty,
        m.fgScrapQty,
        m.fgPendingQty,
        m.status,
      ];
    }),
  };

  const prodSheet: ExcelSheetInput = {
    name: 'Prod Orders',
    headers: [
      'Prod Order #',
      'Plan Order #',
      'Sales Order #',
      'Customer',
      'FG SKU',
      'Description',
      'Release Date',
      'Due Date',
      'Line',
      'Issued Qty',
      'FG Done',
      'Scrap Qty',
      'Pending Qty',
      'Status',
    ],
    rows: visibleProds.map((prod) => {
      const m = computeProductionOrderMetrics(prod, fgConfirmations);
      return [
        prod.prodOrderNumber,
        prod.planOrderNumber,
        prod.soNumber || 'MTS',
        prod.customer || 'Internal Stock',
        prod.sku,
        prod.materialName,
        prod.releaseDate,
        prod.dueDate,
        prod.productionLine || '-',
        prod.orderQty,
        m.completedQty,
        m.scrapQty,
        m.pendingQty,
        m.status,
      ];
    }),
  };

  const fgDoneSheet: ExcelSheetInput = {
    name: 'FG Done Log (CO11N)',
    headers: [
      'Confirmation #',
      'Entry Date',
      'Shift',
      'Prod Order #',
      'Plan Order #',
      'Sales Order #',
      'Customer',
      'FG SKU',
      'Description',
      'Batch / Lot #',
      'FG Done',
      'Scrap',
      'Unit',
      'Operator',
      'Line',
      'Remarks',
    ],
    rows: visibleConfs.map((c) => [
      c.confirmationNumber,
      c.entryDate,
      c.shift || '-',
      c.prodOrderNumber,
      c.planOrderNumber,
      c.soNumber || 'MTS',
      c.customer || 'Internal Stock',
      c.sku,
      c.materialName,
      c.batchOrLot || '-',
      c.yieldQty,
      c.scrapQty || 0,
      c.unit,
      c.operatorName,
      c.productionLine || '-',
      c.remarks || '-',
    ]),
  };

  const soSheet: ExcelSheetInput = {
    name: 'SO Fulfillment (VA05)',
    headers: [
      'SO Number',
      'Item',
      'Customer',
      'Customer PO Ref',
      'FG SKU',
      'Description',
      'Order Date',
      'Delivery Date',
      'Ordered Qty',
      'Planned Qty',
      'Released Qty',
      'FG Completed',
      'SO Pending',
      'Status',
    ],
    rows: visibleSos.map((so) => {
      const m = computeSalesOrderMetrics(so, plannedOrders, productionOrders, fgConfirmations);
      return [
        so.soNumber,
        so.itemNo,
        so.customer,
        so.customerPoRef,
        so.sku,
        so.materialName,
        so.orderDate,
        so.deliveryDate,
        so.orderedQty,
        m.plannedQty,
        m.releasedQty,
        m.fgCompletedQty,
        m.pendingFgQty,
        m.status,
      ];
    }),
  };

  switch (category) {
    case 'chain':
      downloadExcelWorkbook(`mpee-kitchenette-coois-full-chain-${today}.xlsx`, [fullChainSheet]);
      return;
    case 'planned':
      downloadExcelWorkbook(`mpee-kitchenette-coois-md04-plan-${today}.xlsx`, [planSheet]);
      return;
    case 'production':
      downloadExcelWorkbook(`mpee-kitchenette-coois-prod-orders-${today}.xlsx`, [prodSheet]);
      return;
    case 'fg_done':
      downloadExcelWorkbook(`mpee-kitchenette-coois-fg-done-co11n-${today}.xlsx`, [fgDoneSheet]);
      return;
    case 'sales':
      downloadExcelWorkbook(`mpee-kitchenette-coois-so-fulfillment-${today}.xlsx`, [soSheet]);
      return;
    default:
      downloadExcelWorkbook(`mpee-kitchenette-coois-all-categories-${today}.xlsx`, [
        fullChainSheet,
        planSheet,
        prodSheet,
        fgDoneSheet,
        soSheet,
      ]);
  }
}
