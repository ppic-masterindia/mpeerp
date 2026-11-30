import {
  FgConfirmation,
  PersistedStoreState,
  PlannedOrder,
  ProductionOrder,
  Transaction,
} from '../types/inventory';

const COMPACT_PAD = 3;
const LEGACY_PLD_RE = /^PLD-\d{4}-(\d+)$/i;
const LEGACY_PRD_RE = /^PRD-\d{4}-(\d+)$/i;

function formatCompactSequence(prefix: string, seq: number): string {
  const numStr = seq >= 1000 ? String(seq) : String(seq).padStart(COMPACT_PAD, '0');
  return `${prefix}${numStr}`;
}

/**
 * Generates ultra-compact, collision-free sequential order numbers:
 * - Planned Order:    PLD001 .. PLD999 -> PLD1000, PLD1001, ...
 * - Production Order: PRD001 .. PRD999 -> PRD1000, PRD1001, ...
 *
 * Uses a single-pass Set index + sequence scan ignoring legacy YYYY-prefixed
 * codes so sequence density stays compact and automatically expands to 4+ digits
 * once sequence crosses 999.
 */
export function generateCompactOrderNumber(
  prefix: 'PLD' | 'PRD',
  existingCodes: readonly string[]
): string {
  const upperPrefix = prefix.toUpperCase();
  const compactRe = new RegExp(`^${upperPrefix}(\\d+)$`, 'i');
  const usedCodes = new Set<string>();
  let maxSeq = 0;

  for (let i = 0; i < existingCodes.length; i += 1) {
    const raw = (existingCodes[i] || '').trim().toUpperCase();
    if (!raw) continue;
    usedCodes.add(raw);
    const match = raw.match(compactRe);
    if (match) {
      const seq = Number(match[1]);
      if (Number.isFinite(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }

  let nextSeq = maxSeq + 1;
  let candidate = formatCompactSequence(upperPrefix, nextSeq);
  while (usedCodes.has(candidate)) {
    nextSeq += 1;
    candidate = formatCompactSequence(upperPrefix, nextSeq);
  }
  return candidate;
}

export type CompactSlipPrefix = 'QCS' | 'TRF' | 'SCP';

/**
 * Generates compact, collision-free sequential slip numbers for physical store slips:
 * - Quality Gate (321/350):   QCS001 .. QCS999 -> QCS1000, ...
 * - FG Transfer (311):        TRF001 .. TRF999 -> TRF1000, ...
 * - Scrap Write-Off (551):    SCP001 .. SCP999 -> SCP1000, ...
 */
export function generateCompactSlipNumber(
  prefix: CompactSlipPrefix,
  existingReferences: readonly string[]
): string {
  const upperPrefix = prefix.toUpperCase();
  const compactRe = new RegExp(`^${upperPrefix}(\\d+)$`, 'i');
  const usedCodes = new Set<string>();
  let maxSeq = 0;

  for (let i = 0; i < existingReferences.length; i += 1) {
    const raw = (existingReferences[i] || '').trim().toUpperCase();
    if (!raw) continue;
    usedCodes.add(raw);
    const match = raw.match(compactRe);
    if (match) {
      const seq = Number(match[1]);
      if (Number.isFinite(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }

  let nextSeq = maxSeq + 1;
  let candidate = formatCompactSequence(upperPrefix, nextSeq);
  while (usedCodes.has(candidate)) {
    nextSeq += 1;
    candidate = formatCompactSequence(upperPrefix, nextSeq);
  }
  return candidate;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceCodeTokens(text: string | undefined, map: Map<string, string>): string | undefined {
  if (!text || map.size === 0) return text;
  let next = text;
  const entries = Array.from(map.entries()).sort((a, b) => b[0].length - a[0].length);
  for (let i = 0; i < entries.length; i += 1) {
    const [oldCode, compactCode] = entries[i];
    if (next.includes(oldCode)) {
      next = next.replace(new RegExp(escapeRegExp(oldCode), 'g'), compactCode);
    }
  }
  return next;
}

/**
 * Seamlessly migrates any legacy long-format PLD-YYYY-XXXX / PRD-YYYY-XXXX
 * numbers in persisted browser storage to compact PLD001 / PRD001 format
 * while preserving all order-chain and audit-ledger references.
 */
export function compactLegacyOrderNumbers(state: PersistedStoreState): {
  state: PersistedStoreState;
  changed: boolean;
} {
  const hasLegacyPld = state.plannedOrders.some((p) => LEGACY_PLD_RE.test(p.planOrderNumber));
  const hasLegacyPrd = state.productionOrders.some((p) => LEGACY_PRD_RE.test(p.prodOrderNumber));

  if (!hasLegacyPld && !hasLegacyPrd) {
    return { state, changed: false };
  }

  const pldMap = new Map<string, string>();
  const existingCompactPlds = state.plannedOrders
    .filter((p) => !LEGACY_PLD_RE.test(p.planOrderNumber))
    .map((p) => p.planOrderNumber);

  const legacyPldsSorted = state.plannedOrders
    .filter((p) => LEGACY_PLD_RE.test(p.planOrderNumber))
    .sort((a, b) => a.planOrderNumber.localeCompare(b.planOrderNumber));

  for (let i = 0; i < legacyPldsSorted.length; i += 1) {
    const oldCode = legacyPldsSorted[i].planOrderNumber;
    if (!pldMap.has(oldCode)) {
      const compact = generateCompactOrderNumber('PLD', existingCompactPlds);
      pldMap.set(oldCode, compact);
      existingCompactPlds.push(compact);
    }
  }

  const prdMap = new Map<string, string>();
  const existingCompactPrds = state.productionOrders
    .filter((p) => !LEGACY_PRD_RE.test(p.prodOrderNumber))
    .map((p) => p.prodOrderNumber);

  const legacyPrdsSorted = state.productionOrders
    .filter((p) => LEGACY_PRD_RE.test(p.prodOrderNumber))
    .sort((a, b) => a.prodOrderNumber.localeCompare(b.prodOrderNumber));

  for (let i = 0; i < legacyPrdsSorted.length; i += 1) {
    const oldCode = legacyPrdsSorted[i].prodOrderNumber;
    if (!prdMap.has(oldCode)) {
      const compact = generateCompactOrderNumber('PRD', existingCompactPrds);
      prdMap.set(oldCode, compact);
      existingCompactPrds.push(compact);
    }
  }

  const combinedMap = new Map<string, string>([...pldMap.entries(), ...prdMap.entries()]);

  const plannedOrders: PlannedOrder[] = state.plannedOrders.map((p) => ({
    ...p,
    planOrderNumber: pldMap.get(p.planOrderNumber) || p.planOrderNumber,
    remarks: replaceCodeTokens(p.remarks, combinedMap) ?? p.remarks,
  }));

  const productionOrders: ProductionOrder[] = state.productionOrders.map((po) => ({
    ...po,
    prodOrderNumber: prdMap.get(po.prodOrderNumber) || po.prodOrderNumber,
    planOrderNumber: pldMap.get(po.planOrderNumber) || po.planOrderNumber,
    remarks: replaceCodeTokens(po.remarks, combinedMap) ?? po.remarks,
  }));

  const fgConfirmations: FgConfirmation[] = state.fgConfirmations.map((cnf) => ({
    ...cnf,
    prodOrderNumber: prdMap.get(cnf.prodOrderNumber) || cnf.prodOrderNumber,
    planOrderNumber: pldMap.get(cnf.planOrderNumber) || cnf.planOrderNumber,
    remarks: replaceCodeTokens(cnf.remarks, combinedMap) ?? cnf.remarks,
  }));

  const transactions: Transaction[] = state.transactions.map((txn) => {
    const nextRef = replaceCodeTokens(txn.reference, combinedMap) ?? txn.reference;
    const nextRemarks = replaceCodeTokens(txn.remarks, combinedMap) ?? txn.remarks;
    if (nextRef === txn.reference && nextRemarks === txn.remarks) return txn;
    return {
      ...txn,
      reference: nextRef,
      remarks: nextRemarks,
    };
  });

  return {
    state: {
      ...state,
      plannedOrders,
      productionOrders,
      fgConfirmations,
      transactions,
    },
    changed: true,
  };
}
