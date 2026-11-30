import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { PoDeliveryScheduleLine, PurchaseOrder } from '../types/inventory';
import { amountToInrWords, DEFAULT_COMPANY_ADDRESS, detectStateFromGstin } from './gstUtils';

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MASTER_LOGO_URLS = ['/assets/aistudio/master_logo_red_text.png'];

// Crisp Black document palette — only the Master logo wordmark is rendered in Red
const TEXT_BLACK: [number, number, number] = [0, 0, 0];
const BORDER_BLACK: [number, number, number] = [0, 0, 0];
const HEADER_FILL: [number, number, number] = [245, 245, 245];
const LOGO_RED: [number, number, number] = [214, 31, 38]; // Fallback wordmark text only

let cachedLogoDataUrl: string | null = null;
let cachedLogoAspectRatio = 697 / 201;
let logoLoadPromise: Promise<string | null> | null = null;

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load logo: ${src}`));
    img.src = src;
  });
}

export function preloadMasterLogoDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl) return Promise.resolve(cachedLogoDataUrl);
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (logoLoadPromise) return logoLoadPromise;

  logoLoadPromise = (async () => {
    for (const url of MASTER_LOGO_URLS) {
      try {
        const img = await loadImageElement(url);
        const natW = img.naturalWidth || 697;
        const natH = img.naturalHeight || 201;
        cachedLogoAspectRatio = natW / natH;
        const canvas = document.createElement('canvas');
        canvas.width = natW;
        canvas.height = natH;
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, natW, natH);
        ctx.drawImage(img, 0, 0, natW, natH);
        const dataUrl = canvas.toDataURL('image/png');
        cachedLogoDataUrl = dataUrl;
        return dataUrl;
      } catch {
        // try next fallback URL
      }
    }
    return null;
  })();

  return logoLoadPromise;
}

if (typeof window !== 'undefined') {
  void preloadMasterLogoDataUrl();
}

export function formatPoDisplayDate(isoDate?: string): string {
  if (!isoDate) return '';
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate;
  const [, yyyy, mm, dd] = match;
  const monthIdx = Number(mm) - 1;
  const mon = MONTHS_SHORT[monthIdx] || mm;
  return `${dd}-${mon}-${yyyy.slice(-2)}`;
}

export function formatIndianNumber(val: number, forceDecimals = false): string {
  if (!Number.isFinite(val)) return '0';
  const hasFraction = Math.abs(val - Math.round(val)) > 0.001;
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: forceDecimals || hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(val);
}

export function formatStateLine(stateStr?: string, gstin?: string): string {
  const resolved = (stateStr || '').trim() || (gstin ? detectStateFromGstin(gstin) || '' : '');
  if (!resolved) return '';
  const parts = resolved.match(/^(\d{2})-(.+)$/);
  if (parts) {
    return `State Name : ${parts[2].trim()}, Code : ${parts[1]}`;
  }
  return `State Name : ${resolved}`;
}

export function resolvePoScheduleRows(po: PurchaseOrder): PoDeliveryScheduleLine[] {
  if (po.deliverySchedule && po.deliverySchedule.length > 0) {
    return po.deliverySchedule;
  }
  return po.items.map((item, idx) => ({
    id: `auto-sch-${idx}`,
    itemCode: item.sku,
    itemName: item.materialName,
    deliveryDate: item.dueDate || po.expectedDate,
    scheduledQty: item.orderedQty,
    unit: item.unit,
  }));
}

export function computePoDisplayTotals(po: PurchaseOrder) {
  const subtotal =
    typeof po.taxableTotal === 'number'
      ? po.taxableTotal
      : po.items.reduce((sum, item) => {
          const disc = item.discountPercent || 0;
          const lineAmt =
            typeof item.taxableAmount === 'number'
              ? item.taxableAmount
              : item.orderedQty * item.unitPrice * (1 - disc / 100);
          return sum + lineAmt;
        }, 0);

  const totalCgst =
    typeof po.totalCgst === 'number'
      ? po.totalCgst
      : po.items.reduce((s, i) => s + (i.cgstAmount || 0), 0);
  const totalSgst =
    typeof po.totalSgst === 'number'
      ? po.totalSgst
      : po.items.reduce((s, i) => s + (i.sgstAmount || 0), 0);
  const totalIgst =
    typeof po.totalIgst === 'number'
      ? po.totalIgst
      : po.items.reduce((s, i) => s + (i.igstAmount || 0), 0);
  const totalTax =
    typeof po.totalTaxAmount === 'number'
      ? po.totalTaxAmount
      : Number((totalCgst + totalSgst + totalIgst).toFixed(2));
  const grandTotal =
    typeof po.grandTotal === 'number'
      ? po.grandTotal
      : Number((subtotal + totalTax).toFixed(2));
  const roundedTotal =
    typeof po.roundedTotal === 'number' ? po.roundedTotal : Math.round(grandTotal);
  const roundingAdjustment =
    typeof po.roundingAdjustment === 'number'
      ? po.roundingAdjustment
      : Number((roundedTotal - grandTotal).toFixed(2));
  const totalQty = po.items.reduce((s, i) => s + i.orderedQty, 0);
  const uniqueUnits = Array.from(new Set(po.items.map((i) => i.unit)));
  const totalUnitLabel = uniqueUnits.length === 1 ? uniqueUnits[0] : 'Units';

  const effIgstRate = subtotal > 0 ? Number(((totalIgst / subtotal) * 100).toFixed(1)) : 0;
  const effCgstRate = subtotal > 0 ? Number(((totalCgst / subtotal) * 100).toFixed(1)) : 0;
  const effSgstRate = subtotal > 0 ? Number(((totalSgst / subtotal) * 100).toFixed(1)) : 0;

  const rawWords = po.amountInWords || amountToInrWords(roundedTotal);
  const fullInWords = rawWords.startsWith('Indian Rupees')
    ? rawWords
    : `Indian Rupees ${rawWords}`;

  return {
    subtotal: Number(subtotal.toFixed(2)),
    totalCgst: Number(totalCgst.toFixed(2)),
    totalSgst: Number(totalSgst.toFixed(2)),
    totalIgst: Number(totalIgst.toFixed(2)),
    totalTax: Number(totalTax.toFixed(2)),
    grandTotal: Number(grandTotal.toFixed(2)),
    roundingAdjustment,
    roundedTotal,
    totalQty: Number(totalQty.toFixed(2)),
    totalUnitLabel,
    effIgstRate,
    effCgstRate,
    effSgstRate,
    fullInWords,
  };
}

function drawPoHeaderBanner(
  doc: jsPDF,
  marginX: number,
  contentW: number,
  companyName: string,
  documentTitle: string,
  subtitle: string,
  poNumber: string,
  logoDataUrl: string | null
): number {
  const logoH = 10.5;
  const logoW = Math.min(37, logoH * cachedLogoAspectRatio);
  const logoX = marginX;
  const logoY = 9.2;

  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', logoX, logoY, logoW, logoH);
    } catch {
      // ignore image placement fallback
    }
  } else {
    // Text-only red Master wordmark fallback (no red circle/paint)
    doc.setFont('helvetica', 'bolditalic');
    doc.setFontSize(14);
    doc.setTextColor(...LOGO_RED);
    doc.text('Master', logoX, logoY + 6.5);
    doc.setFont('times', 'italic');
    doc.setFontSize(6.5);
    doc.text('Serve Love', logoX + 5, logoY + 9.5);
  }

  const brandTextX = marginX + logoW + 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...TEXT_BLACK);
  doc.text(companyName.toUpperCase(), brandTextX, 13.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...TEXT_BLACK);
  doc.text(subtitle, brandTextX, 18.2);

  const rightX = marginX + contentW;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...TEXT_BLACK);
  doc.text(documentTitle, rightX, 13.5, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...TEXT_BLACK);
  doc.text(`PO # ${poNumber}`, rightX, 18.5, { align: 'right' });

  // Crisp black divider rule
  doc.setDrawColor(...BORDER_BLACK);
  doc.setLineWidth(0.55);
  doc.line(marginX, 23.5, marginX + contentW, 23.5);

  return 26;
}

