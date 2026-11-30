import { SapMovementCode, Transaction } from '../types/inventory';

export interface SapMovementMeta {
  code: SapMovementCode;
  shortLabel: string;
  description: string;
}

export const SAP_MOVEMENT_META: Record<SapMovementCode, SapMovementMeta> = {
  '101': {
    code: '101',
    shortLabel: 'Inward → MPKS/QI',
    description: 'Goods Receipt against PO into MPKS / QUAL INS (Newly Inwarded Material)',
  },
  '122': {
    code: '122',
    shortLabel: 'Vendor Return',
    description: 'Return Delivery to Vendor from MPKS / BLOC LOC (Rejected Material)',
  },
  '131': {
    code: '131',
    shortLabel: 'FG → MPKP/QI',
    description: 'Finished Goods Production Receipt into MPKP / QUAL INS (ONLY FOR FG)',
  },
  '261': {
    code: '261',
    shortLabel: 'MPKS → MPKP GI',
    description: 'Goods Issue from MPKS / UNRESTRICTED to MPKP / UNRESTRICTED',
  },
  '262': {
    code: '262',
    shortLabel: 'MPKP → MPKS Ret.',
    description: 'Reversal of Goods Issue — Excess Return from MPKP / UNRESTRICTED to MPKS / UNRESTRICTED',
  },
  '263': {
    code: '263',
    shortLabel: 'FG BOM Consume',
    description: 'BOM Raw Material Consumption from MPKP / UNRESTRICTED during Final FG Entry (CO11N)',
  },
  '311': {
    code: '311',
    shortLabel: 'MPKP → MPKW Xfer',
    description: 'Inter-Location Transfer Posting: MPKP / UNRESTRICTED to MPKW / UNRESTRICTED (Warehouse)',
  },
  '321': {
    code: '321',
    shortLabel: 'QC Approved',
    description: 'Transfer Posting: QUAL INS to UNRESTRICTED Stock (MPKS RM or MPKP FG)',
  },
  '343': {
    code: '343',
    shortLabel: 'Bloc → Unrest.',
    description: 'Transfer Posting: BLOC LOC / RETURN Restored to UNRESTRICTED Stock',
  },
  '344': {
    code: '344',
    shortLabel: 'Unrest. → Bloc',
    description: 'Transfer Posting: UNRESTRICTED / RETURN to BLOC LOC Quarantine Hold',
  },
  '350': {
    code: '350',
    shortLabel: 'QC Rejected',
    description: 'Transfer Posting: QUAL INS to BLOC LOC (MPKS RM or MPKP FG Rejection)',
  },
  '551': {
    code: '551',
    shortLabel: 'Scrap Write-Off',
    description: 'Scrapping from Stock — Unrecoverable Production / QC / Warehouse Reject Write-Off',
  },
  '561': {
    code: '561',
    shortLabel: 'Initial Entry',
    description: 'Initial Entry of Stock Balances',
  },
  '601': {
    code: '601',
    shortLabel: 'Customer Dispatch',
    description: 'Goods Issue for Delivery from MPKW / UNRESTRICTED to Customer',
  },
  '651': {
    code: '651',
    shortLabel: 'Customer Return',
    description: 'Return Delivery from Customer into MPKW / RETURN',
  },
  '701': {
    code: '701',
    shortLabel: 'Inv. Gain',
    description: 'Physical Inventory Adjustment (Gain)',
  },
  '702': {
    code: '702',
    shortLabel: 'Inv. Loss',
    description: 'Physical Inventory Adjustment (Loss)',
  },
  MR21: {
    code: 'MR21',
    shortLabel: 'Price Change',
    description: 'Material Unit Price Change',
  },
};

export function resolveTransactionMovementMeta(
  txn: Pick<
    Transaction,
    'type' | 'movementCode' | 'reference' | 'batchOrLot' | 'previousStock' | 'resultingStock'
  >
): SapMovementMeta {
  if (txn.movementCode && SAP_MOVEMENT_META[txn.movementCode]) {
    return SAP_MOVEMENT_META[txn.movementCode];
  }

  if (txn.type === 'INWARD') {
    if (txn.reference === 'OPENING-BAL') {
      return SAP_MOVEMENT_META['561'];
    }
    return SAP_MOVEMENT_META['101'];
  }
  if (txn.type === 'QUALITY_APPROVAL') {
    return SAP_MOVEMENT_META['321'];
  }
  if (txn.type === 'OUTWARD') {
    return SAP_MOVEMENT_META['261'];
  }
  if (txn.type === 'STORE_MOVEMENT') {
    return SAP_MOVEMENT_META['344'];
  }
  if (txn.type === 'SUPPLIER_RETURN') {
    return SAP_MOVEMENT_META['122'];
  }
  if (txn.type === 'FG_MOVEMENT') {
    return SAP_MOVEMENT_META['311'];
  }
  if (txn.type === 'WAREHOUSE_MOVEMENT') {
    return SAP_MOVEMENT_META['601'];
  }
  if (txn.type === 'SCRAP') {
    return SAP_MOVEMENT_META['551'];
  }

  // OVERRIDE fallback
  if (txn.batchOrLot === 'UNIT-PRICE-REVISION') {
    return SAP_MOVEMENT_META.MR21;
  }
  if (txn.resultingStock < txn.previousStock) {
    return SAP_MOVEMENT_META['702'];
  }
  return SAP_MOVEMENT_META['701'];
}
