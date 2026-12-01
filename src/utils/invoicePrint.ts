/**
 * A4 print of a tax invoice, laid out like the sample (CHanges/Invoice.pdf):
 * title and e-invoice block, seller / consignee / buyer on the left, the invoice details grid on the
 * right, the goods table with taxes and round off, amount in words, the HSN tax table, PAN,
 * declaration, bank details and the signatory box. One page per copy (Original / Duplicate / Triplicate).
 */
import qrcode from 'qrcode-generator';
import {
  InvoiceItem, computeInvoiceTotals, inrInWords, inr, qtyText, invoiceDate, itemAmount, itemRate, TaxType,
} from '../services/invoiceCalc';
import type { PartySnapshot, BankSnapshot } from '../lib/invoiceDB';

export const INVOICE_COPIES = [
  { key: 'ORIGINAL', label: 'ORIGINAL FOR RECIPIENT' },
  { key: 'DUPLICATE', label: 'DUPLICATE FOR TRANSPORTER' },
  { key: 'TRIPLICATE', label: 'TRIPLICATE FOR SUPPLIER' },
] as const;

export interface PrintableInvoice {
  invoice_no: string;
  invoice_date: string;
  status?: string;
  seller: PartySnapshot;
  buyer: PartySnapshot;
  consignee: PartySnapshot;
  place_of_supply: string;
  tax_type: TaxType;
  irn?: string;
  ack_no?: string;
  ack_date?: string | null;
  signed_qr?: string;
  eway_bill_no?: string;
  delivery_note?: string;
  payment_terms?: string;
  reference_no_date?: string;
  other_references?: string;
  buyer_order_no?: string;
  buyer_order_date?: string | null;
  dispatch_doc_no?: string;
  delivery_note_date?: string | null;
  dispatched_through?: string;
  destination?: string;
  lr_rr_no?: string;
  lr_rr_date?: string | null;
  vehicle_no?: string;
  terms_of_delivery?: string;
  items: InvoiceItem[];
  bank?: Partial<BankSnapshot>;
  declaration?: string;
}

const esc = (v: unknown): string =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const lines = (v: unknown): string => esc(v).replace(/\r?\n/g, '<br>');

/** QR code of the signed QR text from the e-invoice portal, as an inline SVG ('' when none or too long) */
export function qrSvg(text: string): string {
  const t = String(text || '').trim();
  if (!t) return '';
  for (const level of ['M', 'L'] as const) {
    try {
      const qr = qrcode(0, level);
      qr.addData(t);
      qr.make();
      return qr.createSvgTag({ cellSize: 2, margin: 0, scalable: true });
    } catch {
      // too long for this level: try the next
    }
  }
  return '';
}

const partyBlock = (title: string, p: PartySnapshot, extra = ''): string => `
  ${title ? `<div class="lbl">${esc(title)}</div>` : ''}
  <div class="pname">${esc(p?.name)}</div>
  <div>${lines(p?.address)}</div>
  ${p?.gstin ? `<div><span class="k">GSTIN/UIN</span>: ${esc(p.gstin)}</div>` : ''}
  ${p?.state_name ? `<div><span class="k">State Name</span>: ${esc(p.state_name)}${p.state_code ? `, Code : ${esc(p.state_code)}` : ''}</div>` : ''}
  ${extra}`;

const cell = (label: string, value: string, extraClass = ''): string =>
  `<td class="dc ${extraClass}"><div class="lbl">${esc(label)}</div><div class="val">${value}</div></td>`;

