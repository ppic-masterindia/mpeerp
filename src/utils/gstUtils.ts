import { CompanyBillingAddress, GstCategory, GstTaxTemplate } from '../types/inventory';

export const DEFAULT_COMPANY_ADDRESS: CompanyBillingAddress = {
  companyName: 'Your Company',
  addressName: 'Head Office',
  gstin: '',
  cin: '',
  pan: '',
  phone: '',
  email: '',
  stateCode: '',
  address: '',
};

export const GST_CATEGORIES: GstCategory[] = [
  'Registered Regular',
  'Registered Composition',
  'Unregistered',
  'SEZ',
  'Overseas',
  'Deemed Export',
];

export const COMMON_COOKWARE_HSN: Array<{ value: string; label: string; meta: string }> = [
  { value: '73211110', label: '73211110', meta: 'Pressure Cookers / Cooking Appliances (5% / 12%)' },
  { value: '76151011', label: '76151011', meta: 'Aluminium Pressure Cookers (12%)' },
  { value: '73239390', label: '73239390', meta: 'Stainless Steel Cookware & Triply (12%)' },
  { value: '76151021', label: '76151021', meta: 'Non-Stick / Hard Anodized Utensils (12%)' },
  { value: '73239990', label: '73239990', meta: 'Pressure Cooker Spares & Accessories (18%)' },
];

export const GST_RATE_SUGGESTIONS = ['5', '12', '18', '28', '0'];

export const INDIAN_STATES: string[] = [
  '01-Jammu & Kashmir',
  '02-Himachal Pradesh',
  '03-Punjab',
  '04-Chandigarh',
  '05-Uttarakhand',
  '06-Haryana',
  '07-Delhi',
  '08-Rajasthan',
  '09-Uttar Pradesh',
  '10-Bihar',
  '11-Sikkim',
  '12-Arunachal Pradesh',
  '13-Nagaland',
  '14-Manipur',
  '15-Mizoram',
  '16-Tripura',
  '17-Meghalaya',
  '18-Assam',
  '19-West Bengal',
  '20-Jharkhand',
  '21-Odisha',
  '22-Chhattisgarh',
  '23-Madhya Pradesh',
  '24-Gujarat',
  '26-Dadra and Nagar Haveli and Daman and Diu',
  '27-Maharashtra',
  '29-Karnataka',
  '30-Goa',
  '31-Lakshadweep',
  '32-Kerala',
  '33-Tamil Nadu',
  '34-Puducherry',
  '35-Andaman and Nicobar Islands',
  '36-Telangana',
  '37-Andhra Pradesh',
  '38-Ladakh',
  '96-Other Country (Export)',
];

export function detectStateFromGstin(gstin: string): string | null {
  const clean = gstin.trim().toUpperCase();
  if (clean.length < 2) return null;
  const code = clean.slice(0, 2);
  return INDIAN_STATES.find((s) => s.startsWith(`${code}-`)) || null;
}

export function isValidGstinFormat(gstin: string): boolean {
  const clean = gstin.trim().toUpperCase();
  if (!clean) return true;
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(clean);
}

export function resolveTaxTemplateFromSupply(
  placeOfSupply: string,
  companyStateCode: string,
  gstCategory?: GstCategory
): GstTaxTemplate {
  if (gstCategory === 'Overseas' || gstCategory === 'SEZ' || placeOfSupply.startsWith('96-')) {
    return 'ZERO_RATED';
  }
  const posCode = placeOfSupply.trim().slice(0, 2);
  const compCode = companyStateCode.trim().slice(0, 2);
  if (!posCode || !compCode) return 'IN_STATE';
  return posCode === compCode ? 'IN_STATE' : 'OUT_STATE';
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function twoDigitWords(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o > 0 ? `${TENS[t]} ${ONES[o]}` : TENS[t];
}

function threeDigitWords(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0 && rem > 0) return `${ONES[h]} Hundred ${twoDigitWords(rem)}`;
  if (h > 0) return `${ONES[h]} Hundred`;
  return twoDigitWords(rem);
}

