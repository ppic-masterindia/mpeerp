export type Role =
  | 'admin'
  | 'planning'
  | 'store'
  | 'quality'
  | 'production'
  | 'warehouse'
  | 'viewer';

export type FactoryLocationCode = 'MPKS' | 'MPKP' | 'MPKW';

export type SubLocationCode = 'UNRESTRICTED' | 'QUAL_INS' | 'BLOC_LOC' | 'RETURN' | 'RESERVE';

export type MaterialCategory = 'RM' | 'FG';

export type UnitType = 'Kg' | 'Pcs' | 'Nos' | 'Sets';

export type TransactionType =
  | 'INWARD'
  | 'QUALITY_APPROVAL'
  | 'OUTWARD'
  | 'STORE_MOVEMENT'
  | 'SUPPLIER_RETURN'
  | 'FG_MOVEMENT'
  | 'WAREHOUSE_MOVEMENT'
  | 'SCRAP'
  | 'OVERRIDE';

export type SapMovementCode =
  | '101'
  | '122'
  | '131'
  | '261'
  | '262'
  | '263'
  | '311'
  | '321'
  | '343'
  | '344'
  | '350'
  | '551'
  | '561'
  | '601'
  | '651'
  | '701'
  | '702'
  | 'MR21';

export type AppTab =
  | 'inventory'
  | 'sales_orders'
  | 'planned_orders'
  | 'fg_entry'
  | 'order_monitor'
  | 'bom'
  | 'planning_po'
  | 'po_tracker'
  | 'store_movement'
  | 'ledger'
  | 'valuation'
  | 'users'
  | 'notifications'
  | 'settings'
  | 'materials_list';

export type ShiftCode = 'Shift A' | 'Shift B' | 'Shift C' | '';

export interface PositionPreset {
  id: string;
  position: string;
  role: Role;
  department: string;
  accessSummary: string;
}

export interface UserAccount {
  id: string;
  username: string;
  name: string;
  employeeCode: string;
  position: string;
  role: Role;
  roles?: Role[];
  department: string;
  isActive: boolean;
  createdAt: string;
}

export interface UserProfile {
  id: string;
  role: Role;
  name: string;
  title: string;
  employeeCode: string;
  department: string;
  permissionsSummary: string[];
  restrictionsSummary: string[];
}

export interface WarehouseReservation {
  id: string;
  customer: string;
  qty: number;
  soNumber?: string;
  remarks?: string;
  reservedBy: string;
  reservedAt: string;
  updatedBy?: string;
  updatedAt?: string;
}

export interface RawMaterial {
  id: string;
  sku: string;
  name: string;
  grade: string;
  materialCategory?: MaterialCategory;
  // MPKS (Store) balances
  currentStock: number; // MPKS / UNRESTRICTED
  qualityInspectionQty: number; // MPKS / QUAL INS (Newly Inwarded Material)
  blocLocQty: number; // MPKS / BLOC LOC (Rejected Material)
  // MPKP (Production) balances
  mpkpUnrestrictedQty?: number; // MPKP / UNRESTRICTED (Current Stock)
  mpkpQualInsQty?: number; // MPKP / QUAL INS (ONLY FOR FG)
  mpkpBlocLocQty?: number; // MPKP / BLOC LOC
  // MPKW (Warehouse) balances
  mpkwUnrestrictedQty?: number; // MPKW / UNRESTRICTED (Current Stock)
  mpkwReserveQty?: number; // MPKW / RESERVE (Reserved FG Stock for specific Customers)
  mpkwReservations?: WarehouseReservation[]; // Party-wise breakdown of MPKW / RESERVE qty
  mpkwBlocLocQty?: number; // MPKW / BLOC LOC
  mpkwReturnQty?: number; // MPKW / RETURN (Return from the Customer)
  unit: UnitType;
  minReorderLevel?: number;
  binLocation: string;
  unitPrice: number;
  lastPoPrice?: number;
  lastPoNumber?: string;
  lastPoDate?: string;
  lastPoSupplier?: string;
  hsnCode?: string;
  gstRate?: number;
  lastUpdatedBy: string;
  lastUpdatedAt: string;
}

export interface PurchaseOrderLine {
  materialId: string;
  sku: string;
  materialName: string;
  unit: UnitType;
  orderedQty: number;
  receivedQty: number;
  unitPrice: number;
  dueDate?: string;
  hsnCode?: string;
  discountPercent?: number;
  gstRate?: number;
  taxableAmount?: number;
  cgstRate?: number;
  cgstAmount?: number;
  sgstRate?: number;
  sgstAmount?: number;
  igstRate?: number;
  igstAmount?: number;
  totalTaxAmount?: number;
  grandTotal?: number;
  shortClosedFromQty?: number;
}

