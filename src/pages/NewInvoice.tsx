/**
 * New Invoice (Regular and ITR menus): GST tax invoice laid out like the sample Invoice.pdf.
 * Invoices are kept apart from the Day Book (user, 1 Dec 2026). Opening it with ?id=... edits a saved
 * invoice (admin only). The second tab keeps the saved companies, parties and bank details.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Plus, Printer, Save, Trash2, FileText, Eye } from 'lucide-react';
import Card from '../components/UI/Card';
import Button from '../components/UI/Button';
import Input from '../components/UI/Input';
import ModeLabel from '../components/UI/ModeLabel';
import { useAuth } from '../contexts/AuthContext';
import { useTableMode } from '../contexts/TableModeContext';
import { getLocalBusinessDateISO } from '../utils/dateUtils';
import {
  Invoice, InvoiceBank, InvoiceCompany, InvoiceInput, InvoiceParty, PartySnapshot,
  createInvoice, getInvoice, listBanks, listCompanies, listParties, previewNextNumber, updateInvoice,
} from '../lib/invoiceDB';
import {
  DEFAULT_DECLARATION, DEFAULT_GST_RATE, InvoiceItem, UNITS, CANDY_FACTORS, computeInvoiceTotals, financialYear,
  inr, inrInWords, itemAmount, itemRate, stateName, taxTypeFor,
} from '../services/invoiceCalc';
import { INVOICE_COPIES, PrintableInvoice, printInvoice } from '../utils/invoicePrint';
import InvoiceLists from '../components/invoice/InvoiceLists';
import { BankForm, CompanyForm, PartyForm, StateSelect } from '../components/invoice/InvoiceMasterForms';

const newItem = (): InvoiceItem => ({
  description: '', hsn: '', qty: 0, unit: 'QTL', rateMode: 'unit', candyRate: 0, rate: 0, gstRate: DEFAULT_GST_RATE,
});

interface Header {
  invoice_date: string;
  eway_bill_no: string;
  irn: string;
  ack_no: string;
  ack_date: string;
  signed_qr: string;
  delivery_note: string;
  payment_terms: string;
  reference_no_date: string;
  other_references: string;
  buyer_order_no: string;
  buyer_order_date: string;
  dispatch_doc_no: string;
  delivery_note_date: string;
  dispatched_through: string;
  destination: string;
  lr_rr_no: string;
  lr_rr_date: string;
  vehicle_no: string;
  terms_of_delivery: string;
  declaration: string;
}

const emptyHeader = (): Header => ({
  invoice_date: getLocalBusinessDateISO(), eway_bill_no: '', irn: '', ack_no: '', ack_date: '', signed_qr: '',
  delivery_note: '', payment_terms: '', reference_no_date: '', other_references: '', buyer_order_no: '',
  buyer_order_date: '', dispatch_doc_no: '', delivery_note_date: '', dispatched_through: '', destination: '',
  lr_rr_no: '', lr_rr_date: '', vehicle_no: '', terms_of_delivery: '', declaration: DEFAULT_DECLARATION,
});

const snapshotOf = (p: InvoiceParty | InvoiceCompany | undefined | null): PartySnapshot => p ? {
  name: p.name, address: p.address, gstin: p.gstin, state_name: p.state_name, state_code: p.state_code, pan: p.pan,
  email: (p as any).email || '', phone: (p as any).phone || '', ...('jurisdiction' in p ? { jurisdiction: p.jurisdiction } : {}),
} : { name: '', address: '', gstin: '', state_name: '', state_code: '' };

const fieldCls = 'w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100';
const cellCls = 'w-full px-2 py-1.5 border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-500 text-sm';

const NewInvoice: React.FC = () => {
  const { user } = useAuth();
  const { mode } = useTableMode();
  const navigate = useNavigate();
  const location = useLocation();
  const editId = new URLSearchParams(location.search).get('id');
  const isAdmin = !!user?.is_admin;
  const userName = user?.username || 'UNKNOWN';

  const [tab, setTab] = useState<'invoice' | 'lists'>('invoice');
  const [companies, setCompanies] = useState<InvoiceCompany[]>([]);
  const [parties, setParties] = useState<InvoiceParty[]>([]);
  const [banks, setBanks] = useState<InvoiceBank[]>([]);
  const [loadError, setLoadError] = useState('');
  const [existing, setExisting] = useState<Invoice | null>(null);

  const [companyId, setCompanyId] = useState('');
  const [buyerId, setBuyerId] = useState('');
  const [consigneeSame, setConsigneeSame] = useState(true);
  const [consigneeId, setConsigneeId] = useState('');
  const [posCode, setPosCode] = useState('');
  const [bankId, setBankId] = useState('');
  const [h, setH] = useState<Header>(emptyHeader);
  const [items, setItems] = useState<InvoiceItem[]>([newItem()]);
  const [copies, setCopies] = useState<string[]>(['ORIGINAL']);
  const [nextNo, setNextNo] = useState<{ fy: string; invoiceNo: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<Invoice | null>(null);
  const [form, setForm] = useState<'company' | 'party-buyer' | 'party-consignee' | 'bank' | null>(null);

  const loadLists = useCallback(async () => {
    try {
      const [c, p, b] = await Promise.all([listCompanies(), listParties(), listBanks()]);
      setCompanies(c); setParties(p); setBanks(b); setLoadError('');
      return { c, p, b };
    } catch (e: any) {
      setLoadError(e.message);
      return null;
    }
  }, []);

  // (Re)load when the page opens or the mode changes (Regular and ITR have their own invoices)
  useEffect(() => { loadLists(); }, [loadLists, mode]);

  // Editing a saved invoice; leaving the edit (New Invoice button) clears the form
  const wasEditing = useRef(false);
  useEffect(() => {
    if (!editId) {
      if (wasEditing.current) {
        wasEditing.current = false;
        setCompanyId(''); setBuyerId(''); setConsigneeSame(true); setConsigneeId(''); setPosCode(''); setBankId('');
        setItems([newItem()]); setH(emptyHeader()); setLastSaved(null);
      }
      setExisting(null);
      return;
    }
    wasEditing.current = true;
    (async () => {
      try {
        const inv = await getInvoice(editId);
        if (!inv) { toast.error('Invoice not found'); return; }
        setExisting(inv);
        setCompanyId(inv.company_id);
        setBuyerId(inv.buyer_party_id || '');
        const same = !inv.consignee_party_id || inv.consignee_party_id === inv.buyer_party_id;
        setConsigneeSame(same);
        setConsigneeId(inv.consignee_party_id || '');
        setPosCode(inv.place_of_supply_code || '');
        setItems(inv.items?.length ? inv.items : [newItem()]);
        setH({
          invoice_date: inv.invoice_date, eway_bill_no: inv.eway_bill_no, irn: inv.irn, ack_no: inv.ack_no,
          ack_date: inv.ack_date || '', signed_qr: inv.signed_qr, delivery_note: inv.delivery_note,
          payment_terms: inv.payment_terms, reference_no_date: inv.reference_no_date, other_references: inv.other_references,
          buyer_order_no: inv.buyer_order_no, buyer_order_date: inv.buyer_order_date || '', dispatch_doc_no: inv.dispatch_doc_no,
          delivery_note_date: inv.delivery_note_date || '', dispatched_through: inv.dispatched_through,
          destination: inv.destination, lr_rr_no: inv.lr_rr_no, lr_rr_date: inv.lr_rr_date || '', vehicle_no: inv.vehicle_no,
          terms_of_delivery: inv.terms_of_delivery, declaration: inv.declaration || DEFAULT_DECLARATION,
        });
        setBankId('');
      } catch (e: any) {
        toast.error(e.message);
      }
    })();
  }, [editId]);

  const company = companies.find(c => c.id === companyId);
  const buyer = parties.find(p => p.id === buyerId);
  const consignee = consigneeSame ? buyer : parties.find(p => p.id === consigneeId);
  const companyBanks = banks.filter(b => b.company_id === companyId);
  const bank = companyBanks.find(b => b.id === bankId);

  // Default bank of the chosen company
  useEffect(() => {
    if (existing || !companyId) return;
    const list = banks.filter(b => b.company_id === companyId);
    setBankId((list.find(b => b.is_default) || list[0])?.id || '');
  }, [companyId, banks, existing]);

  // Place of supply follows the consignee (or the buyer)
  useEffect(() => {
    if (existing) return;
    const code = (consignee || buyer)?.state_code || '';
    if (code) setPosCode(code);
  }, [consignee?.id, buyer?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Invoice number this invoice will get
  useEffect(() => {
    if (existing || !company || !h.invoice_date) { setNextNo(null); return; }
    let live = true;
    previewNextNumber(company, h.invoice_date)
      .then(r => { if (live) setNextNo(r); })
      .catch(() => { if (live) setNextNo(null); });
    return () => { live = false; };
  }, [company, h.invoice_date, existing, lastSaved]);

  const taxType = taxTypeFor(company?.state_code || '', posCode);
  const totals = useMemo(() => computeInvoiceTotals(items, taxType), [items, taxType]);
  const setHeader = (k: keyof Header, v: string) => setH(p => ({ ...p, [k]: v }));
  const setItem = (i: number, patch: Partial<InvoiceItem>) => setItems(list => list.map((it, j) => (j === i ? { ...it, ...patch } : it)));

  const activeCompanies = companies.filter(c => c.is_active || c.id === companyId);
  const activeParties = parties.filter(p => p.is_active || p.id === buyerId || p.id === consigneeId);
  const invoiceNoShown = existing ? existing.invoice_no : (nextNo?.invoiceNo || '');

  const buildInput = (): InvoiceInput => {
    const cleanItems = items
      .filter(it => it.description.trim() || Number(it.qty) || Number(it.rate) || Number(it.candyRate))
      .map(it => ({
        ...it,
        description: it.description.trim(),
        hsn: it.hsn.trim(),
        qty: Number(it.qty) || 0,
        candyRate: Number(it.candyRate) || 0,
        rate: itemRate(it),
        gstRate: Number(it.gstRate) || 0,
      }));
    const t = computeInvoiceTotals(cleanItems, taxType);
    return {
      company_id: companyId,
      invoice_date: h.invoice_date,
      seller: snapshotOf(company),
      buyer_party_id: buyerId || null,
      buyer: snapshotOf(buyer),
      consignee_party_id: (consigneeSame ? buyerId : consigneeId) || null,
      consignee: snapshotOf(consignee),
      place_of_supply: stateName(posCode),
      place_of_supply_code: posCode,
      tax_type: taxType,
      irn: h.irn.trim(), ack_no: h.ack_no.trim(), ack_date: h.ack_date || null, signed_qr: h.signed_qr.trim(),
      eway_bill_no: h.eway_bill_no.trim(), delivery_note: h.delivery_note.trim(), payment_terms: h.payment_terms.trim(),
      reference_no_date: h.reference_no_date.trim(), other_references: h.other_references.trim(),
      buyer_order_no: h.buyer_order_no.trim(), buyer_order_date: h.buyer_order_date || null,
      dispatch_doc_no: h.dispatch_doc_no.trim(),
      // Delivery Note Date: the invoice date unless typed
      delivery_note_date: h.delivery_note_date || h.invoice_date,
      dispatched_through: h.dispatched_through.trim(), destination: h.destination.trim(),
      lr_rr_no: h.lr_rr_no.trim(), lr_rr_date: h.lr_rr_date || null, vehicle_no: h.vehicle_no.trim(),
      terms_of_delivery: h.terms_of_delivery.trim(),
      items: cleanItems,
      total_qty: t.totalQty, taxable_value: t.taxable, cgst: t.cgst, sgst: t.sgst, igst: t.igst,
      round_off: t.roundOff, grand_total: t.grandTotal,
      bank: existing && !bankId ? existing.bank : (bank ? { holder_name: bank.holder_name, bank_name: bank.bank_name, account_no: bank.account_no, branch_ifsc: bank.branch_ifsc } : {}),
      declaration: h.declaration.trim(),
    };
  };

  const problems = (input: InvoiceInput): string | null => {
    if (!input.company_id) return 'Choose the company (seller).';
    if (!input.invoice_date) return 'Enter the invoice date.';
    if (!input.buyer_party_id) return 'Choose the buyer (Bill to).';
    if (!input.consignee_party_id) return 'Choose the consignee (Ship to), or tick "Same as buyer".';
    if (!input.items.length) return 'Add at least one goods row.';
    for (const [i, it] of input.items.entries()) {
      if (!it.description) return `Row ${i + 1}: enter the description of goods.`;
      if (!(it.qty > 0)) return `Row ${i + 1}: enter the quantity.`;
      if (!(itemRate(it) > 0)) return `Row ${i + 1}: enter the rate${it.rateMode === 'candy' ? ' (candy rate)' : ''}.`;
    }
    return null;
  };

  const toPrintable = (input: InvoiceInput, invoiceNo: string, status?: string): PrintableInvoice => ({
    ...input,
    invoice_no: invoiceNo,
    status,
    dispatch_doc_no: input.dispatch_doc_no || invoiceNo,
    bank: input.bank as any,
  });

  const resetForNext = () => {
    setBuyerId(''); setConsigneeId(''); setConsigneeSame(true); setItems([newItem()]);
    setH(p => ({ ...emptyHeader(), invoice_date: p.invoice_date, declaration: p.declaration, payment_terms: p.payment_terms }));
  };

  const save = async (andPrint: boolean) => {
    const input = buildInput();
    const problem = problems(input);
    if (problem) { toast.error(problem); return; }
    if (!company) return;
    if (andPrint && copies.length === 0) { toast.error('Tick at least one copy to print'); return; }
    setSaving(true);
    try {
      let saved: Invoice;
      if (existing) {
        if (!isAdmin) { toast.error('Only an admin can edit an invoice.'); return; }
        saved = await updateInvoice(existing.id, input, existing, userName);
        toast.success(`Invoice ${saved.invoice_no} saved`);
        setExisting(saved);
      } else {
        saved = await createInvoice(input, company, userName);
        toast.success(`Invoice ${saved.invoice_no} saved`);
        resetForNext();
      }
      setLastSaved(saved);
      if (andPrint && !printInvoice(saved as any, copies)) toast.error('Please allow pop-ups to print');
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const preview = () => {
    const input = buildInput();
    const problem = problems(input);
    if (problem) { toast.error(problem); return; }
    if (!printInvoice(toPrintable(input, invoiceNoShown || '(NEW)', existing?.status), ['PREVIEW'])) toast.error('Please allow pop-ups to print');
  };

  const editingBlocked = !!existing && (!isAdmin || existing.status === 'CANCELLED');

  // e-invoice QR: kept exactly as the portal gives it (case matters)
  const takeQr = (raw: string) => {
    let text = String(raw || '').trim();
    try {
      const j = JSON.parse(text);
      const pick = (o: any): string => (o && typeof o === 'object')
        ? (o.SignedQRCode || o.signedQRCode || o.signed_qr || Object.values(o).map(pick).find(Boolean) || '')
        : '';
      const found = Array.isArray(j) ? j.map(pick).find(Boolean) : pick(j);
      if (found) text = String(found).trim();
      const irn = Array.isArray(j) ? '' : (j?.Irn || j?.irn || '');
      const ackNo = Array.isArray(j) ? '' : (j?.AckNo || j?.ackNo || '');
      if (irn && !h.irn) setHeader('irn', String(irn).toUpperCase());
      if (ackNo && !h.ack_no) setHeader('ack_no', String(ackNo));
    } catch {
      // plain text: the QR text itself
    }
    if (!text) { toast.error('No QR text found'); return; }
    if (text.length > 2900) { toast.error('This text is too long for a QR code'); return; }
    setHeader('signed_qr', text);
    toast.success('QR code loaded');
  };
  const pasteQr = async () => {
    try {
      const text = await navigator.clipboard.readText();
      takeQr(text);
    } catch {
      toast.error('Could not read the clipboard. Allow it in the browser, or load the portal file.');
    }
  };
  const loadQrFile = async (f: File) => {
    if (f.size > 200000) { toast.error('This file is too big'); return; }
    takeQr(await f.text());
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><FileText className="w-6 h-6" />{existing ? `Edit Invoice ${existing.invoice_no}` : 'New Invoice'}</h1>
          <p className="text-sm text-gray-500">GST tax invoice. Kept separately from the Day Book. See all invoices in Invoice Reports.</p>
        </div>
        <div className="flex items-center gap-2">
          <ModeLabel />
          <Button variant="secondary" size="sm" onClick={() => navigate('/invoice-reports')}>Invoice Reports</Button>
        </div>
      </div>

      {loadError && <div className="bg-red-50 border-l-4 border-red-500 p-4 rounded text-sm text-red-800">{loadError}</div>}

      {!existing && (
        <div className="flex gap-2 border-b">
          {(['invoice', 'lists'] as const).map(t => (
            <button key={t} type="button" onClick={() => setTab(t)}
              className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px ${tab === t ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
              {t === 'invoice' ? 'Invoice' : 'Companies, Parties & Banks'}
            </button>
          ))}
        </div>
      )}

      {tab === 'lists' && !existing ? (
        <InvoiceLists companies={companies} parties={parties} banks={banks} user={userName} isAdmin={isAdmin} onChanged={loadLists} />
      ) : (
        <>
          {existing && existing.status === 'CANCELLED' && (
            <div className="bg-red-50 border-l-4 border-red-500 p-4 rounded text-sm text-red-800">This invoice is cancelled{existing.cancel_reason ? `: ${existing.cancel_reason}` : ''}. It cannot be changed.</div>
          )}
          {existing && !isAdmin && (
            <div className="bg-amber-50 border-l-4 border-amber-500 p-4 rounded text-sm text-amber-800">Only an admin can edit an invoice. You can still print it from Invoice Reports.</div>
          )}

          <fieldset disabled={editingBlocked} className="space-y-6">
            <Card title="Seller and Invoice">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Company (Seller) <span className="text-red-500">*</span></label>
                  <div className="flex gap-2">
                    <select value={companyId} onChange={e => setCompanyId(e.target.value)} disabled={!!existing} className={fieldCls}>
                      <option value="">SELECT COMPANY</option>
                      {activeCompanies.map(c => <option key={c.id} value={c.id}>{c.name}{c.gstin ? ` - ${c.gstin}` : ''}</option>)}
                    </select>
                    {!existing && <Button size="sm" variant="secondary" icon={Plus} onClick={() => setForm('company')}>Add</Button>}
                  </div>
                  {company && <p className="text-xs text-gray-500 mt-1 whitespace-pre-line">{company.address}{company.state_name ? ` | ${company.state_name} (${company.state_code})` : ''}</p>}
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Invoice No.</label>
                  <div className="px-3 py-2 border border-gray-200 bg-gray-50 rounded-lg font-semibold">{invoiceNoShown || <span className="text-gray-400 font-normal">CHOOSE THE COMPANY</span>}</div>
                  <p className="text-xs text-gray-500 mt-1">{existing ? `Year ${existing.fy}` : `Given when saved. Year ${financialYear(h.invoice_date) || '-'} (1 Apr to 31 Mar).`}</p>
                </div>
                <Input label="Dated" type="date" required value={h.invoice_date} onChange={v => setHeader('invoice_date', v)} />
                <Input label="e-Way Bill No." value={h.eway_bill_no} onChange={v => setHeader('eway_bill_no', v)} />
                <Input label="Delivery Note (weighbridge slip / RST No.)" value={h.delivery_note} onChange={v => setHeader('delivery_note', v)} placeholder="RST NO. 1667" />
              </div>
            </Card>

            <Card title="Buyer and Consignee">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Buyer (Bill to) <span className="text-red-500">*</span></label>
                  <div className="flex gap-2">
                    <select value={buyerId} onChange={e => setBuyerId(e.target.value)} className={fieldCls}>
                      <option value="">SELECT PARTY</option>
                      {activeParties.map(p => <option key={p.id} value={p.id}>{p.name}{p.gstin ? ` - ${p.gstin}` : ''}</option>)}
                    </select>
                    <Button size="sm" variant="secondary" icon={Plus} onClick={() => setForm('party-buyer')}>Add</Button>
                  </div>
                  {buyer && <p className="text-xs text-gray-500 mt-1 whitespace-pre-line">{buyer.address}{buyer.gstin ? `\nGSTIN: ${buyer.gstin}` : ''}{buyer.state_name ? ` | ${buyer.state_name} (${buyer.state_code})` : ''}</p>}
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-sm font-medium text-gray-700 mb-1">Consignee (Ship to) <span className="text-red-500">*</span></label>
                    <label className="flex items-center gap-2 text-sm text-gray-700 mb-1">
                      <input type="checkbox" checked={consigneeSame} onChange={e => setConsigneeSame(e.target.checked)} /> Same as buyer
                    </label>
                  </div>
                  {!consigneeSame && (
                    <div className="flex gap-2">
                      <select value={consigneeId} onChange={e => setConsigneeId(e.target.value)} className={fieldCls}>
                        <option value="">SELECT PARTY</option>
                        {activeParties.map(p => <option key={p.id} value={p.id}>{p.name}{p.gstin ? ` - ${p.gstin}` : ''}</option>)}
                      </select>
                      <Button size="sm" variant="secondary" icon={Plus} onClick={() => setForm('party-consignee')}>Add</Button>
                    </div>
                  )}
                  {consignee && <p className="text-xs text-gray-500 mt-1 whitespace-pre-line">{consignee.name}{'\n'}{consignee.address}</p>}
                </div>
                <div>
                  <StateSelect label="Place of Supply" value={posCode} onChange={setPosCode} />
                  <p className="text-xs mt-1 font-semibold text-blue-800">
                    {taxType === 'IGST' ? 'Other state: IGST' : 'Same state: CGST + SGST'}
                  </p>
                </div>
              </div>
            </Card>

            <Card title="Dispatch and References">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Input label="Mode/Terms of Payment" value={h.payment_terms} onChange={v => setHeader('payment_terms', v)} placeholder="SPOT & CASH" />
                <Input label="Reference No. & Date" value={h.reference_no_date} onChange={v => setHeader('reference_no_date', v)} />
                <Input label="Other References" value={h.other_references} onChange={v => setHeader('other_references', v)} />
                <Input label="Buyer's Order No." value={h.buyer_order_no} onChange={v => setHeader('buyer_order_no', v)} />
                <Input label="Buyer's Order Dated" type="date" value={h.buyer_order_date} onChange={v => setHeader('buyer_order_date', v)} />
                <Input label="Dispatch Doc No. (blank = invoice no.)" value={h.dispatch_doc_no} onChange={v => setHeader('dispatch_doc_no', v)} placeholder={invoiceNoShown || 'SAME AS INVOICE NO.'} />
                <Input label="Delivery Note Date (blank = invoice date)" type="date" value={h.delivery_note_date} onChange={v => setHeader('delivery_note_date', v)} />
                <Input label="Dispatched through" value={h.dispatched_through} onChange={v => setHeader('dispatched_through', v)} placeholder="DIRECT" />
                <Input label="Destination" value={h.destination} onChange={v => setHeader('destination', v)} placeholder="GAJWEL" />
                <Input label="Bill of Lading/LR-RR No." value={h.lr_rr_no} onChange={v => setHeader('lr_rr_no', v)} />
                <Input label="LR-RR Date" type="date" value={h.lr_rr_date} onChange={v => setHeader('lr_rr_date', v)} />
                <Input label="Motor Vehicle No." value={h.vehicle_no} onChange={v => setHeader('vehicle_no', v)} placeholder="TN88H3999" />
                <div className="md:col-span-3">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Terms of Delivery</label>
                  <textarea rows={2} value={h.terms_of_delivery} onChange={e => setHeader('terms_of_delivery', e.target.value)} className={fieldCls}
                    placeholder="LOT 10, 110 BALES - GW18455 TW 55 NW184.00 CANDY RATE: 65600/-" />
                </div>
              </div>
            </Card>

            <Card title="Goods">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px]">
                  <thead>
                    <tr className="text-xs font-semibold text-gray-600 uppercase">
                      <th className="px-1 py-2 text-left w-8">Sl</th>
                      <th className="px-1 py-2 text-left">Description of Goods</th>
                      <th className="px-1 py-2 text-left w-28">HSN/SAC</th>
                      <th className="px-1 py-2 text-right w-24">Quantity</th>
                      <th className="px-1 py-2 text-left w-24">Unit</th>
                      <th className="px-1 py-2 text-left w-28">Rate by</th>
                      <th className="px-1 py-2 text-right w-32">Rate</th>
                      <th className="px-1 py-2 text-right w-20">GST %</th>
                      <th className="px-1 py-2 text-right w-36">Amount</th>
                      <th className="w-8"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it, i) => {
                      const candyOk = !!CANDY_FACTORS[it.unit];
                      return (
                        <tr key={i} className="align-top border-t">
                          <td className="px-1 py-2 text-sm text-gray-500">{i + 1}</td>
                          <td className="px-1 py-1"><input className={cellCls} value={it.description} onChange={e => setItem(i, { description: e.target.value })} placeholder="COTTON BALES" /></td>
                          <td className="px-1 py-1"><input className={cellCls} value={it.hsn} onChange={e => setItem(i, { hsn: e.target.value })} placeholder="52010015" /></td>
                          <td className="px-1 py-1"><input className={`${cellCls} text-right`} type="number" step="any" value={it.qty || ''} onChange={e => setItem(i, { qty: e.target.value as any })} /></td>
                          <td className="px-1 py-1">
                            <select className={cellCls} value={it.unit} onChange={e => setItem(i, { unit: e.target.value, ...(CANDY_FACTORS[e.target.value] ? {} : { rateMode: 'unit' }) })}>
                              {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                            </select>
                          </td>
                          <td className="px-1 py-1">
                            <select className={cellCls} value={it.rateMode} onChange={e => setItem(i, { rateMode: e.target.value as any })}>
                              <option value="unit">PER {it.unit}</option>
                              {candyOk && <option value="candy">CANDY RATE</option>}
                            </select>
                          </td>
                          <td className="px-1 py-1">
                            {it.rateMode === 'candy' ? (
                              <>
                                <input className={`${cellCls} text-right`} type="number" step="any" value={it.candyRate || ''} onChange={e => setItem(i, { candyRate: e.target.value as any })} placeholder="CANDY RATE" />
                                <div className="text-[11px] text-gray-500 mt-0.5 text-right">= {inr(itemRate(it))} / {it.unit}</div>
                              </>
                            ) : (
                              <input className={`${cellCls} text-right`} type="number" step="any" value={it.rate || ''} onChange={e => setItem(i, { rate: e.target.value as any })} />
                            )}
                          </td>
                          <td className="px-1 py-1"><input className={`${cellCls} text-right`} type="number" step="any" value={it.gstRate} onChange={e => setItem(i, { gstRate: e.target.value as any })} /></td>
                          <td className="px-1 py-2 text-right font-semibold text-sm">{inr(itemAmount(it))}</td>
                          <td className="px-1 py-1">
                            {items.length > 1 && (
                              <button type="button" title="Remove row" className="p-1 text-red-600 hover:bg-red-50 rounded" onClick={() => setItems(list => list.filter((_, j) => j !== i))}>
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <Button size="sm" variant="secondary" icon={Plus} onClick={() => setItems(list => [...list, newItem()])}>Add Row</Button>
                  <p className="text-xs text-gray-500 mt-2">Candy rate: rate per QTL = candy rate x 0.2812 (65,600 gives 18,446.72); per KGS x 0.002812.</p>
                </div>
                <div className="w-full sm:w-96 text-sm border rounded-lg divide-y">
                  <div className="flex justify-between px-3 py-1.5"><span>Taxable Value</span><span className="font-semibold">{inr(totals.taxable)}</span></div>
                  {taxType === 'IGST'
                    ? <div className="flex justify-between px-3 py-1.5"><span>IGST</span><span>{inr(totals.igst)}</span></div>
                    : <>
                        <div className="flex justify-between px-3 py-1.5"><span>CGST</span><span>{inr(totals.cgst)}</span></div>
                        <div className="flex justify-between px-3 py-1.5"><span>SGST</span><span>{inr(totals.sgst)}</span></div>
                      </>}
                  <div className="flex justify-between px-3 py-1.5"><span>Rounded Off</span><span>{totals.roundOff < 0 ? '(-)' : ''}{inr(Math.abs(totals.roundOff))}</span></div>
                  <div className="flex justify-between px-3 py-2 bg-blue-50"><span className="font-bold">Total ({totals.totalQty} qty)</span><span className="font-bold">₹ {inr(totals.grandTotal)}</span></div>
                  <div className="px-3 py-1.5 text-xs text-gray-600">{inrInWords(totals.grandTotal)}</div>
                </div>
              </div>
            </Card>

            <Card title="Bank, e-Invoice and Declaration">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Company's Bank Details</label>
                  <div className="flex gap-2">
                    <select value={bankId} onChange={e => setBankId(e.target.value)} className={fieldCls} disabled={!companyId}>
                      <option value="">{existing && existing.bank && (existing.bank as any).bank_name ? `KEEP: ${(existing.bank as any).bank_name} ${(existing.bank as any).account_no}` : 'NO BANK DETAILS'}</option>
                      {companyBanks.map(b => <option key={b.id} value={b.id}>{b.bank_name} - {b.account_no}</option>)}
                    </select>
                    <Button size="sm" variant="secondary" icon={Plus} onClick={() => setForm('bank')} disabled={!companyId}>Add</Button>
                  </div>
                </div>
                <div />
                <Input label="IRN (from the e-invoice portal)" value={h.irn} onChange={v => setHeader('irn', v)} className="md:col-span-2" />
                <Input label="Ack No." value={h.ack_no} onChange={v => setHeader('ack_no', v)} />
                <Input label="Ack Date" type="date" value={h.ack_date} onChange={v => setHeader('ack_date', v)} />
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">e-Invoice QR Code</label>
                  {/* No text box: every text box is forced to capitals, which would spoil the signed QR text */}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="secondary" onClick={pasteQr}>Paste QR text</Button>
                    <label className="inline-flex items-center px-3 py-1.5 text-sm rounded-lg bg-gray-200 text-gray-900 hover:bg-gray-300 cursor-pointer">
                      Load portal file (.json / .txt)
                      <input type="file" accept=".json,.txt,application/json,text/plain" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) loadQrFile(f); e.target.value = ''; }} />
                    </label>
                    {h.signed_qr && <Button size="sm" variant="danger" onClick={() => setHeader('signed_qr', '')}>Remove QR</Button>}
                  </div>
                  <p className={`text-xs mt-1 ${h.signed_qr ? 'text-green-700' : 'text-gray-500'}`}>
                    {h.signed_qr ? `QR loaded (${h.signed_qr.length} characters). It prints at the top right.` : 'Optional. Copy the Signed QR Code from the e-invoice portal, then click Paste.'}
                  </p>
                </div>
                <div className="md:col-span-3">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Declaration</label>
                  <textarea rows={2} value={h.declaration} onChange={e => setHeader('declaration', e.target.value)} className={fieldCls} />
                </div>
              </div>
            </Card>
          </fieldset>

          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border rounded-lg p-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-4 text-sm text-gray-700">
              <span className="font-semibold">Print copies:</span>
              {INVOICE_COPIES.map(c => (
                <label key={c.key} className="flex items-center gap-1.5">
                  <input type="checkbox" checked={copies.includes(c.key)} onChange={e => setCopies(list => e.target.checked ? [...list, c.key] : list.filter(k => k !== c.key))} />
                  {c.label}
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {existing && <Button variant="secondary" onClick={() => navigate('/new-invoice')}>New Invoice</Button>}
              <Button variant="secondary" icon={Eye} onClick={preview}>Preview</Button>
              {lastSaved && (
                <Button variant="secondary" icon={Printer} onClick={() => { if (!printInvoice(lastSaved as any, copies)) toast.error('Please allow pop-ups to print'); }}>
                  Print {lastSaved.invoice_no}
                </Button>
              )}
              {!editingBlocked && <Button variant="success" icon={Save} onClick={() => save(false)} disabled={saving}>{saving ? 'Saving...' : 'Save'}</Button>}
              {!editingBlocked && <Button icon={Printer} onClick={() => save(true)} disabled={saving}>Save & Print</Button>}
            </div>
          </div>
        </>
      )}

      {form === 'company' && (
        <CompanyForm user={userName} onClose={() => setForm(null)}
          onSaved={async c => { setForm(null); await loadLists(); setCompanyId(c.id); }} />
      )}
      {(form === 'party-buyer' || form === 'party-consignee') && (
        <PartyForm user={userName} onClose={() => setForm(null)}
          onSaved={async p => {
            const which = form;
            setForm(null);
            await loadLists();
            if (which === 'party-buyer') setBuyerId(p.id); else setConsigneeId(p.id);
          }} />
      )}
      {form === 'bank' && (
        <BankForm companies={companies} companyId={companyId} user={userName} onClose={() => setForm(null)}
          onSaved={async b => { setForm(null); await loadLists(); setBankId(b.id); }} />
      )}
    </div>
  );
};

export default NewInvoice;