export function amountToInrWords(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return 'INR Zero only.';
  const rounded = Math.round(amount * 100) / 100;
  const whole = Math.floor(rounded);
  const paise = Math.round((rounded - whole) * 100);

  const parts: string[] = [];
  let rem = whole;

  const crore = Math.floor(rem / 10_000_000);
  rem %= 10_000_000;
  if (crore > 0) parts.push(`${threeDigitWords(crore)} Crore`);

  const lakh = Math.floor(rem / 100_000);
  rem %= 100_000;
  if (lakh > 0) parts.push(`${twoDigitWords(lakh)} Lakh`);

  const thousand = Math.floor(rem / 1000);
  rem %= 1000;
  if (thousand > 0) parts.push(`${twoDigitWords(thousand)} Thousand`);

  if (rem > 0) parts.push(threeDigitWords(rem));

  const mainText = parts.length > 0 ? parts.join(', ') : 'Zero';
  if (paise > 0) {
    return `INR ${mainText} and ${twoDigitWords(paise)} Paise only.`;
  }
  return `INR ${mainText} only.`;
}

export interface TaxLineInput {
  hsnCode: string;
  quantity: number;
  unitPrice: number;
  gstRate: number;
  discountPercent?: number;
}

export interface HsnBreakupRow {
  hsnCode: string;
  taxableAmount: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
  totalTax: number;
}

export interface TaxChargeRow {
  no: number;
  type: string;
  accountHead: string;
  rate: number;
  amount: number;
  cumulativeTotal: number;
}

export interface ComputedOrderTaxes {
  totalQty: number;
  netTotal: number;
  discountPercent: number;
  discountAmount: number;
  taxableTotal: number;
  totalCgst: number;
  totalSgst: number;
  totalIgst: number;
  totalTax: number;
  grandTotal: number;
  roundingAdjustment: number;
  roundedTotal: number;
  amountInWords: string;
  taxChargeRows: TaxChargeRow[];
  hsnBreakup: HsnBreakupRow[];
  lineTaxes: Array<{
    taxableAmount: number;
    cgstRate: number;
    cgstAmount: number;
    sgstRate: number;
    sgstAmount: number;
    igstRate: number;
    igstAmount: number;
    totalTaxAmount: number;
    grandTotal: number;
  }>;
}

