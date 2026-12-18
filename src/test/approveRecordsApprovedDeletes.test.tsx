/**
 * Approve Records (12 Dec 2026): an approved delete shows in the "Approved Records" table of the day it
 * was deleted, marked "Delete Approved" (green row, 17 Dec), next to the normal approved entries. Cancel Approve on it
 * puts it back to waiting in the Deleted Records table. A day picked by hand (e.g. a day with nothing
 * waiting) stays picked, so its approved records can be seen.
 */
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const fake = vi.hoisted(() => ({ db: null as any }));

vi.mock('../lib/supabaseDatabase', async () => {
  const { createFakeSupabase } = await import('./helpers/fakeSupabase');
  fake.db = createFakeSupabase();
  return {
    supabase: fake.db.client,
    supabaseDB: {
      mergeOfflineOperations: async (_t: string, rows: any[]) => rows,
      // the real one reads deleted_cash_book; here it reads the fake table (a new array each time)
      getDeletedCashBook: async () => (fake.db.tables.deleted_cash_book || []).map((r: any) => ({ ...r })),
      updateCashBookEntry: vi.fn(),
      restoreCashBookEntry: vi.fn(),
    },
  };
});
vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { username: 'MADHAV 1', is_admin: true, features: [] }, isAdmin: true })
}));
vi.mock('../contexts/TableModeContext', () => ({
  useTableMode: () => ({ mode: 'regular', isITRMode: false, isFinanceMode: false })
}));
vi.mock('../contexts/BookContext', () => ({ useBook: () => ({ currentBook: { id: 'b1', book_code: 'REG', is_locked: false } }) }));
vi.mock('react-hot-toast', () => {
  const t: any = vi.fn();
  t.success = vi.fn(); t.error = vi.fn();
  return { default: t };
});

import ApproveRecords from '../pages/ApproveRecords';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const settle = async (ms = 60) => { await act(async () => { await new Promise(r => setTimeout(r, ms)); }); };
const click = async (b: HTMLElement) => { await act(async () => { b.click(); }); await settle(200); };
const card = (title: string) => {
  const h = Array.from(container.querySelectorAll('h3')).find(x => (x.textContent || '').trim() === title) as HTMLElement;
  return h.closest('div.bg-white') as HTMLElement;
};
const rowWith = (scope: HTMLElement, text: string) =>
  Array.from(scope.querySelectorAll('tbody tr')).find(tr => (tr.textContent || '').includes(text)) as HTMLTableRowElement | undefined;
const buttonIn = (scope: HTMLElement, label: string) =>
  Array.from(scope.querySelectorAll('button')).find(b => (b.textContent || '').trim() === label) as HTMLButtonElement;

const base = { company_name: 'TT 2026-27 TCI A/C', acc_name: 'BANK A/C', sub_acc_name: 'UB OCC GJL A/C', staff: 'D A/C', users: 'rama', book_id: 'b1' };
const cash = (id: string, c_date: string, particulars: string, approved: any) => ({
  ...base, id, sno: 1, c_date, particulars, credit: 1000, debit: 0, approved,
  created_at: `${c_date}T05:00:00Z`, entry_time: `${c_date}T05:00:00Z`,
});
const del = (id: string, c_date: string, deleted_at: string, particulars: string, approved: any) => ({
  ...base, id, sno: 2, c_date, particulars, credit: 0, debit: 150, approved,
  deleted_by: 'MADHAV 1', deleted_at, created_at: `${c_date}T06:00:00Z`, entry_time: `${c_date}T06:00:00Z`,
});