export interface PoDeliveryScheduleLine {
  id: string;
  itemCode: string;
  itemName: string;
  deliveryDate: string;
  scheduledQty: number;
  unit?: UnitType;
}

export interface SupplierProfile {
  id: string;
  supplierName: string;
  addressName: string;
  address: string;
  phone: string;
  gstin: string;
  gstCategory: GstCategory;
  stateNameAndCode: string;
  updatedAt: string;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  referenceNo?: string;
  supplier: string;
  orderDate: string;
  expectedDate: string;
  status: 'OPEN' | 'PARTIAL' | 'RECEIVED';
  approvalStatus?: 'PENDING_ADMIN' | 'APPROVED';
  approvedBy?: string;
  approvedAt?: string;
  paymentTerms?: string;
  dispatchedThrough?: string;
  destination?: string;
  termsOfDelivery?: string;
  taxTemplate?: GstTaxTemplate;
  discountPercent?: number;
  discountAmount?: number;
  taxableTotal?: number;
  totalCgst?: number;
  totalSgst?: number;
  totalIgst?: number;
  totalTaxAmount?: number;
  grandTotal?: number;
  roundingAdjustment?: number;
  roundedTotal?: number;
  amountInWords?: string;
  supplierAddressName?: string;
  supplierAddress?: string;
  supplierPhone?: string;
  supplierGstin?: string;
  supplierGstCategory?: GstCategory;
  supplierState?: string;
  companyName?: string;
  companyAddressName?: string;
  companyAddress?: string;
  companyPhone?: string;
  companyEmail?: string;
  companyGstin?: string;
  companyState?: string;
  companyCin?: string;
  companyPan?: string;
  deliverySchedule?: PoDeliveryScheduleLine[];
  remarks: string;
  createdBy: string;
  createdAt: string;
  updatedBy?: string;
  updatedAt?: string;
  shortClosedBy?: string;
  shortClosedAt?: string;
  shortCloseNote?: string;
  items: PurchaseOrderLine[];
}

export interface Transaction {
  id: string;
  timestamp: string;
  type: TransactionType;
  movementCode?: SapMovementCode;
  factoryLocation?: FactoryLocationCode;
  fromLocation?: string;
  toLocation?: string;
  materialId: string;
  sku: string;
  materialName: string;
  quantity: number;
  unit: UnitType;
  previousStock: number;
  resultingStock: number;
  qiPrevious?: number;
  qiResulting?: number;
  blocLocPrevious?: number;
  blocLocResulting?: number;
  previousUnitPrice?: number;
  unitPrice?: number;
  reference: string;
  counterparty: string;
  batchOrLot: string;
  poId?: string;
  poNumber?: string;
  poUnitPrice?: number;
  remarks: string;
  operatorName: string;
  operatorRole: Role;
}

export type AdminNotificationType =
  | 'PASSWORD_CHANGED'
  | 'PO_PRICE_MISMATCH'
  | 'PO_QTY_MISMATCH'
  | 'WITHOUT_PO_INWARD'
  | 'PO_PENDING_APPROVAL';

export interface AdminNotification {
  id: string;
  type: AdminNotificationType;
  severity?: 'info' | 'warning' | 'critical';
  title?: string;
  detail?: string;
  userId: string;
  userName: string;
  employeeCode: string;
  username: string;
  userRole: Role;
  userPosition: string;
  poId?: string;
  poNumber?: string;
  invoiceRef?: string;
  supplier?: string;
  materialId?: string;
  sku?: string;
  materialName?: string;
  unit?: UnitType;
  poUnitPrice?: number;
  invoiceUnitPrice?: number;
  priceDiff?: number;
  poOrderedQty?: number;
  poPendingQty?: number;
  inwardQty?: number;
  qtyDiff?: number;
  valueImpact?: number;
  remarks?: string;
  timestamp: string;
  read: boolean;
}

export type GstCategory =
  | 'Registered Regular'
  | 'Registered Composition'
  | 'Unregistered'
  | 'SEZ'
  | 'Overseas'
  | 'Deemed Export';

export type GstTaxTemplate = 'IN_STATE' | 'OUT_STATE' | 'ZERO_RATED';

export interface CustomerProfile {
  id: string;
  customerName: string;
  billingAddressName: string;
  billingAddress: string;
  billingGstin: string;
  gstCategory: GstCategory;
  placeOfSupply: string;
  shippingAddressName: string;
  shippingAddress: string;
  shippingGstin?: string;
  updatedAt: string;
}

