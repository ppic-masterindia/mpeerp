import {
  FgConfirmation,
  PlannedOrder,
  ProductionOrder,
  SalesOrder,
} from '../types/inventory';

export type ProdOrderStatus = 'RELEASED' | 'PARTIAL' | 'COMPLETED';
export type PlanOrderStatus = 'OPEN' | 'PARTIAL_RELEASED' | 'FULLY_RELEASED' | 'COMPLETED';
export type SalesOrderStatus = 'OPEN' | 'PLANNED' | 'IN_PRODUCTION' | 'PARTIAL' | 'COMPLETED';

export interface ProductionOrderMetrics {
  completedQty: number;
  scrapQty: number;
  pendingQty: number;
  completionPct: number;
  entryCount: number;
  status: ProdOrderStatus;
  confirmations: FgConfirmation[];
}

export interface PlannedOrderMetrics {
  releasedQty: number;
  pendingReleaseQty: number;
  fgCompletedQty: number;
  fgScrapQty: number;
  fgPendingQty: number;
  releasePct: number;
  completionPct: number;
  linkedProdOrders: ProductionOrder[];
  status: PlanOrderStatus;
}

export interface SalesOrderMetrics {
  plannedQty: number;
  releasedQty: number;
  pendingPlanReleaseQty: number;
  fgCompletedQty: number;
  fgScrapQty: number;
  pendingFgQty: number;
  completionPct: number;
  linkedPlanOrders: PlannedOrder[];
  linkedProdOrders: ProductionOrder[];
  status: SalesOrderStatus;
}

function roundQty(val: number): number {
  return Number(val.toFixed(2));
}

export function computeProductionOrderMetrics(
  prodOrder: ProductionOrder,
  fgConfirmations: FgConfirmation[]
): ProductionOrderMetrics {
  const confirmations = fgConfirmations.filter(
    (c) => c.productionOrderId === prodOrder.id
  );
  const completedQty = roundQty(
    confirmations.reduce((sum, c) => sum + (c.yieldQty || 0), 0)
  );
  const scrapQty = roundQty(
    confirmations.reduce((sum, c) => sum + (c.scrapQty || 0), 0)
  );
  const pendingQty = roundQty(Math.max(0, prodOrder.orderQty - completedQty));
  const completionPct =
    prodOrder.orderQty > 0
      ? Math.min(100, Math.round((completedQty / prodOrder.orderQty) * 100))
      : 0;

  let status: ProdOrderStatus = 'RELEASED';
  if (completedQty >= prodOrder.orderQty && prodOrder.orderQty > 0) {
    status = 'COMPLETED';
  } else if (completedQty > 0) {
    status = 'PARTIAL';
  }

  return {
    completedQty,
    scrapQty,
    pendingQty,
    completionPct,
    entryCount: confirmations.length,
    status,
    confirmations,
  };
}

export function computePlannedOrderMetrics(
  planOrder: PlannedOrder,
  productionOrders: ProductionOrder[],
  fgConfirmations: FgConfirmation[]
): PlannedOrderMetrics {
  const linkedProdOrders = productionOrders.filter(
    (po) => po.plannedOrderId === planOrder.id
  );
  const prodIds = new Set(linkedProdOrders.map((po) => po.id));
  const linkedConfirmations = fgConfirmations.filter((c) =>
    prodIds.has(c.productionOrderId)
  );

  const releasedQty = roundQty(
    linkedProdOrders.reduce((sum, po) => sum + (po.orderQty || 0), 0)
  );
  const pendingReleaseQty = roundQty(Math.max(0, planOrder.plannedQty - releasedQty));
  const fgCompletedQty = roundQty(
    linkedConfirmations.reduce((sum, c) => sum + (c.yieldQty || 0), 0)
  );
  const fgScrapQty = roundQty(
    linkedConfirmations.reduce((sum, c) => sum + (c.scrapQty || 0), 0)
  );
  const fgPendingQty = roundQty(Math.max(0, planOrder.plannedQty - fgCompletedQty));

  const releasePct =
    planOrder.plannedQty > 0
      ? Math.min(100, Math.round((releasedQty / planOrder.plannedQty) * 100))
      : 0;
  const completionPct =
    planOrder.plannedQty > 0
      ? Math.min(100, Math.round((fgCompletedQty / planOrder.plannedQty) * 100))
      : 0;

  let status: PlanOrderStatus = 'OPEN';
  if (fgCompletedQty >= planOrder.plannedQty && planOrder.plannedQty > 0) {
    status = 'COMPLETED';
  } else if (releasedQty >= planOrder.plannedQty && planOrder.plannedQty > 0) {
    status = 'FULLY_RELEASED';
  } else if (releasedQty > 0) {
    status = 'PARTIAL_RELEASED';
  }

  return {
    releasedQty,
    pendingReleaseQty,
    fgCompletedQty,
    fgScrapQty,
    fgPendingQty,
    releasePct,
    completionPct,
    linkedProdOrders,
    status,
  };
}

