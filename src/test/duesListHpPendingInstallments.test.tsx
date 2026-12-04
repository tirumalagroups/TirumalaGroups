/**
 * Finance > Due List (4 Dec 2026): with the HP LOANS filter, a "Pending Installments" column (next to
 * Days) shows how many installments are still left to pay. Other filters do not show it. It is in the
 * print too.
 */
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../lib/supabaseFinance', () => ({
  supabaseFinance: {
    getPartners: async () => [],
    getDuesLedgerSummary: async () => ({
      integrityErrors: [],
      dues: [
        {
          id: 'h1', loan_id: 'HP002', customer_name: 'NAGA CHAITANYA', loan_category: 'HP', loan_type: 'HP', loan_amount: 100000,
          current_principal: 90000, loan_date: '2026-10-01', current_due_date: '2026-10-31', interest_paid: 3000,
          pending_interest: 6494, penalty: 111, penalty_paid: 0, present_due: 26605, due_days: 34, is_npa: false,
          partner_name: 'Unassigned', status: 'Active', pending_penalty: 111, closing_amount: 97005, total_paid: 13000,
          pending_installments: 7,
        },
        {
          id: 'c1', loan_id: 'CD050', customer_name: 'CD PERSON', loan_category: 'CD', loan_type: 'CD', loan_amount: 50000,
          current_principal: 50000, loan_date: '2026-10-01', current_due_date: '2026-11-01', interest_paid: 0,
          pending_interest: 1500, penalty: 0, penalty_paid: 0, present_due: 1500, due_days: 3, is_npa: false,
          partner_name: 'Unassigned', status: 'Active', pending_penalty: 0, closing_amount: 51500, total_paid: 0,
        },
      ],
    }),
  },
}));
vi.mock('../components/finance/FinanceSmartCalendar', () => ({ FinanceSmartCalendar: () => null }));
vi.mock('react-hot-toast', () => {
  const t: any = vi.fn();
  t.success = vi.fn(); t.error = vi.fn();
  return { default: t };
});

import DuesLedger from '../pages/finance/DuesLedger';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const settle = async (ms = 80) => { await act(async () => { await new Promise(r => setTimeout(r, ms)); }); };
const headers = (scope: ParentNode) => Array.from(scope.querySelectorAll('th')).map(th => (th.textContent || '').replace(/\s+/g, ' ').trim());

const pickType = async (value: string) => {
  const sel = Array.from(container.querySelectorAll('select')).find(s => Array.from(s.options).some(o => o.value === 'HP')) as HTMLSelectElement;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
    setter.call(sel, value);
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
};

describe('Due List: HP Pending Installments column', () => {
  beforeEach(async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root.render(<DuesLedger />); });
    await settle(150);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  it('not shown with ALL TYPES', () => {
    expect(headers(container).some(h => /Pending Installments/i.test(h))).toBe(false);
  });

  it('HP LOANS: the column comes right after Days and shows 7 for HP002', async () => {
    await pickType('HP');
    const hs = headers(container);
    const at = hs.findIndex(h => /^Pending ?Installments$/i.test(h));
    expect(at).toBeGreaterThan(-1);
    expect(hs[at - 1]).toMatch(/Days/i);
    const row = Array.from(container.querySelectorAll('tbody tr')).find(tr => (tr.textContent || '').includes('HP002')) as HTMLTableRowElement;
    const cells = Array.from(row.querySelectorAll('td'));
    expect((cells[at].textContent || '').trim()).toBe('7');
    expect(container.textContent).not.toContain('CD050'); // HP filter
    // Grand total row still lines up with the header
    const total = Array.from(container.querySelectorAll('tbody tr')).find(tr => /Grand Total/i.test(tr.textContent || '')) as HTMLTableRowElement;
    const span = Array.from(total.querySelectorAll('td')).reduce((n, td) => n + (Number(td.getAttribute('colspan')) || 1), 0);
    expect(span).toBe(hs.length);
  });

  it('HP LOANS print has PENDING INST next to DAYS, and the totals row lines up', async () => {
    await pickType('HP');
    const printBtn = Array.from(container.querySelectorAll('button')).find(b => /print/i.test(b.textContent || '')) as HTMLButtonElement;
    await act(async () => { printBtn.click(); });
    await settle();
    const doc = document.body.querySelector('.print-document') as HTMLElement;
    const hs = headers(doc);
    const at = hs.indexOf('PENDING INST');
    expect(at).toBeGreaterThan(-1);
    expect(hs[at - 1]).toBe('DAYS');
    const rows = Array.from(doc.querySelectorAll('tbody tr'));
    const hp = rows.find(tr => (tr.textContent || '').includes('HP002')) as HTMLTableRowElement;
    expect((hp.querySelectorAll('td')[at].textContent || '').trim()).toBe('7');
    const total = rows.find(tr => /GRAND TOTAL/.test(tr.textContent || '')) as HTMLTableRowElement;
    const span = Array.from(total.querySelectorAll('td')).reduce((n, td) => n + (Number(td.getAttribute('colspan')) || 1), 0);
    expect(span).toBe(hs.length);
  });
});
