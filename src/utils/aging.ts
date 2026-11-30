import {
  FactoryLocationCode,
  RawMaterial,
  SalesOrder,
  Transaction,
  UnitType,
} from '../types/inventory';
import {
  FACTORY_LOCATIONS,
  getLocationQty,
  hasAnyStockAtLocation,
  isFinishedGood,
} from './locations';
import { buildLatestFgSalesPriceMap, getEffectiveUnitPrice } from './valuation';

export type AgingBucket = '0_30' | '31_60' | '61_90' | '90_PLUS';

export interface AgingBucketMeta {
  id: AgingBucket;
  label: string;
  shortLabel: string;
  statusText: string;
  minDays: number;
  maxDays: number | null;
}

export const AGING_BUCKETS: AgingBucketMeta[] = [
  {
    id: '0_30',
    label: '0–30 Days',
    shortLabel: '0–30d',
    statusText: 'Active',
    minDays: 0,
    maxDays: 30,
  },
  {
    id: '31_60',
    label: '31–60 Days',
    shortLabel: '31–60d',
    statusText: 'Slow Moving',
    minDays: 31,
    maxDays: 60,
  },
  {
    id: '61_90',
    label: '61–90 Days',
    shortLabel: '61–90d',
    statusText: 'Aging',
    minDays: 61,
    maxDays: 90,
  },
  {
    id: '90_PLUS',
    label: '90+ Days',
    shortLabel: '90+d',
    statusText: 'Non-Moving',
    minDays: 91,
    maxDays: null,
  },
];

export const AGING_BUCKET_META: Record<AgingBucket, AgingBucketMeta> = {
  '0_30': AGING_BUCKETS[0],
  '31_60': AGING_BUCKETS[1],
  '61_90': AGING_BUCKETS[2],
  '90_PLUS': AGING_BUCKETS[3],
};

export interface LocationAgingInfo {
  materialId: string;
  location: FactoryLocationCode;
  lastMovedAt: string;
  lastMovementCode?: string;
  daysIdle: number;
  bucket: AgingBucket;
  bucketLabel: string;
  statusText: string;
  source: 'LOCATION_TXN' | 'ANY_TXN' | 'MASTER_UPDATED';
}

export interface LocationAgingRow {
  rowKey: string;
  materialId: string;
  sku: string;
  name: string;
  category: 'RM' | 'FG';
  isFg: boolean;
  location: FactoryLocationCode;
  locationDepartment: string;
  unit: UnitType;
  unrestrictedQty: number;
  qualInsQty: number;
  reserveQty: number;
  blocLocQty: number;
  returnQty: number;
  totalQty: number;
  unitPrice: number;
  stockValue: number;
  lastMovedAt: string;
  lastMovementCode?: string;
  daysIdle: number;
  bucket: AgingBucket;
  bucketLabel: string;
  statusText: string;
  source: 'LOCATION_TXN' | 'ANY_TXN' | 'MASTER_UPDATED';
}

const MS_PER_DAY = 86_400_000;
const ALL_LOCATIONS: FactoryLocationCode[] = ['MPKS', 'MPKP', 'MPKW'];

export function classifyAgingBucket(daysIdle: number): AgingBucket {
  if (daysIdle <= 30) return '0_30';
  if (daysIdle <= 60) return '31_60';
  if (daysIdle <= 90) return '61_90';
  return '90_PLUS';
}

export function formatAgingDaysText(daysIdle: number): string {
  if (daysIdle <= 0) return '0 days';
  return daysIdle === 1 ? '1 day' : `${daysIdle} days`;
}

export function formatAgingSummaryText(
  info: Pick<LocationAgingInfo, 'daysIdle' | 'statusText'>
): string {
  return `${formatAgingDaysText(info.daysIdle)} · ${info.statusText}`;
}

function parseTimestampMs(iso?: string): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function isPriceOnlyTransaction(txn: Transaction): boolean {
  if (txn.movementCode === 'MR21') return true;
  if (
    txn.type === 'OVERRIDE' &&
    txn.quantity === 0 &&
    txn.previousStock === txn.resultingStock &&
    typeof txn.unitPrice === 'number' &&
    typeof txn.previousUnitPrice === 'number' &&
    txn.unitPrice !== txn.previousUnitPrice
  ) {
    return true;
  }
  return false;
}

function extractTouchedLocations(txn: Transaction): FactoryLocationCode[] {
  const touched = new Set<FactoryLocationCode>();
  if (txn.factoryLocation && ALL_LOCATIONS.includes(txn.factoryLocation)) {
    touched.add(txn.factoryLocation);
  }
  const fromUpper = (txn.fromLocation || '').toUpperCase();
  const toUpper = (txn.toLocation || '').toUpperCase();
  for (let i = 0; i < ALL_LOCATIONS.length; i += 1) {
    const loc = ALL_LOCATIONS[i];
    if (fromUpper.includes(loc) || toUpper.includes(loc)) {
      touched.add(loc);
    }
  }
  if (touched.size === 0) {
    if (txn.type === 'WAREHOUSE_MOVEMENT') {
      touched.add('MPKW');
    } else if (txn.type === 'FG_MOVEMENT') {
      touched.add('MPKP');
    } else {
      touched.add('MPKS');
    }
  }
  return Array.from(touched);
}