export function computeSalesOrderMetrics(
  salesOrder: SalesOrder,
  plannedOrders: PlannedOrder[],
  productionOrders: ProductionOrder[],
  fgConfirmations: FgConfirmation[]
): SalesOrderMetrics {
  const linkedPlanOrders = plannedOrders.filter(
    (p) => p.salesOrderId === salesOrder.id
  );
  const planIds = new Set(linkedPlanOrders.map((p) => p.id));

  const linkedProdOrders = productionOrders.filter(
    (po) => po.salesOrderId === salesOrder.id || planIds.has(po.plannedOrderId)
  );
  const prodIds = new Set(linkedProdOrders.map((po) => po.id));

  const linkedConfirmations = fgConfirmations.filter(
    (c) => c.salesOrderId === salesOrder.id || prodIds.has(c.productionOrderId)
  );

  const plannedQty = roundQty(
    linkedPlanOrders.reduce((sum, p) => sum + (p.plannedQty || 0), 0)
  );
  const releasedQty = roundQty(
    linkedProdOrders.reduce((sum, po) => sum + (po.orderQty || 0), 0)
  );
  const pendingPlanReleaseQty = roundQty(Math.max(0, plannedQty - releasedQty));
  const fgCompletedQty = roundQty(
    linkedConfirmations.reduce((sum, c) => sum + (c.yieldQty || 0), 0)
  );
  const fgScrapQty = roundQty(
    linkedConfirmations.reduce((sum, c) => sum + (c.scrapQty || 0), 0)
  );
  const pendingFgQty = roundQty(Math.max(0, salesOrder.orderedQty - fgCompletedQty));
  const completionPct =
    salesOrder.orderedQty > 0
      ? Math.min(100, Math.round((fgCompletedQty / salesOrder.orderedQty) * 100))
      : 0;

  let status: SalesOrderStatus = 'OPEN';
  if (fgCompletedQty >= salesOrder.orderedQty && salesOrder.orderedQty > 0) {
    status = 'COMPLETED';
  } else if (fgCompletedQty > 0) {
    status = 'PARTIAL';
  } else if (releasedQty > 0) {
    status = 'IN_PRODUCTION';
  } else if (plannedQty > 0) {
    status = 'PLANNED';
  }

  return {
    plannedQty,
    releasedQty,
    pendingPlanReleaseQty,
    fgCompletedQty,
    fgScrapQty,
    pendingFgQty,
    completionPct,
    linkedPlanOrders,
    linkedProdOrders,
    status,
  };
}

export function suggestPlanDateFromDelivery(deliveryDate: string, leadDays = 3): string {
  if (!deliveryDate) return new Date().toISOString().slice(0, 10);
  const parsed = new Date(`${deliveryDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return deliveryDate;
  parsed.setDate(parsed.getDate() - leadDays);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const finalDate = parsed < today ? today : parsed;
  return finalDate.toISOString().slice(0, 10);
}

export function isDateOverdue(dateStr: string, isCompleted: boolean): boolean {
  if (isCompleted || !dateStr) return false;
  const todayStr = new Date().toISOString().slice(0, 10);
  return dateStr < todayStr;
}
