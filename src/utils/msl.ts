import { RawMaterial } from '../types/inventory';
import { isFinishedGood } from './locations';

export interface MaterialMslStatus {
  isFg: boolean;
  hasMsl: boolean;
  msl: number | undefined;
  basisLocation: 'MPKS' | 'MPKW';
  basisLabel: string;
  basisStock: number;
  isBelowMsl: boolean;
  shortageQty: number;
}

/**
 * Evaluates optional Minimum Stock Level (MSL):
 * - Raw Materials (RM): measured against Store Unrestricted stock (MPKS)
 * - Finished Goods (FG): measured against Warehouse Unrestricted stock (MPKW)
 */
export function evaluateMaterialMsl(mat: RawMaterial): MaterialMslStatus {
  const isFg = isFinishedGood(mat);
  const rawMsl = mat.minReorderLevel;
  const hasMsl = typeof rawMsl === 'number' && Number.isFinite(rawMsl) && rawMsl > 0;
  const msl = hasMsl ? Number(rawMsl.toFixed(2)) : undefined;

  const basisLocation: 'MPKS' | 'MPKW' = isFg ? 'MPKW' : 'MPKS';
  const basisLabel = isFg ? 'MPKW · Warehouse' : 'MPKS · Store';
  const basisStock = Number((isFg ? mat.mpkwUnrestrictedQty || 0 : mat.currentStock || 0).toFixed(2));

  const isBelowMsl = hasMsl && msl !== undefined && basisStock < msl;
  const shortageQty =
    isBelowMsl && msl !== undefined ? Math.max(0, Number((msl - basisStock).toFixed(2))) : 0;

  return {
    isFg,
    hasMsl,
    msl,
    basisLocation,
    basisLabel,
    basisStock,
    isBelowMsl,
    shortageQty,
  };
}
