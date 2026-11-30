import {
  BomItem,
  CustomerProfile,
  FgConfirmation,
  PlannedOrder,
  PositionPreset,
  ProductionOrder,
  PurchaseOrder,
  RawMaterial,
  Role,
  SalesOrder,
  SupplierProfile,
  Transaction,
  UserAccount,
  UserProfile,
} from '../types/inventory';

export const ROLE_META: Record<
  Role,
  {
    shortLabel: string;
    deptLabel: string;
    badgeTextClass: string;
    buttonClass: string;
  }
> = {
  admin: {
    shortLabel: 'Admin',
    deptLabel: 'Plant Admin',
    badgeTextClass: 'text-slate-900',
    buttonClass: 'bg-slate-900 hover:bg-slate-800',
  },
  planning: {
    shortLabel: 'Planning',
    deptLabel: 'Planning & MRP',
    badgeTextClass: 'text-indigo-700',
    buttonClass: 'bg-indigo-700 hover:bg-indigo-800',
  },
  store: {
    shortLabel: 'Store',
    deptLabel: 'Store',
    badgeTextClass: 'text-red-700',
    buttonClass: 'bg-red-700 hover:bg-red-800',
  },
  quality: {
    shortLabel: 'Quality',
    deptLabel: 'Quality',
    badgeTextClass: 'text-teal-700',
    buttonClass: 'bg-teal-700 hover:bg-teal-800',
  },
  production: {
    shortLabel: 'Production',
    deptLabel: 'Production',
    badgeTextClass: 'text-amber-800',
    buttonClass: 'bg-amber-700 hover:bg-amber-800',
  },
  warehouse: {
    shortLabel: 'Warehouse',
    deptLabel: 'Warehouse',
    badgeTextClass: 'text-purple-700',
    buttonClass: 'bg-purple-700 hover:bg-purple-800',
  },
  viewer: {
    shortLabel: 'Viewer',
    deptLabel: 'Accounts / Audit',
    badgeTextClass: 'text-slate-600',
    buttonClass: 'bg-slate-600 hover:bg-slate-700',
  },
};

export const POSITION_PRESETS: PositionPreset[] = [
  { id: 'position-admin', position: 'Administrator', role: 'admin', department: 'Administration', accessSummary: 'Manage ERP access and settings' },
  { id: 'position-planning', position: 'Planning Operator', role: 'planning', department: 'Planning', accessSummary: 'Manage planning and purchase orders' },
  { id: 'position-store', position: 'Store Operator', role: 'store', department: 'Store', accessSummary: 'Manage store movements and inventory' },
  { id: 'position-quality', position: 'Quality Operator', role: 'quality', department: 'Quality', accessSummary: 'Review quality inspections' },
  { id: 'position-production', position: 'Production Operator', role: 'production', department: 'Production', accessSummary: 'Record production activity' },
  { id: 'position-warehouse', position: 'Warehouse Operator', role: 'warehouse', department: 'Warehouse', accessSummary: 'Manage warehouse movements' },
  { id: 'position-viewer', position: 'Read-Only User', role: 'viewer', department: 'Audit', accessSummary: 'Review ERP records' },
];

export const INITIAL_USERS: UserAccount[] = [];

export const USER_PROFILES: Record<Role, UserProfile> = {
  admin: {
    id: 'profile-admin',
    role: 'admin',
    name: 'Administrator',
    title: 'Administrator',
    employeeCode: 'DEMO-ADMIN',
    department: 'Administration',
    permissionsSummary: ['Manage ERP records, users, and settings'],
    restrictionsSummary: [],
  },
  planning: {
    id: 'profile-planning',
    role: 'planning',
    name: 'Planning User',
    title: 'Planning Operator',
    employeeCode: 'DEMO-PLAN',
    department: 'Planning',
    permissionsSummary: ['Manage planning and purchase orders'],
    restrictionsSummary: ['Access is limited to assigned planning tasks'],
  },
  store: {
    id: 'profile-store',
    role: 'store',
    name: 'Store User',
    title: 'Store Operator',
    employeeCode: 'DEMO-STORE',
    department: 'Store',
    permissionsSummary: ['Manage store inventory movements'],
    restrictionsSummary: ['Access is limited to assigned store tasks'],
  },
  quality: {
    id: 'profile-quality',
    role: 'quality',
    name: 'Quality User',
    title: 'Quality Operator',
    employeeCode: 'DEMO-QUALITY',
    department: 'Quality',
    permissionsSummary: ['Review quality inspections'],
    restrictionsSummary: ['Access is limited to assigned quality tasks'],
  },
  production: {
    id: 'profile-production',
    role: 'production',
    name: 'Production User',
    title: 'Production Operator',
    employeeCode: 'DEMO-PROD',
    department: 'Production',
    permissionsSummary: ['Record production activity'],
    restrictionsSummary: ['Access is limited to assigned production tasks'],
  },
  warehouse: {
    id: 'profile-warehouse',
    role: 'warehouse',
    name: 'Warehouse User',
    title: 'Warehouse Operator',
    employeeCode: 'DEMO-WAREHOUSE',
    department: 'Warehouse',
    permissionsSummary: ['Manage warehouse movements'],
    restrictionsSummary: ['Access is limited to assigned warehouse tasks'],
  },
  viewer: {
    id: 'profile-viewer',
    role: 'viewer',
    name: 'Read-Only User',
    title: 'Read-Only User',
    employeeCode: 'DEMO-VIEWER',
    department: 'Audit',
    permissionsSummary: ['Review ERP records'],
    restrictionsSummary: ['This role cannot make changes'],
  },
};

export const PRODUCTION_LINES = ['Line 01', 'Line 02', 'Line 03'];
export const APPROVED_SUPPLIERS: string[] = [];
export const APPROVED_CUSTOMERS: string[] = [];

export const INITIAL_MATERIALS: RawMaterial[] = [];
export const INITIAL_CUSTOMER_PROFILES: CustomerProfile[] = [];
export const INITIAL_SUPPLIER_PROFILES: SupplierProfile[] = [];
export const INITIAL_SALES_ORDERS: SalesOrder[] = [];
export const INITIAL_PLANNED_ORDERS: PlannedOrder[] = [];
export const INITIAL_PRODUCTION_ORDERS: ProductionOrder[] = [];
export const INITIAL_FG_CONFIRMATIONS: FgConfirmation[] = [];
export const INITIAL_PURCHASE_ORDERS: PurchaseOrder[] = [];
export const INITIAL_TRANSACTIONS: Transaction[] = [];
export const INITIAL_BOM_ITEMS: BomItem[] = [];
