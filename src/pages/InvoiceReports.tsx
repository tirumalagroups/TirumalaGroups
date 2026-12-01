/**
 * Invoice Reports (Regular and ITR menus): only the invoices made in New Invoice.
 *  - Invoice Register: every invoice in the dates chosen, with print, edit and cancel (admin)
 *  - Party-wise, HSN / Tax and Month-wise summaries (cancelled invoices left out)
 * Each tab exports to Excel and prints.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Ban, Download, Edit, FileText, Printer, RefreshCw } from 'lucide-react';
import Button from '../components/UI/Button';
import Input from '../components/UI/Input';
import ModeLabel from '../components/UI/ModeLabel';
import { useAuth } from '../contexts/AuthContext';
import { useTableMode } from '../contexts/TableModeContext';
import { getLocalBusinessDateISO } from '../utils/dateUtils';
import { exportToExcel } from '../utils/excel';
import {
  Invoice, InvoiceCompany, InvoiceParty, cancelInvoice, listCompanies, listInvoices, listParties,
} from '../lib/invoiceDB';
import { financialYear, inr, invoiceDate, qtyText, computeInvoiceTotals } from '../services/invoiceCalc';
import { INVOICE_COPIES, printInvoice } from '../utils/invoicePrint';

type Tab = 'register' | 'party' | 'hsn' | 'month';
const TABS: { key: Tab; label: string }[] = [
  { key: 'register', label: 'Invoice Register' },
  { key: 'party', label: 'Party-wise' },
  { key: 'hsn', label: 'HSN / Tax' },
  { key: 'month', label: 'Month-wise' },
];

const th = 'px-2 py-2 text-left text-xs font-semibold text-gray-600 uppercase border-b whitespace-nowrap';
const thr = `${th} text-right`;
const td = 'px-2 py-1.5 text-sm text-gray-800 border-b align-top';
const tdr = `${td} text-right whitespace-nowrap`;

const fyStart = (iso: string) => `${financialYear(iso).slice(0, 4)}-04-01`;
const r2 = (v: number) => Math.round((v + 1e-9) * 100) / 100;
const monthName = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`;
};

interface Column { label: string; right?: boolean; }

const InvoiceReports: React.FC = () => {
  const { user } = useAuth();
  const { mode } = useTableMode();
  const navigate = useNavigate();
  const isAdmin = !!user?.is_admin;
  const userName = user?.username || 'UNKNOWN';
  const today = getLocalBusinessDateISO();

  const [tab, setTab] = useState<Tab>('register');
  const [from, setFrom] = useState(fyStart(today));
  const [to, setTo] = useState(today);
  const [companyId, setCompanyId] = useState('');
  const [partyId, setPartyId] = useState('');
  const [status, setStatus] = useState<'' | 'ACTIVE' | 'CANCELLED'>('');
  const [companies, setCompanies] = useState<InvoiceCompany[]>([]);
  const [parties, setParties] = useState<InvoiceParty[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copies, setCopies] = useState<string[]>(['ORIGINAL']);
  const [cancelling, setCancelling] = useState<Invoice | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, p, inv] = await Promise.all([
        listCompanies(), listParties(),
        listInvoices({ from, to, companyId, partyId, status }),
      ]);
      setCompanies(c); setParties(p); setInvoices(inv); setError('');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [from, to, companyId, partyId, status]);

  useEffect(() => { load(); }, [load, mode]);

  const active = useMemo(() => invoices.filter(i => i.status !== 'CANCELLED'), [invoices]);
  const sum = (list: Invoice[], f: (i: Invoice) => number) => r2(list.reduce((a, i) => a + (Number(f(i)) || 0), 0));
  const totals = {
    qty: sum(active, i => i.total_qty), taxable: sum(active, i => i.taxable_value), cgst: sum(active, i => i.cgst),
    sgst: sum(active, i => i.sgst), igst: sum(active, i => i.igst), roundOff: sum(active, i => i.round_off),
    total: sum(active, i => i.grand_total),
  };
  const tax = (i: Invoice) => r2(Number(i.cgst) + Number(i.sgst) + Number(i.igst));

  const partyRows = useMemo(() => {
    const m = new Map<string, { name: string; gstin: string; count: number; qty: number; taxable: number; tax: number; total: number }>();
    for (const i of active) {
      const key = i.buyer_party_id || i.buyer?.name || '-';
      const r = m.get(key) || { name: i.buyer?.name || '-', gstin: i.buyer?.gstin || '', count: 0, qty: 0, taxable: 0, tax: 0, total: 0 };
      r.count += 1; r.qty = r2(r.qty + Number(i.total_qty)); r.taxable = r2(r.taxable + Number(i.taxable_value));
      r.tax = r2(r.tax + tax(i)); r.total = r2(r.total + Number(i.grand_total));
      m.set(key, r);
    }
    return Array.from(m.values()).sort((a, b) => b.total - a.total);
  }, [active]);

  const hsnRows = useMemo(() => {
    const m = new Map<string, { hsn: string; rate: number; qty: number; taxable: number; cgst: number; sgst: number; igst: number }>();
    for (const i of active) {
      const t = computeInvoiceTotals(i.items || [], i.tax_type);
      const qtyByKey = new Map<string, number>();
      for (const it of i.items || []) {
        const k = `${String(it.hsn || '').trim()}|${Number(it.gstRate) || 0}`;
        qtyByKey.set(k, r2((qtyByKey.get(k) || 0) + (Number(it.qty) || 0)));
      }
      for (const h of t.hsnRows) {
        const key = `${h.hsn}|${h.gstRate}`;
        const r = m.get(key) || { hsn: h.hsn, rate: h.gstRate, qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
        r.qty = r2(r.qty + (qtyByKey.get(key) || 0)); r.taxable = r2(r.taxable + h.taxable);
        r.cgst = r2(r.cgst + h.cgst); r.sgst = r2(r.sgst + h.sgst); r.igst = r2(r.igst + h.igst);
        m.set(key, r);
      }
    }
    return Array.from(m.values()).sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rate - b.rate);
  }, [active]);

  const monthRows = useMemo(() => {
    const m = new Map<string, { month: string; count: number; taxable: number; cgst: number; sgst: number; igst: number; total: number }>();
    for (const i of active) {
      const ym = String(i.invoice_date).slice(0, 7);
      const r = m.get(ym) || { month: ym, count: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };
      r.count += 1; r.taxable = r2(r.taxable + Number(i.taxable_value)); r.cgst = r2(r.cgst + Number(i.cgst));
      r.sgst = r2(r.sgst + Number(i.sgst)); r.igst = r2(r.igst + Number(i.igst)); r.total = r2(r.total + Number(i.grand_total));
      m.set(ym, r);
    }
    return Array.from(m.values()).sort((a, b) => a.month.localeCompare(b.month));
  }, [active]);

  /** The table on screen as plain rows: used for Excel and print */
  const sheet = (): { title: string; columns: Column[]; rows: (string | number)[][]; total?: (string | number)[] } => {
    if (tab === 'register') {
      return {
        title: 'Invoice Register',
        columns: [{ label: 'Date' }, { label: 'Invoice No' }, { label: 'Company' }, { label: 'Buyer' }, { label: 'Buyer GSTIN' },
          { label: 'Qty', right: true }, { label: 'Taxable', right: true }, { label: 'CGST', right: true }, { label: 'SGST', right: true },
          { label: 'IGST', right: true }, { label: 'Round Off', right: true }, { label: 'Total', right: true }, { label: 'Status' }],
        rows: invoices.map(i => [invoiceDate(i.invoice_date), i.invoice_no, i.seller?.name || '', i.buyer?.name || '', i.buyer?.gstin || '',
          Number(i.total_qty), Number(i.taxable_value), Number(i.cgst), Number(i.sgst), Number(i.igst), Number(i.round_off),
          Number(i.grand_total), i.status === 'CANCELLED' ? `CANCELLED${i.cancel_reason ? `: ${i.cancel_reason}` : ''}` : '']),
        total: ['', `${active.length} invoice${active.length === 1 ? '' : 's'}`, '', '', '', totals.qty, totals.taxable, totals.cgst, totals.sgst, totals.igst, totals.roundOff, totals.total, ''],
      };
    }
    if (tab === 'party') {
      return {
        title: 'Party-wise Invoice Summary',
        columns: [{ label: 'Buyer' }, { label: 'GSTIN' }, { label: 'Invoices', right: true }, { label: 'Qty', right: true },
          { label: 'Taxable', right: true }, { label: 'Tax', right: true }, { label: 'Total', right: true }],
        rows: partyRows.map(r => [r.name, r.gstin, r.count, r.qty, r.taxable, r.tax, r.total]),
        total: ['Total', '', active.length, totals.qty, totals.taxable, r2(totals.cgst + totals.sgst + totals.igst), totals.total],
      };
    }
    if (tab === 'hsn') {
      return {
        title: 'HSN / Tax Summary',
        columns: [{ label: 'HSN/SAC' }, { label: 'GST %', right: true }, { label: 'Qty', right: true }, { label: 'Taxable', right: true },
          { label: 'CGST', right: true }, { label: 'SGST', right: true }, { label: 'IGST', right: true }, { label: 'Total Tax', right: true }],
        rows: hsnRows.map(r => [r.hsn, r.rate, r.qty, r.taxable, r.cgst, r.sgst, r.igst, r2(r.cgst + r.sgst + r.igst)]),
        total: ['Total', '', totals.qty, totals.taxable, totals.cgst, totals.sgst, totals.igst, r2(totals.cgst + totals.sgst + totals.igst)],
      };
    }
    return {
      title: 'Month-wise Invoice Summary',
      columns: [{ label: 'Month' }, { label: 'Invoices', right: true }, { label: 'Taxable', right: true }, { label: 'CGST', right: true },
        { label: 'SGST', right: true }, { label: 'IGST', right: true }, { label: 'Total', right: true }],
      rows: monthRows.map(r => [monthName(r.month), r.count, r.taxable, r.cgst, r.sgst, r.igst, r.total]),
      total: ['Total', active.length, totals.taxable, totals.cgst, totals.sgst, totals.igst, totals.total],
    };
  };

  const filterText = () => [
    `${invoiceDate(from)} to ${invoiceDate(to)}`,
    companyId ? companies.find(c => c.id === companyId)?.name : '',
    partyId ? parties.find(p => p.id === partyId)?.name : '',
    status ? (status === 'ACTIVE' ? 'Active only' : 'Cancelled only') : '',
    mode === 'itr' ? 'ITR' : 'Regular',
  ].filter(Boolean).join(' | ');

  const exportExcel = () => {
    const s = sheet();
    if (!s.rows.length) { toast.error('Nothing to export'); return; }
    const data = [...s.rows, ...(s.total ? [s.total] : [])].map(r => Object.fromEntries(s.columns.map((c, k) => [c.label, r[k]])));
    const res = exportToExcel(data, `${s.title.replace(/[^A-Za-z0-9]+/g, '_')}_${from}_to_${to}`, s.title.slice(0, 31));
    if (res.success) toast.success('Excel saved'); else toast.error(res.error || 'Export failed');
  };

  const printList = () => {
    const s = sheet();
    const w = window.open('', '_blank', 'width=1200,height=800,scrollbars=yes,resizable=yes');
    if (!w) { toast.error('Please allow pop-ups to print'); return; }
    const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const fmt = (v: string | number, c: Column) => (typeof v === 'number' && c.right
      ? (c.label === 'Invoices' || c.label === 'GST %' ? String(v) : c.label === 'Qty' ? qtyText(v) : inr(v))
      : esc(v));
    const head = s.columns.map(c => `<th class="${c.right ? 'r' : ''}">${esc(c.label)}</th>`).join('');
    const body = s.rows.map(r => `<tr>${r.map((v, k) => `<td class="${s.columns[k].right ? 'r' : ''}">${fmt(v, s.columns[k])}</td>`).join('')}</tr>`).join('');
    const foot = s.total ? `<tr class="tot">${s.total.map((v, k) => `<td class="${s.columns[k].right ? 'r' : ''}">${fmt(v, s.columns[k])}</td>`).join('')}</tr>` : '';
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(s.title)}</title><style>
      @page { size: A4 landscape; margin: 10mm; }
      body { font-family: Arial, sans-serif; font-size: 9pt; text-transform: uppercase; margin: 0; padding: 8px; }
      h1 { font-size: 13pt; margin: 0 0 2px; } p { margin: 0 0 8px; color: #333; }
      table { width: 100%; border-collapse: collapse; } th, td { border: 1px solid #555; padding: 3px 5px; vertical-align: top; }
      th { background: #eee; } .r { text-align: right; white-space: nowrap; } tr.tot td { font-weight: bold; background: #f5f5f5; }
      .toolbar { text-align: right; margin-bottom: 8px; text-transform: none; } .toolbar button { font-size: 14px; padding: 5px 14px; margin-left: 6px; }
      @media print { .toolbar { display: none; } }
    </style></head><body>
      <div class="toolbar"><button onclick="window.print()">Print</button><button onclick="window.close()">Close</button></div>
      <h1>${esc(s.title)}</h1><p>${esc(filterText())}</p>
      <table><thead><tr>${head}</tr></thead><tbody>${body || `<tr><td colspan="${s.columns.length}">No invoices</td></tr>`}${foot}</tbody></table>
    </body></html>`);
    w.document.close();
    w.focus();
  };

  const doCancel = async () => {
    if (!cancelling) return;
    if (!reason.trim()) { toast.error('Enter the reason for cancelling'); return; }
    try {
      await cancelInvoice(cancelling.id, reason.trim(), userName);
      toast.success(`Invoice ${cancelling.invoice_no} cancelled`);
      setCancelling(null); setReason('');
      load();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const selectCls = 'w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><FileText className="w-6 h-6" />Invoice Reports</h1>
          <p className="text-sm text-gray-500">Only the invoices made in New Invoice. Cancelled invoices are listed but left out of the totals.</p>
        </div>
        <div className="flex items-center gap-2">
          <ModeLabel />
          <Button size="sm" onClick={() => navigate('/new-invoice')}>New Invoice</Button>
        </div>
      </div>

      {error && <div className="bg-red-50 border-l-4 border-red-500 p-4 rounded text-sm text-red-800">{error}</div>}

      <div className="bg-white border rounded-lg shadow-sm p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
        <Input label="From" type="date" value={from} onChange={setFrom} />
        <Input label="To" type="date" value={to} onChange={setTo} />
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Company</label>
          <select value={companyId} onChange={e => setCompanyId(e.target.value)} className={selectCls}>
            <option value="">ALL COMPANIES</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Buyer</label>
          <select value={partyId} onChange={e => setPartyId(e.target.value)} className={selectCls}>
            <option value="">ALL BUYERS</option>
            {parties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Status</label>
          <select value={status} onChange={e => setStatus(e.target.value as any)} className={selectCls}>
            <option value="">ALL</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="CANCELLED">CANCELLED</option>
          </select>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" icon={RefreshCw} onClick={load} disabled={loading}>{loading ? 'Loading' : 'Refresh'}</Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 border-b">
          {TABS.map(t => (
            <button key={t.key} type="button" onClick={() => setTab(t.key)}
              className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px ${tab === t.key ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" icon={Download} onClick={exportExcel}>Excel</Button>
          <Button size="sm" variant="secondary" icon={Printer} onClick={printList}>Print</Button>
        </div>
      </div>

      {tab === 'register' && (
        <div className="flex flex-wrap items-center gap-4 text-sm text-gray-700">
          <span className="font-semibold">Invoice print copies:</span>
          {INVOICE_COPIES.map(c => (
            <label key={c.key} className="flex items-center gap-1.5">
              <input type="checkbox" checked={copies.includes(c.key)} onChange={e => setCopies(list => e.target.checked ? [...list, c.key] : list.filter(k => k !== c.key))} />
              {c.label}
            </label>
          ))}
        </div>
      )}

      <div className="bg-white border rounded-lg shadow-sm overflow-x-auto">
        {tab === 'register' && (
          <table className="w-full">
            <thead><tr>
              <th className={th}>Date</th><th className={th}>Invoice No</th><th className={th}>Company</th><th className={th}>Buyer</th>
              <th className={thr}>Qty</th><th className={thr}>Taxable</th><th className={thr}>CGST</th><th className={thr}>SGST</th>
              <th className={thr}>IGST</th><th className={thr}>Total</th><th className={th}>Status</th><th className={th}></th>
            </tr></thead>
            <tbody>
              {invoices.length === 0 && <tr><td className={td} colSpan={12}>{loading ? 'Loading...' : 'No invoices for these filters.'}</td></tr>}
              {invoices.map(i => {
                const cancelled = i.status === 'CANCELLED';
                return (
                  <tr key={i.id} className={cancelled ? 'bg-red-50/60 text-gray-500' : ''}>
                    <td className={`${td} whitespace-nowrap`}>{invoiceDate(i.invoice_date)}</td>
                    <td className={`${td} font-semibold whitespace-nowrap`}>{i.invoice_no}</td>
                    <td className={td}>{i.seller?.name}</td>
                    <td className={td}>{i.buyer?.name}<div className="text-xs text-gray-500">{i.buyer?.gstin}</div></td>
                    <td className={tdr}>{qtyText(Number(i.total_qty))}</td>
                    <td className={tdr}>{inr(Number(i.taxable_value))}</td>
                    <td className={tdr}>{inr(Number(i.cgst))}</td>
                    <td className={tdr}>{inr(Number(i.sgst))}</td>
                    <td className={tdr}>{inr(Number(i.igst))}</td>
                    <td className={`${tdr} font-semibold`}>{inr(Number(i.grand_total))}</td>
                    <td className={td}>{cancelled ? <span className="text-red-700 font-semibold" title={i.cancel_reason}>CANCELLED</span> : 'ACTIVE'}</td>
                    <td className={`${td} whitespace-nowrap text-right`}>
                      <button type="button" title="Print" className="p-1 text-gray-700 hover:bg-gray-100 rounded"
                        onClick={() => { if (copies.length === 0) { toast.error('Tick at least one copy'); return; } if (!printInvoice(i as any, copies)) toast.error('Please allow pop-ups to print'); }}>
                        <Printer className="w-4 h-4" />
                      </button>
                      {isAdmin && !cancelled && (
                        <>
                          <button type="button" title="Edit" className="p-1 text-blue-600 hover:bg-blue-50 rounded ml-1" onClick={() => navigate(`/new-invoice?id=${i.id}`)}><Edit className="w-4 h-4" /></button>
                          <button type="button" title="Cancel invoice" className="p-1 text-red-600 hover:bg-red-50 rounded ml-1" onClick={() => { setCancelling(i); setReason(''); }}><Ban className="w-4 h-4" /></button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
              {active.length > 0 && (
                <tr className="bg-gray-50 font-semibold">
                  <td className={td} colSpan={4}>Total ({active.length} invoice{active.length === 1 ? '' : 's'}{invoices.length !== active.length ? `, ${invoices.length - active.length} cancelled left out` : ''})</td>
                  <td className={tdr}>{qtyText(totals.qty)}</td><td className={tdr}>{inr(totals.taxable)}</td><td className={tdr}>{inr(totals.cgst)}</td>
                  <td className={tdr}>{inr(totals.sgst)}</td><td className={tdr}>{inr(totals.igst)}</td><td className={tdr}>{inr(totals.total)}</td>
                  <td className={td} colSpan={2}></td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {tab === 'party' && (
          <table className="w-full">
            <thead><tr><th className={th}>Buyer</th><th className={th}>GSTIN</th><th className={thr}>Invoices</th><th className={thr}>Qty</th><th className={thr}>Taxable</th><th className={thr}>Tax</th><th className={thr}>Total</th></tr></thead>
            <tbody>
              {partyRows.length === 0 && <tr><td className={td} colSpan={7}>No invoices for these filters.</td></tr>}
              {partyRows.map(r => (
                <tr key={`${r.name}|${r.gstin}`}><td className={td}>{r.name}</td><td className={td}>{r.gstin}</td><td className={tdr}>{r.count}</td>
                  <td className={tdr}>{qtyText(r.qty)}</td><td className={tdr}>{inr(r.taxable)}</td><td className={tdr}>{inr(r.tax)}</td><td className={`${tdr} font-semibold`}>{inr(r.total)}</td></tr>
              ))}
              {partyRows.length > 0 && (
                <tr className="bg-gray-50 font-semibold"><td className={td} colSpan={2}>Total</td><td className={tdr}>{active.length}</td><td className={tdr}>{qtyText(totals.qty)}</td>
                  <td className={tdr}>{inr(totals.taxable)}</td><td className={tdr}>{inr(r2(totals.cgst + totals.sgst + totals.igst))}</td><td className={tdr}>{inr(totals.total)}</td></tr>
              )}
            </tbody>
          </table>
        )}

        {tab === 'hsn' && (
          <table className="w-full">
            <thead><tr><th className={th}>HSN/SAC</th><th className={thr}>GST %</th><th className={thr}>Qty</th><th className={thr}>Taxable</th><th className={thr}>CGST</th><th className={thr}>SGST</th><th className={thr}>IGST</th><th className={thr}>Total Tax</th></tr></thead>
            <tbody>
              {hsnRows.length === 0 && <tr><td className={td} colSpan={8}>No invoices for these filters.</td></tr>}
              {hsnRows.map(r => (
                <tr key={`${r.hsn}|${r.rate}`}><td className={td}>{r.hsn || '-'}</td><td className={tdr}>{r.rate}%</td><td className={tdr}>{qtyText(r.qty)}</td><td className={tdr}>{inr(r.taxable)}</td>
                  <td className={tdr}>{inr(r.cgst)}</td><td className={tdr}>{inr(r.sgst)}</td><td className={tdr}>{inr(r.igst)}</td><td className={`${tdr} font-semibold`}>{inr(r2(r.cgst + r.sgst + r.igst))}</td></tr>
              ))}
              {hsnRows.length > 0 && (
                <tr className="bg-gray-50 font-semibold"><td className={td} colSpan={2}>Total</td><td className={tdr}>{qtyText(totals.qty)}</td><td className={tdr}>{inr(totals.taxable)}</td>
                  <td className={tdr}>{inr(totals.cgst)}</td><td className={tdr}>{inr(totals.sgst)}</td><td className={tdr}>{inr(totals.igst)}</td><td className={tdr}>{inr(r2(totals.cgst + totals.sgst + totals.igst))}</td></tr>
              )}
            </tbody>
          </table>
        )}

        {tab === 'month' && (
          <table className="w-full">
            <thead><tr><th className={th}>Month</th><th className={thr}>Invoices</th><th className={thr}>Taxable</th><th className={thr}>CGST</th><th className={thr}>SGST</th><th className={thr}>IGST</th><th className={thr}>Total</th></tr></thead>
            <tbody>
              {monthRows.length === 0 && <tr><td className={td} colSpan={7}>No invoices for these filters.</td></tr>}
              {monthRows.map(r => (
                <tr key={r.month}><td className={td}>{monthName(r.month)}</td><td className={tdr}>{r.count}</td><td className={tdr}>{inr(r.taxable)}</td><td className={tdr}>{inr(r.cgst)}</td>
                  <td className={tdr}>{inr(r.sgst)}</td><td className={tdr}>{inr(r.igst)}</td><td className={`${tdr} font-semibold`}>{inr(r.total)}</td></tr>
              ))}
              {monthRows.length > 0 && (
                <tr className="bg-gray-50 font-semibold"><td className={td}>Total</td><td className={tdr}>{active.length}</td><td className={tdr}>{inr(totals.taxable)}</td><td className={tdr}>{inr(totals.cgst)}</td>
                  <td className={tdr}>{inr(totals.sgst)}</td><td className={tdr}>{inr(totals.igst)}</td><td className={tdr}>{inr(totals.total)}</td></tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {cancelling && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-5">
            <h3 className="text-lg font-semibold text-gray-900">Cancel invoice {cancelling.invoice_no}?</h3>
            <p className="text-sm text-gray-600 mt-1">It stays in the register marked CANCELLED, keeps its number and is left out of the totals. This cannot be undone.</p>
            <Input label="Reason" value={reason} onChange={setReason} className="mt-4" />
            <div className="flex justify-end gap-2 mt-5">
              <Button variant="secondary" onClick={() => setCancelling(null)}>Keep invoice</Button>
              <Button variant="danger" onClick={doCancel}>Cancel invoice</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InvoiceReports;
