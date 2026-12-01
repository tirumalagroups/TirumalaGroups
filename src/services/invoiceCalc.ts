/**
 * INVOICE CALCULATIONS (New Invoice / Invoice Reports), pure functions only.
 *
 *  - Amount of a goods row = quantity x rate (paise kept).
 *  - The rate can be typed per unit, or worked out from the candy rate:
 *      rate per quintal = candy rate x 0.2812   (1 candy = 355.62 kg; 65,600 x 0.2812 = 18,446.72)
 *      rate per kg      = candy rate x 0.002812
 *  - GST: seller and place of supply in the same state -> CGST + SGST (half the rate each);
 *    different states -> IGST (the full rate). Worked out per HSN and rate, rounded to paise.
 *  - Grand total is rounded to the nearest rupee; the difference is shown as "Rounded Off".
 *  - Invoice numbers run per company and financial year (1 April to 31 March) and start again
 *    from 1 each year. Cancelled invoices keep their number.
 */
import { amountInWords } from '../utils/cdReceiptPrint';

export type TaxType = 'CGST_SGST' | 'IGST';
export type RateMode = 'unit' | 'candy';

export interface InvoiceItem {
  description: string;
  hsn: string;
  qty: number;
  unit: string;
  rateMode: RateMode;
  candyRate: number;
  rate: number;
  gstRate: number; // % in all (5 = CGST 2.5 + SGST 2.5, or IGST 5)
}

export interface HsnRow {
  hsn: string;
  gstRate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  tax: number;
}

export interface InvoiceTotals {
  totalQty: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  tax: number;
  beforeRound: number;
  roundOff: number;
  grandTotal: number;
  hsnRows: HsnRow[];
}

export const UNITS = ['QTL', 'KGS', 'BALES', 'NOS', 'TON', 'LTR', 'MTR', 'BAGS'];
export const DEFAULT_GST_RATE = 5;
export const CANDY_FACTORS: Record<string, number> = { QTL: 0.2812, KGS: 0.002812 };
export const DEFAULT_DECLARATION =
  'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.';

/** GST state codes */
export const GST_STATES: { code: string; name: string }[] = [
  { code: '01', name: 'JAMMU AND KASHMIR' }, { code: '02', name: 'HIMACHAL PRADESH' }, { code: '03', name: 'PUNJAB' },
  { code: '04', name: 'CHANDIGARH' }, { code: '05', name: 'UTTARAKHAND' }, { code: '06', name: 'HARYANA' },
  { code: '07', name: 'DELHI' }, { code: '08', name: 'RAJASTHAN' }, { code: '09', name: 'UTTAR PRADESH' },
  { code: '10', name: 'BIHAR' }, { code: '11', name: 'SIKKIM' }, { code: '12', name: 'ARUNACHAL PRADESH' },
  { code: '13', name: 'NAGALAND' }, { code: '14', name: 'MANIPUR' }, { code: '15', name: 'MIZORAM' },
  { code: '16', name: 'TRIPURA' }, { code: '17', name: 'MEGHALAYA' }, { code: '18', name: 'ASSAM' },
  { code: '19', name: 'WEST BENGAL' }, { code: '20', name: 'JHARKHAND' }, { code: '21', name: 'ODISHA' },
  { code: '22', name: 'CHHATTISGARH' }, { code: '23', name: 'MADHYA PRADESH' }, { code: '24', name: 'GUJARAT' },
  { code: '26', name: 'DADRA AND NAGAR HAVELI AND DAMAN AND DIU' }, { code: '27', name: 'MAHARASHTRA' },
  { code: '29', name: 'KARNATAKA' }, { code: '30', name: 'GOA' }, { code: '31', name: 'LAKSHADWEEP' },
  { code: '32', name: 'KERALA' }, { code: '33', name: 'TAMIL NADU' }, { code: '34', name: 'PUDUCHERRY' },
  { code: '35', name: 'ANDAMAN AND NICOBAR ISLANDS' }, { code: '36', name: 'TELANGANA' },
  { code: '37', name: 'ANDHRA PRADESH' }, { code: '38', name: 'LADAKH' }, { code: '97', name: 'OTHER TERRITORY' },
];

export const stateName = (code: string): string => GST_STATES.find(s => s.code === code)?.name || '';

/** Round to paise; halves go away from zero. */
export const round2 = (v: number): number => {
  const n = Number(v) || 0;
  const sign = n < 0 ? -1 : 1;
  return (sign * Math.round((Math.abs(n) + 1e-9) * 100)) / 100;
};
const round3 = (v: number): number => Math.round(((Number(v) || 0) + 1e-9) * 1000) / 1000;
const round4 = (v: number): number => Math.round(((Number(v) || 0) + 1e-9) * 10000) / 10000;

/** Rate for one unit from the candy rate (QTL: x 0.2812, KGS: x 0.002812). 0 for other units. */
export function candyToUnitRate(candyRate: number, unit: string): number {
  const f = CANDY_FACTORS[String(unit || '').toUpperCase()];
  if (!f) return 0;
  return unit.toUpperCase() === 'KGS' ? round4(candyRate * f) : round2(candyRate * f);
}

/** The rate actually used for a row */
export function itemRate(item: InvoiceItem): number {
  return item.rateMode === 'candy' ? candyToUnitRate(Number(item.candyRate) || 0, item.unit) : Number(item.rate) || 0;
}