export function buildPurchaseOrderPdf(
  po: PurchaseOrder,
  logoDataUrl: string | null = cachedLogoDataUrl
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const marginX = 14;
  const contentW = 182;
  const totals = computePoDisplayTotals(po);

  const companyName = po.companyName || DEFAULT_COMPANY_ADDRESS.companyName || 'Your Company';
  const companyAddress = po.companyAddress || DEFAULT_COMPANY_ADDRESS.address || '';
  const companyPhone = po.companyPhone || DEFAULT_COMPANY_ADDRESS.phone || '';
  const companyGstin = po.companyGstin || DEFAULT_COMPANY_ADDRESS.gstin || '';
  const companyStateLine = formatStateLine(
    po.companyState || DEFAULT_COMPANY_ADDRESS.stateCode || '',
    companyGstin
  );
  const companyCin = po.companyCin || DEFAULT_COMPANY_ADDRESS.cin || '';
  const companyPan = po.companyPan || DEFAULT_COMPANY_ADDRESS.pan || companyGstin.slice(2, 12);
  const companyEmail = po.companyEmail || DEFAULT_COMPANY_ADDRESS.email || '';

  const supplierStateLine = formatStateLine(po.supplierState, po.supplierGstin);

  // =========================================================================
  // PAGE 1 — PURCHASE ORDER (Clean Black Document + Red Master Wordmark)
  // =========================================================================
  const page1StartY = drawPoHeaderBanner(
    doc,
    marginX,
    contentW,
    companyName,
    'PURCHASE ORDER',
    'Official Procurement & GST Tax Document',
    po.poNumber,
    logoDataUrl
  );

  const invoiceToLines = [
    'Invoice To',
    companyName,
    ...companyAddress.split('\n').filter(Boolean),
    companyPhone ? `Ph No : ${companyPhone}` : '',
    companyGstin ? `GSTIN/UIN: ${companyGstin}` : '',
    companyStateLine,
    companyCin ? `CIN: ${companyCin}` : '',
    companyEmail ? `E-Mail : ${companyEmail}` : '',
  ].filter(Boolean);

  const supplierLines = [
    'Supplier (Bill from)',
    po.supplier,
    ...(po.supplierAddress ? po.supplierAddress.split('\n').filter(Boolean) : ['Address not specified']),
    po.supplierPhone ? `Phone: ${po.supplierPhone}` : '',
    po.supplierGstin ? `GSTIN/UIN : ${po.supplierGstin}` : '',
    supplierStateLine,
  ].filter(Boolean);

  // Top Header Party Box (2 Columns)
  autoTable(doc, {
    startY: page1StartY,
    margin: { left: marginX, right: marginX },
    tableWidth: contentW,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.2,
      textColor: TEXT_BLACK,
      lineColor: BORDER_BLACK,
      lineWidth: 0.3,
      cellPadding: { top: 2.2, right: 2.5, bottom: 2.2, left: 2.5 },
      valign: 'top',
    },
    columnStyles: {
      0: { cellWidth: contentW / 2 },
      1: { cellWidth: contentW / 2 },
    },
    body: [[invoiceToLines.join('\n'), supplierLines.join('\n')]],
    didDrawCell: (data) => {
      // Overdraw cleanly with black typography and bold section & party names
      if (data.section === 'body' && data.row.index === 0) {
        const linesArr = data.column.index === 0 ? invoiceToLines : supplierLines;
        const cellX = data.cell.x + 2.5;
        const cellY = data.cell.y + 2.2;
        doc.setFillColor(255, 255, 255);
        doc.rect(
          data.cell.x + 0.3,
          data.cell.y + 0.3,
          data.cell.width - 0.6,
          data.cell.height - 0.6,
          'F'
        );
        let cursorY = cellY + 2.8;
        const maxTextW = data.cell.width - 5;
        linesArr.forEach((rawLine, idx) => {
          if (idx === 0) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.6);
            doc.setTextColor(...TEXT_BLACK);
          } else if (idx === 1) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.7);
            doc.setTextColor(...TEXT_BLACK);
          } else {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8.05);
            doc.setTextColor(...TEXT_BLACK);
          }
          const wrapped = doc.splitTextToSize(rawLine, maxTextW);
          wrapped.forEach((wl: string) => {
            doc.text(wl, cellX, cursorY);
            cursorY += 3.5;
          });
        });
      }
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let nextY = (doc as any).lastAutoTable.finalY;

  // Row 2: Voucher No. | Reference No. & Date. | Dated | Mode/Terms of Payment
  autoTable(doc, {
    startY: nextY,
    margin: { left: marginX, right: marginX },
    tableWidth: contentW,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      textColor: TEXT_BLACK,
      lineColor: BORDER_BLACK,
      lineWidth: 0.3,
      cellPadding: { top: 1.8, right: 2.2, bottom: 1.8, left: 2.2 },
      valign: 'top',
    },
    columnStyles: {
      0: { cellWidth: contentW * 0.25 },
      1: { cellWidth: contentW * 0.25 },
      2: { cellWidth: contentW * 0.25 },
      3: { cellWidth: contentW * 0.25 },
    },
    body: [
      [
        `Voucher No.\n${po.poNumber}`,
        `Reference No. & Date.\n${po.referenceNo || po.poNumber}`,
        `Dated\n${formatPoDisplayDate(po.orderDate)}`,
        `Mode/Terms of Payment\n${po.paymentTerms || ''}`,
      ],
    ],
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  nextY = (doc as any).lastAutoTable.finalY;

  // Row 3: Dispatched through | Destination | Terms of Delivery
  autoTable(doc, {
    startY: nextY,
    margin: { left: marginX, right: marginX },
    tableWidth: contentW,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      textColor: TEXT_BLACK,
      lineColor: BORDER_BLACK,
      lineWidth: 0.3,
      cellPadding: { top: 1.8, right: 2.2, bottom: 1.8, left: 2.2 },
      valign: 'top',
    },
    columnStyles: {
      0: { cellWidth: contentW * 0.25 },
      1: { cellWidth: contentW * 0.25 },
      2: { cellWidth: contentW * 0.5 },
    },
    body: [
      [
        `Dispatched through\n${po.dispatchedThrough || ''}`,
        `Destination\n${po.destination || ''}`,
        `Terms of Delivery\n${po.termsOfDelivery || ''}`,
      ],
    ],
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  nextY = (doc as any).lastAutoTable.finalY;

  // Items Table + Subtotal + Tax + Total
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const itemRows: any[] = po.items.map((item, idx) => {
    const discPct = item.discountPercent || 0;
    const lineAmount =
      typeof item.taxableAmount === 'number'
        ? item.taxableAmount
        : Number((item.orderedQty * item.unitPrice * (1 - discPct / 100)).toFixed(2));
    const descText = item.hsnCode
      ? `${item.sku} ${item.materialName} (HSN: ${item.hsnCode})`
      : `${item.sku} ${item.materialName}`;
    return [
      String(idx + 1),
      descText,
      formatPoDisplayDate(item.dueDate || po.expectedDate),
      `${formatIndianNumber(item.orderedQty)} ${item.unit}`,
      formatIndianNumber(item.unitPrice),
      item.unit,
      String(discPct),
      formatIndianNumber(lineAmount),
    ];
  });

  // Subtotal row
  itemRows.push([
    { content: 'Taxable Subtotal', colSpan: 7, styles: { halign: 'right', fontStyle: 'bold' } },
    { content: formatIndianNumber(totals.subtotal), styles: { fontStyle: 'bold', halign: 'right' } },
  ]);

  // Tax rows
  if (totals.totalIgst > 0) {
    itemRows.push([
      {
        content: `IGST ${totals.effIgstRate.toFixed(1)} %`,
        colSpan: 7,
        styles: { halign: 'right' },
      },
      { content: formatIndianNumber(totals.totalIgst), styles: { halign: 'right' } },
    ]);
  } else if (totals.totalCgst > 0 || totals.totalSgst > 0) {
    itemRows.push([
      {
        content: `CGST ${totals.effCgstRate.toFixed(1)} %`,
        colSpan: 7,
        styles: { halign: 'right' },
      },
      { content: formatIndianNumber(totals.totalCgst), styles: { halign: 'right' } },
    ]);
    itemRows.push([
      {
        content: `SGST ${totals.effSgstRate.toFixed(1)} %`,
        colSpan: 7,
        styles: { halign: 'right' },
      },
      { content: formatIndianNumber(totals.totalSgst), styles: { halign: 'right' } },
    ]);
  }

  if (Math.abs(totals.roundingAdjustment) > 0.001) {
    itemRows.push([
      { content: 'Rounding Adjustment', colSpan: 7, styles: { halign: 'right' } },
      {
        content: `${totals.roundingAdjustment > 0 ? '+' : ''}${totals.roundingAdjustment.toFixed(2)}`,
        styles: { halign: 'right' },
      },
    ]);
  }

  // Final Total row
  itemRows.push([
    {
      content: 'Total (INR)',
      colSpan: 3,
      styles: { fontStyle: 'bold', halign: 'left', fillColor: HEADER_FILL, textColor: TEXT_BLACK },
    },
    {
      content: `${formatIndianNumber(totals.totalQty)} ${totals.totalUnitLabel}`,
      styles: { fontStyle: 'bold', halign: 'right', fillColor: HEADER_FILL, textColor: TEXT_BLACK },
    },
    { content: '', colSpan: 3, styles: { fillColor: HEADER_FILL } },
    {
      content: formatIndianNumber(totals.roundedTotal),
      styles: { fontStyle: 'bold', halign: 'right', fillColor: HEADER_FILL, textColor: TEXT_BLACK },
    },
  ]);

  autoTable(doc, {
    startY: nextY,
    margin: { left: marginX, right: marginX },
    tableWidth: contentW,
    theme: 'grid',
    head: [['Sl\nNo.', 'Description of Goods', 'Due on', 'Quantity', 'Rate', 'per', 'Disc.\n%', 'Amount']],
    body: itemRows,
    headStyles: {
      fillColor: HEADER_FILL,
      textColor: TEXT_BLACK,
      fontStyle: 'bold',
      fontSize: 8.2,
      halign: 'center',
      valign: 'middle',
      lineColor: BORDER_BLACK,
      lineWidth: 0.3,
    },
    styles: {
      font: 'helvetica',
      fontSize: 8.1,
      textColor: TEXT_BLACK,
      lineColor: BORDER_BLACK,
      lineWidth: 0.3,
      cellPadding: { top: 2, right: 2, bottom: 2, left: 2 },
      valign: 'top',
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 60, halign: 'left' },
      2: { cellWidth: 21, halign: 'center' },
      3: { cellWidth: 25, halign: 'right' },
      4: { cellWidth: 17, halign: 'right' },
      5: { cellWidth: 12, halign: 'center' },
      6: { cellWidth: 12, halign: 'right' },
      7: { cellWidth: 25, halign: 'right' },
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  nextY = (doc as any).lastAutoTable.finalY;

  // Amount in Words + Company PAN
  autoTable(doc, {
    startY: nextY,
    margin: { left: marginX, right: marginX },
    tableWidth: contentW,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.1,
      textColor: TEXT_BLACK,
      lineColor: BORDER_BLACK,
      lineWidth: 0.3,
      cellPadding: { top: 2.2, right: 2.5, bottom: 2.2, left: 2.5 },
      valign: 'top',
    },
    columnStyles: {
      0: { cellWidth: contentW * 0.62 },
      1: { cellWidth: contentW * 0.38 },
    },
    body: [
      [
        `Amount Chargeable (in words)\n${totals.fullInWords}`,
        `Company's PAN : ${companyPan}`,
      ],
    ],
    didDrawCell: (data) => {
      if (data.section === 'body' && data.row.index === 0 && data.column.index === 0) {
        doc.setFillColor(255, 255, 255);
        doc.rect(
          data.cell.x + 0.3,
          data.cell.y + 0.3,
          data.cell.width - 0.6,
          data.cell.height - 0.6,
          'F'
        );
        const cellX = data.cell.x + 2.5;
        let cursorY = data.cell.y + 4.8;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        doc.setTextColor(...TEXT_BLACK);
        doc.text('Amount Chargeable (in words)', cellX, cursorY);
        cursorY += 3.8;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(...TEXT_BLACK);
        const wrapped = doc.splitTextToSize(totals.fullInWords, data.cell.width - 5);
        wrapped.forEach((wl: string) => {
          doc.text(wl, cellX, cursorY);
          cursorY += 3.6;
        });
      }
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  nextY = (doc as any).lastAutoTable.finalY;

  // Declaration + Authorised Signatory Box
  autoTable(doc, {
    startY: nextY,
    margin: { left: marginX, right: marginX },
    tableWidth: contentW,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      textColor: TEXT_BLACK,
      lineColor: BORDER_BLACK,
      lineWidth: 0.3,
      cellPadding: 2.5,
      minCellHeight: 22,
      valign: 'top',
    },
    columnStyles: {
      0: { cellWidth: contentW * 0.62 },
      1: { cellWidth: contentW * 0.38 },
    },
    body: [['', '']],
    didDrawCell: (data) => {
      if (data.section === 'body' && data.row.index === 0) {
        if (data.column.index === 0) {
          const x = data.cell.x + 2.5;
          let y = data.cell.y + 4.5;
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7.8);
          doc.setTextColor(...TEXT_BLACK);
          doc.text('Declaration', x, y);
          y += 3.8;
          const decl =
            'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.';
          const wrapped = doc.splitTextToSize(decl, data.cell.width - 5);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8);
          doc.setTextColor(...TEXT_BLACK);
          wrapped.forEach((wl: string) => {
            doc.text(wl, x, y);
            y += 3.5;
          });
          doc.setFont('helvetica', 'italic');
          doc.setTextColor(...TEXT_BLACK);
          doc.text(
            'E. & O.E',
            data.cell.x + data.cell.width - 2.5,
            data.cell.y + data.cell.height - 2.5,
            { align: 'right' }
          );
        } else {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.2);
          doc.setTextColor(...TEXT_BLACK);
          doc.text(
            `for ${companyName}`,
            data.cell.x + data.cell.width - 2.5,
            data.cell.y + 5,
            { align: 'right' }
          );
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.4);
          doc.setTextColor(...TEXT_BLACK);
          doc.text(
            'Authorised Signatory',
            data.cell.x + data.cell.width - 2.5,
            data.cell.y + data.cell.height - 3,
            { align: 'right' }
          );
        }
      }
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  nextY = (doc as any).lastAutoTable.finalY;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...TEXT_BLACK);
  doc.text('This is a Computer Generated Document', 105, Math.min(286, nextY + 5), {
    align: 'center',
  });

  // =========================================================================
  // PAGE 2 — DELIVERY SCHEDULE ADDENDUM (Clean Black Document + Red Master Wordmark)
  // =========================================================================
  doc.addPage();
  const page2StartY = drawPoHeaderBanner(
    doc,
    marginX,
    contentW,
    companyName,
    'DELIVERY SCHEDULE ADDENDUM',
    'Supplier Dispatch & Schedule Compliance',
    po.poNumber,
    logoDataUrl
  );

  // Top 3-column metadata box
  autoTable(doc, {
    startY: page2StartY,
    margin: { left: marginX, right: marginX },
    tableWidth: contentW,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.2,
      textColor: TEXT_BLACK,
      lineColor: BORDER_BLACK,
      lineWidth: 0.3,
      cellPadding: { top: 2, right: 2.5, bottom: 2, left: 2.5 },
      valign: 'top',
    },
    columnStyles: {
      0: { cellWidth: contentW * 0.35 },
      1: { cellWidth: contentW * 0.33 },
      2: { cellWidth: contentW * 0.32 },
    },
    body: [
      [
        `Purchase Order No.\n${po.poNumber}`,
        `Supplier\n${po.supplier}`,
        `PO Date\n${formatPoDisplayDate(po.orderDate)}`,
      ],
    ],
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let page2Y = (doc as any).lastAutoTable.finalY + 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...TEXT_BLACK);
  doc.text(
    'Supplier shall deliver the material strictly as per the following delivery schedule.',
    marginX,
    page2Y
  );
  page2Y += 2.5;

  const scheduleRows = resolvePoScheduleRows(po);

  autoTable(doc, {
    startY: page2Y,
    margin: { left: marginX, right: marginX },
    tableWidth: contentW,
    theme: 'grid',
    head: [['Item Code', 'Item Name', 'Delivery Date', 'Scheduled Quantity']],
    body: scheduleRows.map((s) => [
      s.itemCode,
      s.itemName,
      formatPoDisplayDate(s.deliveryDate),
      formatIndianNumber(s.scheduledQty),
    ]),
    headStyles: {
      fillColor: HEADER_FILL,
      textColor: TEXT_BLACK,
      fontStyle: 'bold',
      fontSize: 8.3,
      halign: 'center',
      lineColor: BORDER_BLACK,
      lineWidth: 0.3,
    },
    styles: {
      font: 'helvetica',
      fontSize: 8.2,
      textColor: TEXT_BLACK,
      lineColor: BORDER_BLACK,
      lineWidth: 0.3,
      cellPadding: { top: 2.2, right: 2.5, bottom: 2.2, left: 2.5 },
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 46, halign: 'left' },
      1: { cellWidth: 64, halign: 'left' },
      2: { cellWidth: 36, halign: 'center' },
      3: { cellWidth: 36, halign: 'right' },
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  page2Y = (doc as any).lastAutoTable.finalY + 6;

  // Delivery Compliance Box
  autoTable(doc, {
    startY: page2Y,
    margin: { left: marginX, right: marginX },
    tableWidth: contentW,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.2,
      textColor: TEXT_BLACK,
      lineColor: BORDER_BLACK,
      lineWidth: 0.3,
      cellPadding: { top: 3, right: 3, bottom: 3, left: 3 },
    },
    body: [
      [
        [
          'Delivery Compliance',
          '   1. Supplier shall adhere to the above delivery schedule.',
          '   2. Any delay must be communicated in advance.',
          '   3. Partial deliveries shall be accepted only as per this addendum.',
          '   4. This Delivery Schedule Addendum forms an integral part of the Purchase Order.',
        ].join('\n'),
      ],
    ],
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  page2Y = (doc as any).lastAutoTable.finalY + 9;

  // Signature Footer Box
  autoTable(doc, {
    startY: page2Y,
    margin: { left: marginX, right: marginX },
    tableWidth: contentW,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.3,
      textColor: TEXT_BLACK,
      lineColor: BORDER_BLACK,
      lineWidth: 0.3,
      minCellHeight: 16,
      halign: 'center',
      valign: 'bottom',
    },
    columnStyles: {
      0: { cellWidth: contentW / 2 },
      1: { cellWidth: contentW / 2 },
    },
    body: [
      ['___________________________\nPurchase Manager', '___________________________\nSupplier Acceptance'],
    ],
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  page2Y = (doc as any).lastAutoTable.finalY + 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...TEXT_BLACK);
  doc.text(`Delivery Schedule Addendum attached to Purchase Order ${po.poNumber}`, 105, page2Y, {
    align: 'center',
  });

  return doc;
}

export async function downloadPurchaseOrderPdf(po: PurchaseOrder): Promise<void> {
  const logoDataUrl = await preloadMasterLogoDataUrl();
  const doc = buildPurchaseOrderPdf(po, logoDataUrl);
  const safeName = po.poNumber.replace(/[^A-Za-z0-9_-]+/g, '_');
  doc.save(`${safeName}.pdf`);
}