interface MovementStamp {
  ms: number;
  iso: string;
  movementCode?: string;
}

function agingMapKey(materialId: string, location: FactoryLocationCode): string {
  return `${materialId}::${location}`;
}

export function getLocationTotalQty(
  mat: RawMaterial,
  location: FactoryLocationCode
): number {
  if (location === 'MPKS') {
    return (
      getLocationQty(mat, 'MPKS', 'UNRESTRICTED') +
      getLocationQty(mat, 'MPKS', 'QUAL_INS') +
      getLocationQty(mat, 'MPKS', 'BLOC_LOC')
    );
  }
  if (location === 'MPKP') {
    return (
      getLocationQty(mat, 'MPKP', 'UNRESTRICTED') +
      getLocationQty(mat, 'MPKP', 'QUAL_INS') +
      getLocationQty(mat, 'MPKP', 'BLOC_LOC')
    );
  }
  return (
    getLocationQty(mat, 'MPKW', 'UNRESTRICTED') +
    getLocationQty(mat, 'MPKW', 'RESERVE') +
    getLocationQty(mat, 'MPKW', 'BLOC_LOC') +
    getLocationQty(mat, 'MPKW', 'RETURN')
  );
}

/**
 * Computes the last physical movement timestamp and idle duration (days not moved)
 * independently for every (material, factoryLocation) pair across MPKS, MPKP, and MPKW.
 */
export function buildLocationAgingMap(
  materials: RawMaterial[],
  transactions: Transaction[] = [],
  nowMs: number = Date.now()
): Map<string, LocationAgingInfo> {
  const latestByMatLoc = new Map<string, MovementStamp>();
  const latestBySkuLoc = new Map<string, MovementStamp>();
  const latestByMatAny = new Map<string, MovementStamp>();
  const latestBySkuAny = new Map<string, MovementStamp>();

  for (let i = 0; i < transactions.length; i += 1) {
    const txn = transactions[i];
    if (isPriceOnlyTransaction(txn)) continue;
    const ms = parseTimestampMs(txn.timestamp);
    if (ms === null) continue;

    const stamp: MovementStamp = {
      ms,
      iso: txn.timestamp,
      movementCode: txn.movementCode,
    };

    const skuUpper = (txn.sku || '').trim().toUpperCase();
    const touchedLocs = extractTouchedLocations(txn);

    if (txn.materialId) {
      const prevAny = latestByMatAny.get(txn.materialId);
      if (!prevAny || ms > prevAny.ms) {
        latestByMatAny.set(txn.materialId, stamp);
      }
      for (let j = 0; j < touchedLocs.length; j += 1) {
        const key = agingMapKey(txn.materialId, touchedLocs[j]);
        const prev = latestByMatLoc.get(key);
        if (!prev || ms > prev.ms) {
          latestByMatLoc.set(key, stamp);
        }
      }
    }

    if (skuUpper) {
      const prevSkuAny = latestBySkuAny.get(skuUpper);
      if (!prevSkuAny || ms > prevSkuAny.ms) {
        latestBySkuAny.set(skuUpper, stamp);
      }
      for (let j = 0; j < touchedLocs.length; j += 1) {
        const key = agingMapKey(skuUpper, touchedLocs[j]);
        const prev = latestBySkuLoc.get(key);
        if (!prev || ms > prev.ms) {
          latestBySkuLoc.set(key, stamp);
        }
      }
    }
  }

  const result = new Map<string, LocationAgingInfo>();

  for (let i = 0; i < materials.length; i += 1) {
    const mat = materials[i];
    const skuUpper = (mat.sku || '').trim().toUpperCase();
    const fallbackMs = parseTimestampMs(mat.lastUpdatedAt) ?? nowMs;
    const fallbackIso = mat.lastUpdatedAt || new Date(nowMs).toISOString();

    for (let j = 0; j < ALL_LOCATIONS.length; j += 1) {
      const loc = ALL_LOCATIONS[j];
      const locStamp =
        latestByMatLoc.get(agingMapKey(mat.id, loc)) ||
        (skuUpper ? latestBySkuLoc.get(agingMapKey(skuUpper, loc)) : undefined);
      const anyStamp =
        latestByMatAny.get(mat.id) || (skuUpper ? latestBySkuAny.get(skuUpper) : undefined);

      let chosenMs = fallbackMs;
      let chosenIso = fallbackIso;
      let chosenCode: string | undefined;
      let source: LocationAgingInfo['source'] = 'MASTER_UPDATED';

      if (locStamp) {
        chosenMs = locStamp.ms;
        chosenIso = locStamp.iso;
        chosenCode = locStamp.movementCode;
        source = 'LOCATION_TXN';
      } else if (anyStamp) {
        chosenMs = anyStamp.ms;
        chosenIso = anyStamp.iso;
        chosenCode = anyStamp.movementCode;
        source = 'ANY_TXN';
      }

      const daysIdle = Math.max(0, Math.floor((nowMs - chosenMs) / MS_PER_DAY));
      const bucket = classifyAgingBucket(daysIdle);
      const meta = AGING_BUCKET_META[bucket];

      result.set(agingMapKey(mat.id, loc), {
        materialId: mat.id,
        location: loc,
        lastMovedAt: chosenIso,
        lastMovementCode: chosenCode,
        daysIdle,
        bucket,
        bucketLabel: meta.label,
        statusText: meta.statusText,
        source,
      });
    }
  }

  return result;
}