export interface CompanyBillingAddress {
  companyName?: string;
  addressName: string;
  gstin: string;
  cin?: string;
  pan?: string;
  phone?: string;
  email?: string;
  address: string;
  stateCode: string;
}

export interface SalesOrder {
  id: string;
  soNumber: string;
  itemNo: string;
  customer: string;
  customerPoRef: string;
  orderType?: string;
  sourceWarehouse?: string;
  orderDate: string;
  deliveryDate: string;
  materialId: string;
  sku: string;
  materialName: string;
  unit: UnitType;
  orderedQty: number;
  unitPrice: number;
  hsnCode?: string;
  gstRate?: number;
  taxTemplate?: GstTaxTemplate;
  discountPercent?: number;
  discountAmount?: number;
  taxableAmount?: number;
  cgstRate?: number;
  cgstAmount?: number;
  sgstRate?: number;
  sgstAmount?: number;
  igstRate?: number;
  igstAmount?: number;
  totalTaxAmount?: number;
  grandTotal?: number;
  roundingAdjustment?: number;
  roundedTotal?: number;
  amountInWords?: string;
  billingAddressName?: string;
  billingAddress?: string;
  billingGstin?: string;
  gstCategory?: GstCategory;
  placeOfSupply?: string;
  shippingAddressName?: string;
  shippingAddress?: string;
  shippingGstin?: string;
  companyAddressName?: string;
  companyGstin?: string;
  companyAddress?: string;
  remarks: string;
  customBom?: OrderBomItem[];
  createdBy: string;
  createdAt: string;
}

export interface PlannedOrder {
  id: string;
  planOrderNumber: string;
  salesOrderId?: string;
  soNumber?: string;
  customer?: string;
  soDeliveryDate?: string;
  materialId: string;
  sku: string;
  materialName: string;
  unit: UnitType;
  plannedQty: number;
  plannedDate: string;
  remarks: string;
  customBom?: OrderBomItem[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductionOrder {
  id: string;
  prodOrderNumber: string;
  plannedOrderId: string;
  planOrderNumber: string;
  salesOrderId?: string;
  soNumber?: string;
  customer?: string;
  materialId: string;
  sku: string;
  materialName: string;
  unit: UnitType;
  orderQty: number;
  releaseDate: string;
  dueDate: string;
  productionLine: string;
  remarks: string;
  customBom?: OrderBomItem[];
  releasedBy: string;
  createdAt: string;
}

export interface OrderBomItem {
  id: string;
  rmMaterialId: string;
  rmCode: string;
  rmDescription: string;
  qtyPerUnit: number;
  uom: UnitType;
}

export interface BomItem {
  id: string;
  fgMaterialId: string;
  fgCode: string;
  fgDescription: string;
  rmMaterialId: string;
  rmCode: string;
  rmDescription: string;
  qtyPerUnit: number;
  uom: UnitType;
  updatedBy: string;
  updatedAt: string;
}

export interface BomConsumptionLine {
  materialId: string;
  sku: string;
  materialName: string;
  requiredQty: number;
  unit: UnitType;
}

export interface FgConfirmation {
  id: string;
  confirmationNumber: string;
  productionOrderId: string;
  prodOrderNumber: string;
  plannedOrderId: string;
  planOrderNumber: string;
  salesOrderId?: string;
  soNumber?: string;
  customer?: string;
  materialId: string;
  sku: string;
  materialName: string;
  unit: UnitType;
  yieldQty: number;
  scrapQty: number;
  entryDate: string;
  shift: ShiftCode;
  productionLine: string;
  batchOrLot: string;
  remarks: string;
  operatorName: string;
  timestamp: string;
  bomConsumption?: BomConsumptionLine[];
}

export interface PersistedStoreState {
  materials: RawMaterial[];
  transactions: Transaction[];
  users: UserAccount[];
  notifications: AdminNotification[];
  purchaseOrders: PurchaseOrder[];
  salesOrders: SalesOrder[];
  plannedOrders: PlannedOrder[];
  productionOrders: ProductionOrder[];
  fgConfirmations: FgConfirmation[];
  customerProfiles: CustomerProfile[];
  supplierProfiles: SupplierProfile[];
  bomItems: BomItem[];
  activeRole: Role | null;
  activeUserId: string | null;
  skipDemoSeed?: boolean;
  poRetentionMonths?: number;
  poAutoDeleteEnabled?: boolean;
  lastPoCleanupAt?: string;
  lastPoCleanupCount?: number;
}

export interface ToastMessage {
  id: string;
  kind: 'success' | 'error' | 'warning' | 'info';
  title: string;
  detail?: string;
}