describe('Approve Records: approved deletes in the Approved Records table', () => {
  beforeEach(async () => {
    fake.db.seed({
      cash_book: [
        cash('p1', '2026-12-11', 'PENDING ENTRY 11 DEC', 'false'),
        cash('a1', '2026-12-11', 'APPROVED ENTRY 11 DEC', true),
      ],
      deleted_cash_book: [
        del('dw', '2026-12-11', '2026-12-11T07:00:00Z', 'WAITING DELETE 11 DEC', false),
        del('da', '2026-12-11', '2026-12-11T08:00:00Z', 'APPROVED DELETE 11 DEC', true),
        del('do', '2026-12-03', '2026-12-05T08:00:00Z', 'APPROVED DELETE 5 DEC', true),
      ],
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root.render(<MemoryRouter><ApproveRecords /></MemoryRouter>); });
    await settle(250);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  it('shows the day\'s approved delete as "Delete Approved" next to the approved entry', () => {
    const approved = card('Approved Records');
    expect(rowWith(approved, 'APPROVED ENTRY 11 DEC')!.textContent).toContain('Approved');
    const d = rowWith(approved, 'APPROVED DELETE 11 DEC')!;
    expect(d.textContent).toContain('Delete Approved');
    // 17 Dec 2026: every approved row is light green, approved deletes too, with a green status
    expect(d.className).toContain('bg-green-50');
    expect(rowWith(approved, 'APPROVED ENTRY 11 DEC')!.className).toContain('bg-green-50');
    expect(Array.from(d.querySelectorAll('span')).find(x => (x.textContent || '').includes('Delete Approved'))!.className).toContain('bg-green-100');
    expect(approved.textContent).not.toContain('WAITING DELETE 11 DEC');  // still waiting: in Deleted Records
    expect(approved.textContent).not.toContain('APPROVED DELETE 5 DEC');  // another day
    expect(approved.textContent).toContain('Showing 2 of 2 records');
    expect(rowWith(card('Deleted Records'), 'WAITING DELETE 11 DEC')).toBeTruthy();
  });

  it('Deleted Records table comes before Approved Records (17 Dec 2026)', () => {
    const order = card('Deleted Records').compareDocumentPosition(card('Approved Records'));
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('approving a waiting delete moves it into Approved Records', async () => {
    const row = rowWith(card('Deleted Records'), 'WAITING DELETE 11 DEC')!;
    await click(buttonIn(row, 'Approve'));
    await settle(300);
    expect(fake.db.tables.deleted_cash_book.find((r: any) => r.id === 'dw').approved).toBe(true);
    expect(rowWith(card('Approved Records'), 'WAITING DELETE 11 DEC')!.textContent).toContain('Delete Approved');
    expect(rowWith(card('Deleted Records'), 'WAITING DELETE 11 DEC')).toBeUndefined();
  });

  it('Cancel Approve on an approved delete puts it back to waiting', async () => {
    const row = rowWith(card('Approved Records'), 'APPROVED DELETE 11 DEC')!;
    await click(buttonIn(row, 'Cancel Approve'));
    await settle(300);
    expect(fake.db.tables.deleted_cash_book.find((r: any) => r.id === 'da').approved).toBe(false);
    expect(fake.db.tables.cash_book.find((r: any) => r.id === 'a1').approved).toBe(true); // nothing else touched
    expect(rowWith(card('Approved Records'), 'APPROVED DELETE 11 DEC')).toBeUndefined();
    expect(rowWith(card('Deleted Records'), 'APPROVED DELETE 11 DEC')).toBeTruthy();
  });

  it('a day picked in the calendar with nothing waiting stays picked and shows its approved delete', async () => {
    const dateBox = container.querySelector('input[placeholder="dd/MM/yyyy"]') as HTMLInputElement;
    await click(dateBox.parentElement!.querySelector('button') as HTMLButtonElement);
    const dec5 = Array.from(container.querySelectorAll('button[title]')).find(b => (b.getAttribute('title') || '').startsWith('05-Dec-2026')) as HTMLButtonElement;
    await click(dec5);
    await settle(400);
    expect(dateBox.value).toBe('05/12/2026');
    expect(rowWith(card('Approved Records'), 'APPROVED DELETE 5 DEC')!.textContent).toContain('Delete Approved');
    expect(container.textContent).not.toContain('PENDING ENTRY 11 DEC');
  });
});