export function getMaterialLocationAging(
  agingMap: Map<string, LocationAgingInfo>,
  material: RawMaterial,
  location: FactoryLocationCode,
  nowMs: number = Date.now()
): LocationAgingInfo {
  const existing = agingMap.get(agingMapKey(material.id, location));
  if (existing) return existing;

  const fallbackMs = parseTimestampMs(material.lastUpdatedAt) ?? nowMs;
  const daysIdle = Math.max(0, Math.floor((nowMs - fallbackMs) / MS_PER_DAY));
  const bucket = classifyAgingBucket(daysIdle);
  const meta = AGING_BUCKET_META[bucket];

  return {
    materialId: material.id,
    location,
    lastMovedAt: material.lastUpdatedAt || new Date(nowMs).toISOString(),
    daysIdle,
    bucket,
    bucketLabel: meta.label,
    statusText: meta.statusText,
    source: 'MASTER_UPDATED',
  };
}

/**
 * Produces one aging row per (material, location) across MPKS, MPKP, and MPKW
 * wherever stock > 0, sorted oldest-first (most days not moved) then highest value.
 */
export function buildAllLocationsAgingRows(
  materials: RawMaterial[],
  transactions: Transaction[] = [],
  salesOrders: SalesOrder[] = [],
  nowMs: number = Date.now()
): LocationAgingRow[] {
  const agingMap = buildLocationAgingMap(materials, transactions, nowMs);
  const fgSalesPriceMap = buildLatestFgSalesPriceMap(salesOrders);
  const rows: LocationAgingRow[] = [];

  for (let i = 0; i < materials.length; i += 1) {
    const mat = materials[i];
    const isFg = isFinishedGood(mat);
    const unitPrice = getEffectiveUnitPrice(mat, fgSalesPriceMap).unitPrice;

    for (let j = 0; j < ALL_LOCATIONS.length; j += 1) {
      const loc = ALL_LOCATIONS[j];
      if (!hasAnyStockAtLocation(mat, loc)) continue;

      const unrestrictedQty = getLocationQty(mat, loc, 'UNRESTRICTED');
      const qualInsQty = loc === 'MPKW' ? 0 : getLocationQty(mat, loc, 'QUAL_INS');
      const reserveQty = loc === 'MPKW' ? getLocationQty(mat, 'MPKW', 'RESERVE') : 0;
      const blocLocQty = getLocationQty(mat, loc, 'BLOC_LOC');
      const returnQty = loc === 'MPKW' ? getLocationQty(mat, 'MPKW', 'RETURN') : 0;
      const totalQty = unrestrictedQty + qualInsQty + reserveQty + blocLocQty + returnQty;
      if (totalQty <= 0) continue;

      const aging = getMaterialLocationAging(agingMap, mat, loc, nowMs);

      rows.push({
        rowKey: `${mat.id}__${loc}`,
        materialId: mat.id,
        sku: mat.sku,
        name: mat.name,
        category: isFg ? 'FG' : 'RM',
        isFg,
        location: loc,
        locationDepartment: FACTORY_LOCATIONS[loc].department,
        unit: mat.unit,
        unrestrictedQty,
        qualInsQty,
        reserveQty,
        blocLocQty,
        returnQty,
        totalQty,
        unitPrice,
        stockValue: totalQty * unitPrice,
        lastMovedAt: aging.lastMovedAt,
        lastMovementCode: aging.lastMovementCode,
        daysIdle: aging.daysIdle,
        bucket: aging.bucket,
        bucketLabel: aging.bucketLabel,
        statusText: aging.statusText,
        source: aging.source,
      });
    }
  }

  rows.sort((a, b) => {
    if (b.daysIdle !== a.daysIdle) return b.daysIdle - a.daysIdle;
    if (b.stockValue !== a.stockValue) return b.stockValue - a.stockValue;
    return a.sku.localeCompare(b.sku);
  });

  return rows;
}