function onePage(inv: PrintableInvoice, copyLabel: string): string {
  const t = computeInvoiceTotals(inv.items, inv.tax_type);
  const igst = inv.tax_type === 'IGST';
  const qr = qrSvg(inv.signed_qr || '');
  const hasEinvoice = !!(inv.irn || inv.ack_no || qr);
  const seller = inv.seller || ({} as PartySnapshot);
  const bank = inv.bank || {};
  const units = Array.from(new Set(inv.items.map(i => i.unit).filter(Boolean)));
  const totalQty = units.length === 1 ? `${qtyText(t.totalQty)} ${esc(units[0])}` : qtyText(t.totalQty);

  const itemRows = inv.items.map((it, i) => `
    <tr class="item">
      <td class="c">${i + 1}</td>
      <td class="desc"><b>${esc(it.description)}</b></td>
      <td class="c">${esc(it.hsn)}</td>
      <td class="r"><b>${qtyText(Number(it.qty) || 0)} ${esc(it.unit)}</b></td>
      <td class="r">${inr(itemRate(it))}</td>
      <td class="c">${esc(it.unit)}</td>
      <td class="r"><b>${inr(itemAmount(it))}</b></td>
    </tr>`).join('');

  const taxLines = (igst
    ? [['IGST', t.igst]]
    : [['SGST', t.sgst], ['CGST', t.cgst]]) as [string, number][];
  const roundLess = t.roundOff < 0;
  const taxRows = `
    <tr class="tax">
      <td></td>
      <td class="desc">
        <div class="taxnames">${taxLines.map(([n]) => `<div>${n}</div>`).join('')}
          ${t.roundOff !== 0 ? `<div class="ro">${roundLess ? '<span class="less">Less :</span>' : ''}ROUNDED OFF</div>` : ''}</div>
      </td>
      <td></td><td></td><td></td><td></td>
      <td class="r"><div class="taxnames">${taxLines.map(([, v]) => `<div>${inr(v)}</div>`).join('')}
        ${t.roundOff !== 0 ? `<div>${roundLess ? '(-)' : ''}${inr(Math.abs(t.roundOff))}</div>` : ''}</div></td>
    </tr>`;

  const hsnHead = igst
    ? `<tr><th rowspan="2">HSN/SAC</th><th rowspan="2">Taxable<br>Value</th><th colspan="2">IGST</th><th rowspan="2">Total<br>Tax Amount</th></tr>
       <tr><th>Rate</th><th>Amount</th></tr>`
    : `<tr><th rowspan="2">HSN/SAC</th><th rowspan="2">Taxable<br>Value</th><th colspan="2">CGST</th><th colspan="2">SGST/UTGST</th><th rowspan="2">Total<br>Tax Amount</th></tr>
       <tr><th>Rate</th><th>Amount</th><th>Rate</th><th>Amount</th></tr>`;
  const pct = (v: number) => `${v.toFixed(2)}%`;
  const hsnBody = t.hsnRows.map(r => igst
    ? `<tr><td>${esc(r.hsn)}</td><td class="r">${inr(r.taxable)}</td><td class="r">${pct(r.gstRate)}</td><td class="r">${inr(r.igst)}</td><td class="r">${inr(r.tax)}</td></tr>`
    : `<tr><td>${esc(r.hsn)}</td><td class="r">${inr(r.taxable)}</td><td class="r">${pct(r.gstRate / 2)}</td><td class="r">${inr(r.cgst)}</td><td class="r">${pct(r.gstRate / 2)}</td><td class="r">${inr(r.sgst)}</td><td class="r">${inr(r.tax)}</td></tr>`).join('');
  const hsnTotal = igst
    ? `<tr class="tot"><td class="r">Total</td><td class="r">${inr(t.taxable)}</td><td></td><td class="r">${inr(t.igst)}</td><td class="r">${inr(t.tax)}</td></tr>`
    : `<tr class="tot"><td class="r">Total</td><td class="r">${inr(t.taxable)}</td><td></td><td class="r">${inr(t.cgst)}</td><td></td><td class="r">${inr(t.sgst)}</td><td class="r">${inr(t.tax)}</td></tr>`;

  const placeLine = inv.place_of_supply ? `<div><span class="k">Place of Supply</span>: ${esc(inv.place_of_supply)}</div>` : '';

  return `
  <div class="page">
    ${inv.status === 'CANCELLED' ? '<div class="cancelled">CANCELLED</div>' : ''}
    <div class="copy">${esc(copyLabel)}</div>
    <div class="top">
      <div class="top-left">
        <div class="title">Tax Invoice</div>
        ${hasEinvoice ? `<table class="ein">
          ${inv.irn ? `<tr><td class="k">IRN</td><td>: <b>${esc(inv.irn)}</b></td></tr>` : ''}
          ${inv.ack_no ? `<tr><td class="k">Ack No.</td><td>: <b>${esc(inv.ack_no)}</b></td></tr>` : ''}
          ${inv.ack_date ? `<tr><td class="k">Ack Date</td><td>: <b>${esc(invoiceDate(inv.ack_date))}</b></td></tr>` : ''}
        </table>` : ''}
      </div>
      ${hasEinvoice ? `<div class="top-right"><div class="einv">e-Invoice</div>${qr ? `<div class="qr">${qr}</div>` : ''}</div>` : ''}
    </div>

    <table class="box head">
      <tr>
        <td class="parties" rowspan="8">
          <div class="pblock seller">
            ${partyBlock('', seller, seller.email ? `<div><span class="k">E-Mail</span> : ${esc(seller.email)}</div>` : '')}
          </div>
          <div class="pblock">${partyBlock('Consignee (Ship to)', inv.consignee)}</div>
          <div class="pblock last">${partyBlock('Buyer (Bill to)', inv.buyer, placeLine)}</div>
        </td>
        <td class="dc"><div class="split"><div><div class="lbl">Invoice No.</div><div class="val"><b>${esc(inv.invoice_no)}</b></div></div>
          <div><div class="lbl">e-Way Bill No.</div><div class="val"><b>${esc(inv.eway_bill_no)}</b></div></div></div></td>
        ${cell('Dated', `<b>${esc(invoiceDate(inv.invoice_date))}</b>`)}
      </tr>
      <tr>${cell('Delivery Note', `<b>${esc(inv.delivery_note)}</b>`)}${cell('Mode/Terms of Payment', `<b>${esc(inv.payment_terms)}</b>`)}</tr>
      <tr>${cell('Reference No. & Date.', `<b>${esc(inv.reference_no_date)}</b>`)}${cell('Other References', `<b>${esc(inv.other_references)}</b>`)}</tr>
      <tr>${cell("Buyer's Order No.", `<b>${esc(inv.buyer_order_no)}</b>`)}${cell('Dated', `<b>${esc(invoiceDate(inv.buyer_order_date))}</b>`)}</tr>
      <tr>${cell('Dispatch Doc No.', `<b>${esc(inv.dispatch_doc_no)}</b>`)}${cell('Delivery Note Date', `<b>${esc(invoiceDate(inv.delivery_note_date))}</b>`)}</tr>
      <tr>${cell('Dispatched through', `<b>${esc(inv.dispatched_through)}</b>`)}${cell('Destination', `<b>${esc(inv.destination)}</b>`)}</tr>
      <tr>${cell('Bill of Lading/LR-RR No.', `<b>${esc(inv.lr_rr_no)}${inv.lr_rr_date ? `${inv.lr_rr_no ? '<br>' : ''}dt. ${esc(invoiceDate(inv.lr_rr_date))}` : ''}</b>`)}${cell('Motor Vehicle No.', `<b>${esc(inv.vehicle_no)}</b>`)}</tr>
      <tr><td class="dc terms" colspan="2"><div class="lbl">Terms of Delivery</div><div class="val"><b>${lines(inv.terms_of_delivery)}</b></div></td></tr>
    </table>

    <table class="box goods">
      <colgroup><col style="width:5%"><col style="width:41%"><col style="width:11%"><col style="width:12%"><col style="width:11%"><col style="width:5%"><col style="width:15%"></colgroup>
      <tr class="gh"><th>Sl<br>No.</th><th>Description of Goods</th><th>HSN/SAC</th><th>Quantity</th><th>Rate</th><th>per</th><th>Amount</th></tr>
      ${itemRows}
      ${taxRows}
      <tr class="filler"><td style="height:${Math.max(6, 30 - 7 * (inv.items.length - 1))}mm"></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
      <tr class="gt"><td></td><td class="r">Total</td><td></td><td class="r"><b>${totalQty}</b></td><td></td><td></td><td class="r big"><b>&#8377; ${inr(t.grandTotal)}</b></td></tr>
    </table>

    <table class="box words"><tr><td>
      <div class="row2"><span>Amount Chargeable (in words)</span><span>E. &amp; O.E</span></div>
      <div class="w"><b>${esc(inrInWords(t.grandTotal))}</b></div>
    </td></tr></table>

    <table class="box hsn">${hsnHead}${hsnBody}${hsnTotal}</table>

    <table class="box words"><tr><td>Tax Amount (in words) : <b>${esc(inrInWords(t.tax))}</b></td></tr></table>

    <table class="box foot">
      <tr>
        <td class="fl">
          ${seller.pan ? `<div class="pan"><span class="k">Company's PAN</span> : <b>${esc(seller.pan)}</b></div>` : ''}
          <div class="decl"><u>Declaration</u><br>${lines(inv.declaration)}</div>
        </td>
        <td class="fr">
          ${(bank.bank_name || bank.account_no) ? `<div class="bank"><div>Company's Bank Details</div>
            <table>
              <tr><td>A/c Holder's Name</td><td>: <b>${esc(bank.holder_name)}</b></td></tr>
              <tr><td>Bank Name</td><td>: <b>${esc(bank.bank_name)}</b></td></tr>
              <tr><td>A/c No.</td><td>: <b>${esc(bank.account_no)}</b></td></tr>
              <tr><td>Branch &amp; IFS Code</td><td>: <b>${esc(bank.branch_ifsc)}</b></td></tr>
            </table></div>` : ''}
          <div class="sign"><div class="for"><b>for ${esc(seller.name)}</b></div><div class="auth">Authorised Signatory</div></div>
        </td>
      </tr>
    </table>
    ${seller.jurisdiction ? `<div class="juris">SUBJECT TO ${esc(seller.jurisdiction)} JURISDICTION</div>` : ''}
    <div class="cg">This is a Computer Generated Invoice</div>
  </div>`;
}

export function buildInvoiceHtml(inv: PrintableInvoice, copyKeys: string[], withToolbar = false): string {
  const copies: { label: string }[] = copyKeys.includes('PREVIEW')
    ? [{ label: 'PREVIEW - NOT SAVED' }]
    : INVOICE_COPIES.filter(c => copyKeys.includes(c.key));
  const pages = (copies.length ? copies : [INVOICE_COPIES[0]]).map(c => onePage(inv, c.label)).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Invoice ${esc(inv.invoice_no)}</title>
<style>
  @page { size: A4 portrait; margin: 9mm 10mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 8.6pt; color: #000; text-transform: uppercase; }
  .page { position: relative; page-break-after: always; break-after: page; }
  .page:last-child { page-break-after: auto; break-after: auto; }
  .copy { text-align: right; font-size: 7.5pt; font-weight: bold; }
  .cancelled { position: absolute; top: 40%; left: 15%; font-size: 60pt; color: rgba(200,0,0,.25); transform: rotate(-25deg); font-weight: bold; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; min-height: 12mm; margin-bottom: 1mm; }
  .top-left { flex: 1; }
  .title { text-align: center; font-size: 12pt; font-weight: bold; margin: 2mm 0 3mm 30mm; }
  .ein td { padding: 0 3px 0 0; vertical-align: top; font-size: 8pt; }
  .ein td.k { width: 18mm; }
  .top-right { width: 30mm; text-align: center; }
  .einv { font-weight: bold; font-size: 8pt; margin-bottom: 1mm; }
  .qr svg { width: 28mm; height: 28mm; display: block; margin: 0 auto; }
  table.box { width: 100%; border-collapse: collapse; border: 1px solid #000; border-top: none; }
  table.box.head { border-top: 1px solid #000; }
  table.box td, table.box th { border: 1px solid #000; vertical-align: top; }
  .head td.parties { width: 50%; padding: 0; }
  .pblock { padding: 1.2mm 1.5mm; border-bottom: 1px solid #000; line-height: 1.3; }
  .pblock.last { border-bottom: none; }
  .pname { font-weight: bold; font-size: 9.2pt; }
  .lbl { font-size: 7.5pt; }
  .k { display: inline-block; min-width: 22mm; }
  .dc { padding: 0.6mm 1.5mm; width: 25%; height: 8mm; }
  .dc .val { font-size: 8.8pt; }
  .dc .split { display: flex; justify-content: space-between; gap: 2mm; }
  .dc.terms { height: 13mm; }
  .goods th { font-weight: normal; padding: 1mm; font-size: 8pt; }
  .goods td { border-top: none; border-bottom: none; padding: 1mm 1.5mm; }
  .goods tr.gh th { border-bottom: 1px solid #000; }
  .goods .item td { padding-top: 1.5mm; }
  .goods .desc { text-align: left; }
  .goods .taxnames { margin-top: 6mm; line-height: 1.5; }
  .goods .tax .desc .taxnames { text-align: right; font-weight: bold; font-style: italic; }
  .goods .tax .r .taxnames { font-weight: bold; }
  .goods .ro { position: relative; }
  .goods .less { position: absolute; left: 0; font-weight: normal; }
  .goods tr.filler td { height: 30mm; }
  .goods tr.gt td { border-top: 1px solid #000; border-bottom: 1px solid #000; }
  .goods .big { font-size: 10pt; }
  .c { text-align: center; }
  .r { text-align: right; white-space: nowrap; }
  .words td { padding: 1mm 1.5mm; }
  .words .row2 { display: flex; justify-content: space-between; font-size: 8pt; }
  .words .w { font-size: 9.4pt; margin-top: 0.5mm; }
  .hsn th { font-weight: normal; padding: 0.6mm 1mm; font-size: 8pt; }
  .hsn td { padding: 0.6mm 1.5mm; }
  .hsn tr.tot td { font-weight: bold; }
  .foot td.fl { width: 50%; padding: 1.5mm; vertical-align: bottom; }
  .foot td.fr { width: 50%; padding: 0; }
  .foot .pan { margin-bottom: 2mm; }
  .foot .decl { font-size: 8pt; line-height: 1.3; }
  .bank { padding: 1.2mm 1.5mm; }
  .bank table td { border: none; padding: 0 2px 0 0; font-size: 8.4pt; }
  .bank table td:first-child { white-space: nowrap; width: 31mm; }
  .sign { border-top: 1px solid #000; min-height: 17mm; display: flex; flex-direction: column; justify-content: space-between; padding: 1.2mm 1.5mm; text-align: right; }
  .juris { text-align: center; margin-top: 2mm; font-size: 8.4pt; }
  .cg { text-align: center; font-size: 8pt; margin-top: 1mm; }
  .toolbar { position: sticky; top: 0; background: #f1f5f9; padding: 8px; text-align: right; border-bottom: 1px solid #cbd5e1; margin-bottom: 8px; text-transform: none; }
  .toolbar button { font-size: 14px; padding: 6px 16px; margin-left: 8px; border-radius: 6px; border: 1px solid #1d4ed8; background: #2563eb; color: #fff; cursor: pointer; }
  .toolbar button.close { background: #fff; color: #334155; border-color: #94a3b8; }
  @media screen { body { background: #e2e8f0; } .page { background: #fff; width: 190mm; margin: 0 auto 12px; padding: 6mm; box-shadow: 0 1px 4px rgba(0,0,0,.2); } }
  @media print { .toolbar { display: none; } }
</style></head><body>${withToolbar ? '<div class="toolbar"><button onclick="window.print()">Print</button><button class="close" onclick="window.close()">Close</button></div>' : ''}${pages}</body></html>`;
}

/** Opens the print preview window (Print / Close buttons). Returns false when the browser blocked the window. */
export function printInvoice(inv: PrintableInvoice, copyKeys: string[]): boolean {
  const w = window.open('', '_blank', 'width=900,height=1000,scrollbars=yes,resizable=yes');
  if (!w) return false;
  w.document.open();
  w.document.write(buildInvoiceHtml(inv, copyKeys, true));
  w.document.close();
  w.focus();
  return true;
}
