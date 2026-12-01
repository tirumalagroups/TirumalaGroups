/**
 * New Invoice and Invoice Reports screens (in-memory database): choose the company, buyer and goods,
 * see the number, taxes and total; save; the invoice shows in the register with the totals.
 */
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const fake = vi.hoisted(() => ({ db: null as any, admin: true }));

vi.mock('../lib/supabase', async () => {
  const { createFakeSupabase } = await import('./helpers/fakeSupabase');
  fake.db = createFakeSupabase();
  return {
    supabase: fake.db.client, rawSupabase: fake.db.client, default: fake.db.client,
    resolveSchemaAndTable: (t: string) => ({ schema: 'itr', table: t }), supabaseHelpers: {}
  };
});
vi.mock('../utils/dateUtils', async () => {
  const actual: any = await vi.importActual('../utils/dateUtils');
  return { ...actual, getLocalBusinessDateISO: (d?: Date) => (d ? actual.getLocalBusinessDateISO(d) : '2026-11-29') };
});
vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { username: 'TESTER', is_admin: fake.admin, features: [] } })
}));
vi.mock('../contexts/TableModeContext', () => ({
  useTableMode: () => ({ mode: 'itr', isITRMode: true, isFinanceMode: false })
}));
vi.mock('react-hot-toast', () => {
  const t: any = vi.fn();
  t.success = vi.fn(); t.error = vi.fn();
  return { default: t };
});

import toast from 'react-hot-toast';
import NewInvoice from '../pages/NewInvoice';
import InvoiceReports from '../pages/InvoiceReports';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const settle = async (ms = 40) => { await act(async () => { await new Promise(r => setTimeout(r, ms)); }); };
const text = () => (container.textContent || '').replace(/\s+/g, ' ');
const setNative = async (el: HTMLInputElement | HTMLSelectElement, value: string) => {
  await act(async () => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
};
const selectWith = (optionText: string) =>
  Array.from(container.querySelectorAll('select')).find(s => Array.from(s.options).some(o => o.text.includes(optionText))) as HTMLSelectElement;
const button = (label: string) =>
  Array.from(container.querySelectorAll('button')).find(b => (b.textContent || '').trim() === label) as HTMLButtonElement;

const company = {
  id: 'co1', name: 'SRI RAMANJANEYA COTTON TRADERS', address: '13-28, MAIN ROAD, JAGDEVPUR', gstin: '36AGJPJ2352B1ZT',
  state_name: 'TELANGANA', state_code: '36', pan: 'AGJPJ2352B', email: '', phone: '', jurisdiction: 'GAJWEL', invoice_prefix: '',
  number_with_year: false, start_number: 33, start_fy: '2026-27', is_active: true,
};
const party = { id: 'p1', name: 'TIRUMALA TRADERS', address: '10-172, OPP BUS STAND, GAJWEL', gstin: '36AAQFT4671G1ZP', state_name: 'TELANGANA', state_code: '36', pan: '', phone: '', email: '', is_active: true };
const bank = { id: 'b1', company_id: 'co1', holder_name: 'SRI RAMANJANEYA COTTON TRADERS', bank_name: 'UNION BANK OF INDIA', account_no: '157415010000040', branch_ifsc: 'GAJWEL & UBIN0815748', is_default: true };

const mount = async (el: React.ReactElement) => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root.render(<MemoryRouter>{el}</MemoryRouter>); });
  await settle(80);
};

