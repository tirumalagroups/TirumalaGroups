/**
 * New Invoice / Invoice Reports (1 Dec 2026): the sample invoice (CHanges/Invoice.pdf) worked out
 * again, candy rate, CGST+SGST / IGST, round off, words, financial-year numbers, the A4 print and saving.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const fake = vi.hoisted(() => ({ db: null as any }));

vi.mock('../lib/supabase', async () => {
  const { createFakeSupabase } = await import('./helpers/fakeSupabase');
  fake.db = createFakeSupabase();
  return {
    supabase: fake.db.client, rawSupabase: fake.db.client, default: fake.db.client,
    resolveSchemaAndTable: (t: string) => ({ schema: 'itr', table: t }), supabaseHelpers: {}
  };
});

import {
  InvoiceItem, candyToUnitRate, computeInvoiceTotals, financialYear, formatInvoiceNo, fromGstin, inrInWords,
  invoiceDate, isValidGstin, itemAmount, nextInvoiceSeq, taxTypeFor,
} from '../services/invoiceCalc';
import { buildInvoiceHtml, PrintableInvoice, qrSvg } from '../utils/invoicePrint';
import { cancelInvoice, createInvoice, updateInvoice, InvoiceCompany, InvoiceInput } from '../lib/invoiceDB';

const cotton = (over: Partial<InvoiceItem> = {}): InvoiceItem => ({
  description: 'COTTON BALES', hsn: '52010015', qty: 184, unit: 'QTL', rateMode: 'unit', candyRate: 0, rate: 18446.72, gstRate: 5, ...over,
});

describe('The sample invoice, worked out again', () => {
  it('184 QTL x 18,446.72 = 33,94,196.48; CGST and SGST 84,854.91 each; rounded off (-)0.30; total 35,63,906', () => {
    expect(itemAmount(cotton())).toBe(3394196.48);
    const t = computeInvoiceTotals([cotton()], 'CGST_SGST');
    expect(t).toMatchObject({ totalQty: 184, taxable: 3394196.48, cgst: 84854.91, sgst: 84854.91, igst: 0, tax: 169709.82, roundOff: -0.3, grandTotal: 3563906 });
    expect(t.hsnRows).toEqual([{ hsn: '52010015', gstRate: 5, taxable: 3394196.48, cgst: 84854.91, sgst: 84854.91, igst: 0, tax: 169709.82 }]);
  });

  it('amounts in words as printed on the sample', () => {
    expect(inrInWords(3563906)).toBe('INR Thirty Five Lakh Sixty Three Thousand Nine Hundred Six Only');
    expect(inrInWords(169709.82)).toBe('INR One Lakh Sixty Nine Thousand Seven Hundred Nine and Eighty Two paise Only');
  });

  it('candy rate 65,600 gives 18,446.72 per QTL (x 0.2812), the same amount as the sample', () => {
    expect(candyToUnitRate(65600, 'QTL')).toBe(18446.72);
    expect(candyToUnitRate(65600, 'KGS')).toBe(184.4672);
    expect(candyToUnitRate(65600, 'BALES')).toBe(0);
    expect(itemAmount(cotton({ rateMode: 'candy', candyRate: 65600, rate: 0 }))).toBe(3394196.48);
  });

  it('another state: IGST 5% in one line, same total', () => {
    const t = computeInvoiceTotals([cotton()], 'IGST');
    expect(t).toMatchObject({ cgst: 0, sgst: 0, igst: 169709.82, tax: 169709.82, roundOff: -0.3, grandTotal: 3563906 });
  });

  it('CGST + SGST when the seller and the place of supply are in the same state, IGST otherwise', () => {
    expect(taxTypeFor('36', '36')).toBe('CGST_SGST');
    expect(taxTypeFor('36', '37')).toBe('IGST');
    expect(taxTypeFor('', '37')).toBe('CGST_SGST');
  });

  it('two HSN codes and rates: tax worked out per HSN and rate; round off upwards too', () => {
    const t = computeInvoiceTotals([
      cotton({ qty: 1, rate: 100.5 }),
      cotton({ hsn: '12072010', description: 'COTTON SEED', qty: 3, rate: 33.33, gstRate: 0 }),
    ], 'CGST_SGST');
    expect(t.hsnRows.map(r => `${r.hsn}|${r.taxable}|${r.cgst}|${r.sgst}`)).toEqual(['52010015|100.5|2.51|2.51', '12072010|99.99|0|0']);
    expect(t.beforeRound).toBe(205.51);
    expect(t.roundOff).toBe(0.49);
    expect(t.grandTotal).toBe(206);
  });
});

describe('Numbers, dates and GSTIN', () => {
  it('financial year runs 1 April to 31 March', () => {
    expect(financialYear('2026-11-29')).toBe('2026-27');
    expect(financialYear('2027-03-31')).toBe('2026-27');
    expect(financialYear('2027-04-01')).toBe('2027-28');
  });

  it('next number: carries on from the start number this year, starts at 1 next year, then one more than the highest', () => {
    const co = { start_number: 33, start_fy: '2026-27' };
    expect(nextInvoiceSeq(co, '2026-27', [])).toBe(33);
    expect(nextInvoiceSeq(co, '2027-28', [])).toBe(1);
    expect(nextInvoiceSeq(co, '2026-27', [33, 34, 36])).toBe(37);
  });

  it('printed number: plain, with a prefix, or with the year', () => {
    expect(formatInvoiceNo({}, '2026-27', 33)).toBe('33');
    expect(formatInvoiceNo({ invoice_prefix: 'TT/' }, '2026-27', 33)).toBe('TT/33');
    expect(formatInvoiceNo({ invoice_prefix: 'TT/', number_with_year: true }, '2026-27', 33)).toBe('TT/26-27/33');
  });

  it('GSTIN gives the state and PAN', () => {
    expect(isValidGstin('36AAQFT4671G1ZP')).toBe(true);
    expect(isValidGstin('36AGJPJ2352B1ZT')).toBe(true);
    expect(isValidGstin('36AAQFT4671G1Z')).toBe(false);
    expect(fromGstin('36AAQFT4671G1ZP')).toEqual({ stateCode: '36', stateName: 'TELANGANA', pan: 'AAQFT4671G' });
  });

  it('dates print as on the sample', () => {
    expect(invoiceDate('2026-11-29')).toBe('29-Nov-26');
    expect(invoiceDate(null)).toBe('');
  });
});

const seller = {
  name: 'SRI RAMANJANEYA COTTON TRADERS', address: '13-28, MAIN ROAD, JAGDEVPUR\nSIDDIPET DIST. PIN: 502281',
  gstin: '36AGJPJ2352B1ZT', state_name: 'TELANGANA', state_code: '36', pan: 'AGJPJ2352B', email: 'srct1972@gmail.com', jurisdiction: 'GAJWEL',
};
const buyer = {
  name: 'TIRUMALA TRADERS', address: '10-172, OPP BUS STAND, GAJWEL\nGAJWEL MANDAL, SIDDIPET DIST',
  gstin: '36AAQFT4671G1ZP', state_name: 'TELANGANA', state_code: '36',
};
const sample = (over: Partial<PrintableInvoice> = {}): PrintableInvoice => ({
  invoice_no: '33', invoice_date: '2026-11-29', seller, buyer, consignee: buyer, place_of_supply: 'TELANGANA', tax_type: 'CGST_SGST',
  irn: '65dc40607bd9217afa5358f092145c59d3fdaa82fdca7fae-a389541aa39befe0', ack_no: '112633799866270', ack_date: '2026-11-29',
  eway_bill_no: '1226 2908 5559', delivery_note: 'RST NO. 1667', payment_terms: 'SPOT & CASH', dispatch_doc_no: '33',
  delivery_note_date: '2026-11-29', dispatched_through: 'DIRECT', destination: 'GAJWEL', lr_rr_date: '2026-11-29', vehicle_no: 'TN88H3999',
  terms_of_delivery: 'LOT 10, 110 BALES - GW18455 TW 55 NW184.00\nCANDY RATE: 65600/-', items: [cotton()],
  bank: { holder_name: 'SRI RAMANJANEYA COTTON TRADERS', bank_name: 'UNION BANK OF INDIA NEW OD A/C 0040', account_no: '157415010000040', branch_ifsc: 'GAJWEL & UBIN0815748' },
  declaration: 'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.',
  ...over,
});

describe('A4 print', () => {
  it('has every part of the sample', () => {
    const html = buildInvoiceHtml(sample(), ['ORIGINAL']);
    for (const text of [
      'Tax Invoice', 'e-Invoice', 'IRN', '112633799866270', '29-Nov-26', 'SRI RAMANJANEYA COTTON TRADERS', 'Consignee (Ship to)',
      'Buyer (Bill to)', '36AAQFT4671G1ZP', 'Place of Supply', '1226 2908 5559', 'RST NO. 1667', 'SPOT &amp; CASH', 'TN88H3999',
      'CANDY RATE: 65600/-', 'COTTON BALES', '52010015', '184.00 QTL', '18,446.72', '33,94,196.48', '84,854.91', '(-)0.30',
      '35,63,906.00', 'INR Thirty Five Lakh Sixty Three Thousand Nine Hundred Six Only', '1,69,709.82', '2.50%',
      'INR One Lakh Sixty Nine Thousand Seven Hundred Nine and Eighty Two paise Only', 'AGJPJ2352B', 'UBIN0815748',
      'for SRI RAMANJANEYA COTTON TRADERS', 'Authorised Signatory', 'SUBJECT TO GAJWEL JURISDICTION',
      'This is a Computer Generated Invoice', 'ORIGINAL FOR RECIPIENT', 'size: A4 portrait',
    ]) expect(html).toContain(text);
    expect(html).not.toContain('IGST');
  });

  it('one page per copy; a preview says it is not saved', () => {
    const html = buildInvoiceHtml(sample(), ['ORIGINAL', 'DUPLICATE', 'TRIPLICATE']);
    expect(html.match(/class="page"/g)).toHaveLength(3);
    expect(html).toContain('DUPLICATE FOR TRANSPORTER');
    expect(html).toContain('TRIPLICATE FOR SUPPLIER');
    expect(buildInvoiceHtml(sample(), ['PREVIEW'])).toContain('PREVIEW - NOT SAVED');
  });

  it('IGST invoice prints the IGST column; no e-invoice block when there is no IRN', () => {
    const html = buildInvoiceHtml(sample({ tax_type: 'IGST', irn: '', ack_no: '', ack_date: null }), ['ORIGINAL']);
    expect(html).toContain('IGST');
    expect(html).not.toContain('CGST');
    expect(html).not.toContain('e-Invoice');
  });

  it('the QR prints from the signed QR text; typed text cannot break the page', () => {
    expect(qrSvg('')).toBe('');
    expect(qrSvg('eyJhbGciOiJSUzI1NiJ9.TEST')).toContain('<svg');
    const html = buildInvoiceHtml(sample({ signed_qr: 'eyJhbGciOiJSUzI1NiJ9.TEST', seller: { ...seller, name: 'A <B> & C' } }), ['ORIGINAL']);
    expect(html).toContain('<svg');
    expect(html).toContain('A &lt;B&gt; &amp; C');
    expect(html).not.toContain('A <B>');
  });
});

describe('Saving invoices', () => {
  const company: InvoiceCompany = {
    id: 'co1', ...seller, phone: '', invoice_prefix: '', number_with_year: false, start_number: 33, start_fy: '2026-27', is_active: true,
  };
  const input = (over: Partial<InvoiceInput> = {}): InvoiceInput => {
    const t = computeInvoiceTotals([cotton()], 'CGST_SGST');
    return {
      company_id: 'co1', invoice_date: '2026-11-29', seller, buyer_party_id: 'p1', buyer, consignee_party_id: 'p1', consignee: buyer,
      place_of_supply: 'TELANGANA', place_of_supply_code: '36', tax_type: 'CGST_SGST', irn: '', ack_no: '', ack_date: null, signed_qr: '',
      eway_bill_no: '', delivery_note: '', payment_terms: '', reference_no_date: '', other_references: '', buyer_order_no: '',
      buyer_order_date: null, dispatch_doc_no: '', delivery_note_date: '2026-11-29', dispatched_through: '', destination: '', lr_rr_no: '',
      lr_rr_date: null, vehicle_no: '', terms_of_delivery: '', items: [cotton()], total_qty: t.totalQty, taxable_value: t.taxable,
      cgst: t.cgst, sgst: t.sgst, igst: 0, round_off: t.roundOff, grand_total: t.grandTotal, bank: {}, declaration: '', ...over,
    };
  };

  beforeEach(() => fake.db.seed({ invoices: [], invoice_companies: [company] }));

  it('numbers carry on from 33 this year; Dispatch Doc No is the invoice number unless typed', async () => {
    const a = await createInvoice(input(), company, 'RAMESH');
    const b = await createInvoice(input({ dispatch_doc_no: 'D-9' }), company, 'RAMESH');
    expect([a.invoice_no, b.invoice_no]).toEqual(['33', '34']);
    expect(a).toMatchObject({ fy: '2026-27', invoice_seq: 33, dispatch_doc_no: '33', status: 'ACTIVE', created_by: 'RAMESH', grand_total: 3563906 });
    expect(b.dispatch_doc_no).toBe('D-9');
  });

  it('a new financial year starts again from 1', async () => {
    await createInvoice(input(), company, 'RAMESH');
    const next = await createInvoice(input({ invoice_date: '2027-04-01' }), company, 'RAMESH');
    expect(next).toMatchObject({ fy: '2027-28', invoice_seq: 1, invoice_no: '1' });
  });

  it('an edit keeps the number and the year; a cancelled invoice keeps its number and cannot be changed', async () => {
    const a = await createInvoice(input(), company, 'RAMESH');
    await expect(updateInvoice(a.id, input({ invoice_date: '2027-04-02' }), a, 'ADMIN')).rejects.toThrow(/financial year 2026-27/);
    const edited = await updateInvoice(a.id, input({ vehicle_no: 'TN88H3999' }), a, 'ADMIN');
    expect(edited).toMatchObject({ invoice_no: '33', vehicle_no: 'TN88H3999', updated_by: 'ADMIN' });
    await cancelInvoice(a.id, 'WRONG PARTY', 'ADMIN');
    const row = fake.db.tables.invoices.find((r: any) => r.id === a.id);
    expect(row).toMatchObject({ status: 'CANCELLED', cancel_reason: 'WRONG PARTY', cancelled_by: 'ADMIN', invoice_no: '33' });
    await expect(updateInvoice(a.id, input(), row, 'ADMIN')).rejects.toThrow(/cancelled/);
    const after = await createInvoice(input(), company, 'RAMESH');
    expect(after.invoice_no).toBe('34');
  });
});