export function computeOrderTaxes(
  lines: TaxLineInput[],
  taxTemplate: GstTaxTemplate,
  additionalDiscountPercent = 0,
  disableRoundedTotal = false,
  taxDirection: 'OUTPUT' | 'INPUT' = 'OUTPUT'
): ComputedOrderTaxes {
  const safeDiscPct =
    Number.isFinite(additionalDiscountPercent) && additionalDiscountPercent > 0
      ? Math.min(100, additionalDiscountPercent)
      : 0;

  let totalQty = 0;
  let netTotal = 0;

  const rawLines = lines.map((l) => {
    const qty = Number.isFinite(l.quantity) && l.quantity > 0 ? l.quantity : 0;
    const price = Number.isFinite(l.unitPrice) && l.unitPrice >= 0 ? l.unitPrice : 0;
    const lineDisc =
      typeof l.discountPercent === 'number' &&
      Number.isFinite(l.discountPercent) &&
      l.discountPercent > 0
        ? Math.min(100, l.discountPercent)
        : 0;
    const lineGross = Number((qty * price * (1 - lineDisc / 100)).toFixed(2));
    totalQty += qty;
    netTotal += lineGross;
    return { ...l, qty, price, lineGross };
  });

  netTotal = Number(netTotal.toFixed(2));
  const discountAmount = Number(((netTotal * safeDiscPct) / 100).toFixed(2));
  const discountFactor = 1 - safeDiscPct / 100;

  let taxableTotal = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;

  const hsnMap = new Map<string, HsnBreakupRow>();
  const lineTaxes: ComputedOrderTaxes['lineTaxes'] = [];

  rawLines.forEach((l) => {
    const taxable = Number((l.lineGross * discountFactor).toFixed(2));
    const effectiveRate =
      taxTemplate === 'ZERO_RATED'
        ? 0
        : Number.isFinite(l.gstRate) && l.gstRate >= 0
          ? l.gstRate
          : 0;

    let cgstRate = 0;
    let sgstRate = 0;
    let igstRate = 0;
    let cgstAmount = 0;
    let sgstAmount = 0;
    let igstAmount = 0;

    if (taxTemplate === 'IN_STATE' && effectiveRate > 0) {
      cgstRate = Number((effectiveRate / 2).toFixed(3));
      sgstRate = Number((effectiveRate / 2).toFixed(3));
      cgstAmount = Number(((taxable * cgstRate) / 100).toFixed(2));
      sgstAmount = Number(((taxable * sgstRate) / 100).toFixed(2));
    } else if (taxTemplate === 'OUT_STATE' && effectiveRate > 0) {
      igstRate = Number(effectiveRate.toFixed(3));
      igstAmount = Number(((taxable * igstRate) / 100).toFixed(2));
    }

    const totalTaxAmount = Number((cgstAmount + sgstAmount + igstAmount).toFixed(2));
    const lineGrand = Number((taxable + totalTaxAmount).toFixed(2));

    taxableTotal += taxable;
    totalCgst += cgstAmount;
    totalSgst += sgstAmount;
    totalIgst += igstAmount;

    lineTaxes.push({
      taxableAmount: taxable,
      cgstRate,
      cgstAmount,
      sgstRate,
      sgstAmount,
      igstRate,
      igstAmount,
      totalTaxAmount,
      grandTotal: lineGrand,
    });

    if (taxable > 0) {
      const hsnKey = `${(l.hsnCode || '73211110').trim() || '73211110'}::${effectiveRate}`;
      const existing = hsnMap.get(hsnKey);
      if (existing) {
        existing.taxableAmount = Number((existing.taxableAmount + taxable).toFixed(2));
        existing.cgstAmount = Number((existing.cgstAmount + cgstAmount).toFixed(2));
        existing.sgstAmount = Number((existing.sgstAmount + sgstAmount).toFixed(2));
        existing.igstAmount = Number((existing.igstAmount + igstAmount).toFixed(2));
        existing.totalTax = Number((existing.totalTax + totalTaxAmount).toFixed(2));
      } else {
        hsnMap.set(hsnKey, {
          hsnCode: (l.hsnCode || '73211110').trim() || '73211110',
          taxableAmount: taxable,
          cgstRate,
          cgstAmount,
          sgstRate,
          sgstAmount,
          igstRate,
          igstAmount,
          totalTax: totalTaxAmount,
        });
      }
    }
  });

  taxableTotal = Number(taxableTotal.toFixed(2));
  totalCgst = Number(totalCgst.toFixed(2));
  totalSgst = Number(totalSgst.toFixed(2));
  totalIgst = Number(totalIgst.toFixed(2));
  const totalTax = Number((totalCgst + totalSgst + totalIgst).toFixed(2));
  const grandTotal = Number((taxableTotal + totalTax).toFixed(2));
  const roundedTotal = disableRoundedTotal ? grandTotal : Math.round(grandTotal);
  const roundingAdjustment = Number((roundedTotal - grandTotal).toFixed(2));

  const taxPrefix = taxDirection === 'INPUT' ? 'Input Tax' : 'Output Tax';
  const taxChargeRows: TaxChargeRow[] = [];
  if (taxTemplate === 'IN_STATE') {
    const effSgstRate = taxableTotal > 0 ? Number(((totalSgst / taxableTotal) * 100).toFixed(3)) : 0;
    const effCgstRate = taxableTotal > 0 ? Number(((totalCgst / taxableTotal) * 100).toFixed(3)) : 0;
    taxChargeRows.push({
      no: 1,
      type: 'On Net Total',
      accountHead: `${taxPrefix} SGST - MKPL`,
      rate: effSgstRate,
      amount: totalSgst,
      cumulativeTotal: Number((taxableTotal + totalSgst).toFixed(2)),
    });
    taxChargeRows.push({
      no: 2,
      type: 'On Net Total',
      accountHead: `${taxPrefix} CGST - MKPL`,
      rate: effCgstRate,
      amount: totalCgst,
      cumulativeTotal: grandTotal,
    });
  } else if (taxTemplate === 'OUT_STATE') {
    const effIgstRate = taxableTotal > 0 ? Number(((totalIgst / taxableTotal) * 100).toFixed(3)) : 0;
    taxChargeRows.push({
      no: 1,
      type: 'On Net Total',
      accountHead: `${taxPrefix} IGST - MKPL`,
      rate: effIgstRate,
      amount: totalIgst,
      cumulativeTotal: grandTotal,
    });
  }

  return {
    totalQty: Number(totalQty.toFixed(2)),
    netTotal,
    discountPercent: safeDiscPct,
    discountAmount,
    taxableTotal,
    totalCgst,
    totalSgst,
    totalIgst,
    totalTax,
    grandTotal,
    roundingAdjustment,
    roundedTotal,
    amountInWords: amountToInrWords(roundedTotal),
    taxChargeRows,
    hsnBreakup: Array.from(hsnMap.values()),
    lineTaxes,
  };
}