describe('New Invoice screen', () => {
  beforeEach(async () => {
    fake.admin = true;
    fake.db.seed({ invoice_companies: [company], invoice_parties: [party], invoice_bank_accounts: [bank], invoices: [] });
    (toast as any).error.mockClear(); (toast as any).success.mockClear();
    await mount(<NewInvoice />);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  it('sample invoice: number 33, CGST + SGST, total 35,63,906.00; saved with the snapshots; next number 34', async () => {
    await setNative(selectWith('SRI RAMANJANEYA'), 'co1');
    await settle();
    expect(text()).toContain('33');
    await setNative(selectWith('TIRUMALA TRADERS'), 'p1');
    await settle();
    expect(text()).toContain('Same state: CGST + SGST');

    const row = container.querySelector('tbody tr') as HTMLTableRowElement;
    const cells = row.querySelectorAll('input');
    await setNative(cells[0] as HTMLInputElement, 'COTTON BALES');
    await setNative(cells[1] as HTMLInputElement, '52010015');
    await setNative(cells[2] as HTMLInputElement, '184');
    // rate by candy rate: 65,600 -> 18,446.72 per QTL
    const rateBy = row.querySelectorAll('select')[1] as HTMLSelectElement;
    await setNative(rateBy, 'candy');
    await setNative(row.querySelectorAll('input')[3] as HTMLInputElement, '65600');
    await settle();
    expect(text()).toContain('= 18,446.72 / QTL');
    expect(text()).toContain('33,94,196.48');
    expect(text()).toContain('84,854.91');
    expect(text()).toContain('(-)0.30');
    expect(text()).toContain('₹ 35,63,906.00');
    expect(text()).toContain('INR Thirty Five Lakh Sixty Three Thousand Nine Hundred Six Only');

    await act(async () => { button('Save').click(); });
    await settle(80);
    expect((toast as any).error).not.toHaveBeenCalled();
    expect((toast as any).success).toHaveBeenCalledWith('Invoice 33 saved');
    const saved = fake.db.tables.invoices[0];
    expect(saved).toMatchObject({
      invoice_no: '33', fy: '2026-27', grand_total: 3563906, cgst: 84854.91, sgst: 84854.91, tax_type: 'CGST_SGST',
      place_of_supply: 'TELANGANA', dispatch_doc_no: '33', delivery_note_date: '2026-11-29', created_by: 'TESTER',
    });
    expect(saved.seller).toMatchObject({ name: 'SRI RAMANJANEYA COTTON TRADERS', gstin: '36AGJPJ2352B1ZT', jurisdiction: 'GAJWEL' });
    expect(saved.buyer).toMatchObject({ name: 'TIRUMALA TRADERS', gstin: '36AAQFT4671G1ZP' });
    expect(saved.bank).toMatchObject({ bank_name: 'UNION BANK OF INDIA', account_no: '157415010000040' });
    expect(saved.items[0]).toMatchObject({ rateMode: 'candy', candyRate: 65600, rate: 18446.72, qty: 184 });
    // the form is ready for the next invoice
    await settle();
    expect(text()).toContain('34');
  });

  it('refuses to save without a buyer or goods', async () => {
    await setNative(selectWith('SRI RAMANJANEYA'), 'co1');
    await act(async () => { button('Save').click(); });
    expect((toast as any).error).toHaveBeenCalledWith('Choose the buyer (Bill to).');
    expect(fake.db.tables.invoices).toHaveLength(0);
  });

  it('the lists tab shows the saved company, bank and party', async () => {
    await act(async () => { button('Companies, Parties & Banks').click(); });
    await settle();
    expect(text()).toContain('Our Companies (Seller)');
    expect(text()).toContain('36AGJPJ2352B1ZT');
    expect(text()).toContain('157415010000040');
    expect(text()).toContain('TIRUMALA TRADERS');
  });
});

describe('Invoice Reports screen', () => {
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  const inv = (over: any) => ({
    id: over.id, company_id: 'co1', fy: '2026-27', invoice_seq: over.seq, invoice_no: String(over.seq), invoice_date: over.date || '2026-11-29',
    status: over.status || 'ACTIVE', cancel_reason: over.cancel_reason || '', seller: company, buyer: party, buyer_party_id: 'p1',
    consignee: party, consignee_party_id: 'p1', tax_type: 'CGST_SGST', total_qty: 184, taxable_value: 3394196.48, cgst: 84854.91,
    sgst: 84854.91, igst: 0, round_off: -0.3, grand_total: 3563906,
    items: [{ description: 'COTTON BALES', hsn: '52010015', qty: 184, unit: 'QTL', rateMode: 'unit', candyRate: 0, rate: 18446.72, gstRate: 5 }],
  });

  it('register lists every invoice; the cancelled one is marked and left out of the totals', async () => {
    fake.admin = true;
    fake.db.seed({
      invoice_companies: [company], invoice_parties: [party],
      invoices: [inv({ id: 'i1', seq: 33 }), inv({ id: 'i2', seq: 34, status: 'CANCELLED', cancel_reason: 'WRONG' }), inv({ id: 'i3', seq: 35, date: '2026-11-28' }), inv({ id: 'i4', seq: 36, date: '2026-11-30' })],
    });
    await mount(<InvoiceReports />);
    expect(text()).toContain('29-Nov-26');
    expect(text()).toContain('CANCELLED');
    // 30 Nov is after the To date (today, 29 Nov): not listed
    expect(text()).not.toContain('30-Nov-26');
    expect(text()).toContain('Total (2 invoices, 1 cancelled left out)');
    expect(text()).toContain('71,27,812.00');
    // admin sees edit and cancel on active invoices only
    expect(container.querySelectorAll('button[title="Cancel invoice"]')).toHaveLength(2);

    await act(async () => { button('HSN / Tax').click(); });
    expect(text()).toContain('52010015');
    expect(text()).toContain('67,88,392.96');
    await act(async () => { button('Month-wise').click(); });
    expect(text()).toContain('Nov 2026');
  });

  it('a user who is not admin can print but not edit or cancel', async () => {
    fake.admin = false;
    fake.db.seed({ invoice_companies: [company], invoice_parties: [party], invoices: [inv({ id: 'i1', seq: 33 })] });
    await mount(<InvoiceReports />);
    expect(container.querySelectorAll('button[title="Print"]')).toHaveLength(1);
    expect(container.querySelectorAll('button[title="Edit"]')).toHaveLength(0);
    expect(container.querySelectorAll('button[title="Cancel invoice"]')).toHaveLength(0);
  });
});
