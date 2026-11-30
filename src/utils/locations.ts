import { FactoryLocationCode, RawMaterial, SubLocationCode } from '../types/inventory';

export interface SubLocationDefinition {
  code: SubLocationCode;
  label: string;
  remarks: string;
}

export interface FactoryLocationDefinition {
  code: FactoryLocationCode;
  department: string;
  title: string;
  subLocations: SubLocationDefinition[];
}

export const FACTORY_LOCATIONS: Record<FactoryLocationCode, FactoryLocationDefinition> = {
  MPKS: {
    code: 'MPKS',
    department: 'STORE',
    title: 'MPKS · Store',
    subLocations: [
      { code: 'UNRESTRICTED', label: 'UNRESTRICTED', remarks: 'CURRENT STOCK' },
      { code: 'QUAL_INS', label: 'QUAL INS', remarks: 'NEWLY INWARDED MATERIAL' },
      { code: 'BLOC_LOC', label: 'BLOC LOC', remarks: 'REJECTED MATERIAL' },
    ],
  },
  MPKP: {
    code: 'MPKP',
    department: 'PRODUCTION',
    title: 'MPKP · Production',
    subLocations: [
      { code: 'UNRESTRICTED', label: 'UNRESTRICTED', remarks: 'CURRENT STOCK' },
      { code: 'QUAL_INS', label: 'QUAL INS', remarks: 'ONLY FOR FG' },
      { code: 'BLOC_LOC', label: 'BLOC LOC', remarks: 'QUARANTINED / DEFECTIVE' },
    ],
  },
  MPKW: {
    code: 'MPKW',
    department: 'WAREHOUSE',
    title: 'MPKW · Warehouse',
    subLocations: [
      { code: 'UNRESTRICTED', label: 'UNRESTRICTED', remarks: 'CURRENT STOCK' },
      { code: 'RESERVE', label: 'RESERVE', remarks: 'CUSTOMER RESERVED FG' },
      { code: 'BLOC_LOC', label: 'BLOC LOC', remarks: 'BLOCKED / DAMAGED FG' },
      { code: 'RETURN', label: 'RETURN', remarks: 'RETURN FROM THE CUSTOMER' },
    ],
  },
};

export const FACTORY_LOCATION_LIST: FactoryLocationDefinition[] = [
  FACTORY_LOCATIONS.MPKS,
  FACTORY_LOCATIONS.MPKP,
  FACTORY_LOCATIONS.MPKW,
];

export const SUB_LOCATION_LABEL: Record<SubLocationCode, string> = {
  UNRESTRICTED: 'UNRESTRICTED',
  QUAL_INS: 'QUAL INS',
  BLOC_LOC: 'BLOC LOC',
  RETURN: 'RETURN',
  RESERVE: 'RESERVE',
};

export function formatLocationTag(
  location: FactoryLocationCode,
  subLocation: SubLocationCode
): string {
  return `${location} / ${SUB_LOCATION_LABEL[subLocation]}`;
}

export function isFinishedGood(mat: Pick<RawMaterial, 'sku' | 'materialCategory'>): boolean {
  if (mat.materialCategory === 'FG') return true;
  if (mat.materialCategory === 'RM') return false;
  return mat.sku.trim().toUpperCase().startsWith('FG-');
}

export function getLocationQty(
  mat: RawMaterial,
  location: FactoryLocationCode,
  subLocation: SubLocationCode
): number {
  if (location === 'MPKS') {
    if (subLocation === 'UNRESTRICTED') return mat.currentStock || 0;
    if (subLocation === 'QUAL_INS') return mat.qualityInspectionQty || 0;
    if (subLocation === 'BLOC_LOC') return mat.blocLocQty || 0;
    return 0;
  }
  if (location === 'MPKP') {
    if (subLocation === 'UNRESTRICTED') return mat.mpkpUnrestrictedQty || 0;
    if (subLocation === 'QUAL_INS') return mat.mpkpQualInsQty || 0;
    if (subLocation === 'BLOC_LOC') return mat.mpkpBlocLocQty || 0;
    return 0;
  }
  // MPKW
  if (subLocation === 'UNRESTRICTED') return mat.mpkwUnrestrictedQty || 0;
  if (subLocation === 'RESERVE') return mat.mpkwReserveQty || 0;
  if (subLocation === 'BLOC_LOC') return mat.mpkwBlocLocQty || 0;
  if (subLocation === 'RETURN') return mat.mpkwReturnQty || 0;
  return 0;
}

export function hasAnyStockAtLocation(
  mat: RawMaterial,
  location: FactoryLocationCode
): boolean {
  if (location === 'MPKS') {
    return (
      (mat.currentStock || 0) > 0 ||
      (mat.qualityInspectionQty || 0) > 0 ||
      (mat.blocLocQty || 0) > 0
    );
  }
  if (location === 'MPKP') {
    return (
      (mat.mpkpUnrestrictedQty || 0) > 0 ||
      (mat.mpkpQualInsQty || 0) > 0 ||
      (mat.mpkpBlocLocQty || 0) > 0
    );
  }
  return (
    (mat.mpkwUnrestrictedQty || 0) > 0 ||
    (mat.mpkwReserveQty || 0) > 0 ||
    (mat.mpkwBlocLocQty || 0) > 0 ||
    (mat.mpkwReturnQty || 0) > 0
  );
}