export function itemAmount(item: InvoiceItem): number {
  return round2((Number(item.qty) || 0) * itemRate(item));
}

/** Same state for seller and place of supply -> CGST + SGST; otherwise IGST. */
export function taxTypeFor(sellerStateCode: string, placeOfSupplyCode: string): TaxType {
  if (!sellerStateCode || !placeOfSupplyCode) return 'CGST_SGST';
  return sellerStateCode === placeOfSupplyCode ? 'CGST_SGST' : 'IGST';
}

export function computeInvoiceTotals(items: InvoiceItem[], taxType: TaxType): InvoiceTotals {
  const groups = new Map<string, HsnRow>();
  let totalQty = 0;
  for (const it of items || []) {
    const amount = itemAmount(it);
    totalQty = round3(totalQty + (Number(it.qty) || 0));
    const gstRate = Number(it.gstRate) || 0;
    const key = `${String(it.hsn || '').trim()}|${gstRate}`;
    const g = groups.get(key) || { hsn: String(it.hsn || '').trim(), gstRate, taxable: 0, cgst: 0, sgst: 0, igst: 0, tax: 0 };
    g.taxable = round2(g.taxable + amount);
    groups.set(key, g);
  }
  const hsnRows = Array.from(groups.values()).map(g => {
    if (taxType === 'IGST') {
      const igst = round2(g.taxable * g.gstRate / 100);
      return { ...g, cgst: 0, sgst: 0, igst, tax: igst };
    }
    const half = round2(g.taxable * (g.gstRate / 2) / 100);
    return { ...g, cgst: half, sgst: half, igst: 0, tax: round2(half * 2) };
  });
  const sum = (f: (r: HsnRow) => number) => round2(hsnRows.reduce((a, r) => a + f(r), 0));
  const taxable = sum(r => r.taxable);
  const cgst = sum(r => r.cgst);
  const sgst = sum(r => r.sgst);
  const igst = sum(r => r.igst);
  const tax = round2(cgst + sgst + igst);
  const beforeRound = round2(taxable + tax);
  const grandTotal = Math.round(beforeRound);
  return { totalQty, taxable, cgst, sgst, igst, tax, beforeRound, roundOff: round2(grandTotal - beforeRound), grandTotal, hsnRows };
}

/** "INR Thirty Five Lakh Sixty Three Thousand Nine Hundred Six Only" (paise: "... and Eighty Two paise Only") */
export function inrInWords(amount: number): string {
  return amountInWords(amount).replace(/^Rupees /, 'INR ').replace(/ Paise Only$/, ' paise Only');
}

/** Financial year of a date: 1 April to 31 March, e.g. 2026-11-29 -> "2026-27" */
export function financialYear(isoDate: string): string {
  const [y, m] = String(isoDate || '').split('-').map(Number);
  if (!y || !m) return '';
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** "26-27" from "2026-27" */
export const shortFy = (fy: string): string => (fy ? `${fy.slice(2, 4)}-${fy.slice(5, 7)}` : '');

export interface NumberSettings {
  invoice_prefix?: string | null;
  number_with_year?: boolean | null;
  start_number?: number | null;
  start_fy?: string | null;
}

/** Next number for a company in a financial year: one more than the highest used; else the start number. */
export function nextInvoiceSeq(company: NumberSettings, fy: string, usedSeqs: number[]): number {
  const used = (usedSeqs || []).filter(n => Number.isFinite(n) && n > 0);
  if (used.length) return Math.max(...used) + 1;
  const start = Number(company.start_number) || 1;
  return company.start_fy && company.start_fy === fy ? Math.max(1, Math.floor(start)) : 1;
}

/** Printed number: prefix + (year/) + number, e.g. "33", "TT/33" or "TT/26-27/33" */
export function formatInvoiceNo(company: NumberSettings, fy: string, seq: number): string {
  const prefix = String(company.invoice_prefix || '').trim();
  return `${prefix}${company.number_with_year ? `${shortFy(fy)}/` : ''}${seq}`;
}

/** GSTIN shape check: 2-digit state code, PAN (10), entity number, Z, check character */
export const isValidGstin = (gstin: string): boolean =>
  /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(String(gstin || '').trim().toUpperCase());

/** State code and PAN read from a GSTIN (empty when it does not look like one) */
export function fromGstin(gstin: string): { stateCode: string; stateName: string; pan: string } {
  const g = String(gstin || '').trim().toUpperCase();
  if (g.length < 12 || !/^[0-9]{2}/.test(g)) return { stateCode: '', stateName: '', pan: '' };
  const code = g.slice(0, 2);
  return { stateCode: code, stateName: stateName(code), pan: g.slice(2, 12) };
}

/** Indian number format with 2 decimals: 33,94,196.48 */
export const inr = (v: number): string =>
  (Number.isFinite(v) ? v : 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Quantity with up to 3 decimals, at least 2: 184.00 */
export const qtyText = (v: number): string =>
  (Number.isFinite(v) ? v : 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 3 });

/** dd-Mmm-yy, as on the sample invoice: 29-Nov-26 */
export function invoiceDate(iso?: string | null): string {
  if (!iso) return '';
  const [y, m, d] = String(iso).split('T')[0].split('-').map(Number);
  if (!y || !m || !d) return '';
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1];
  return `${String(d).padStart(2, '0')}-${mon}-${String(y % 100).padStart(2, '0')}`;
}
