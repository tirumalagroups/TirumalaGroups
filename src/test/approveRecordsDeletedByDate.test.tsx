/**
 * Approve Records > Deleted Records (4 Dec 2026): deleted entries follow the selected date again
 * (the day they were deleted). Every day with a pending entry OR a delete still waiting for approval
 * has a red dot in the calendar and is reached with Previous / Next, so no waiting delete is hidden.
 * When a day has nothing waiting any more, it drops out and its dot goes off.
 *
 * (24 Nov version: deletes were by date, but Previous / Next and the dots only knew days with pending
 * entries, so deletes on other days could not be reached. 1 Dec showed all dates at once instead.)
 */
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const fake = vi.hoisted(() => ({ db: null as any, deleted: [] as any[] }));

vi.mock('../lib/supabaseDatabase', async () => {
  const { createFakeSupabase } = await import('./helpers/fakeSupabase');
  fake.db = createFakeSupabase();
  return {
    supabase: fake.db.client,
    supabaseDB: {
      mergeOfflineOperations: async (_t: string, rows: any[]) => rows,
      getDeletedCashBook: async () => fake.deleted,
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
const text = () => (container.textContent || '').replace(/\s+/g, ' ');
const dateBox = () => container.querySelector('input[placeholder="dd/MM/yyyy"]') as HTMLInputElement | null;
const button = (label: string) =>
  Array.from(container.querySelectorAll('button')).find(b => (b.textContent || '').trim() === label) as HTMLButtonElement;
const click = async (b: HTMLElement) => { await act(async () => { b.click(); }); await settle(120); };

const pending = (id: string, c_date: string) => ({
  id, sno: 30, c_date, company_name: 'BR AND BVT A/C', acc_name: 'EXPENCES A/C', sub_acc_name: 'EXPENCES A/C',
  particulars: 'RETURN UPI', credit: 4000, debit: 0, staff: 'D A/C', users: 'rama', approved: 'false', book_id: 'b1', created_at: `${c_date}T08:18:00Z`, entry_time: `${c_date}T08:18:00Z`,
});
const deleted = (id: string, c_date: string, deleted_at: string, particulars: string, approved: any = false) => ({
  id, sno: 1, c_date, company_name: 'BR AND BVT A/C', acc_name: 'EXPENCES A/C', sub_acc_name: 'EXPENCES A/C',
  particulars, credit: 1, debit: 0, staff: 'BAJAJ WARANGAL A/C', users: 'MADHAV 1', approved, deleted_by: 'MADHAV 1', deleted_at, created_at: `${c_date}T08:00:00Z`, entry_time: `${c_date}T08:00:00Z`,
});

const ALL_DELETES = ['TT DELETED 1 DEC', 'TEST DELETED 29 NOV', 'NA DELETED 24 NOV', 'TEST DELETED 23 NOV'];
const onlyThese = (shown: string[]) => {
  for (const p of ALL_DELETES) {
    if (shown.includes(p)) expect(text()).toContain(p);
    else expect(text()).not.toContain(p);
  }
  expect(text()).not.toContain('ALREADY APPROVED DELETE');
};

describe('Approve Records: deleted entries by date, with red dots', () => {
  beforeEach(async () => {
    fake.db.seed({ cash_book: [pending('p1', '2026-11-30'), pending('p2', '2026-11-30')] });
    fake.deleted = [
      deleted('d1', '2026-12-01', '2026-12-01T11:25:00Z', 'TT DELETED 1 DEC'),
      deleted('d2', '2026-11-29', '2026-11-29T04:29:00Z', 'TEST DELETED 29 NOV'),
      deleted('d3', '2026-11-24', '2026-11-24T05:37:00Z', 'NA DELETED 24 NOV'),
      // entry of 21 Nov deleted on 23 Nov: it belongs to 23 Nov (the day it was deleted)
      deleted('d4', '2026-11-21', '2026-11-23T08:28:00Z', 'TEST DELETED 23 NOV'),
      deleted('d5', '2026-11-20', '2026-11-20T08:28:00Z', 'ALREADY APPROVED DELETE', true),
    ];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root.render(<MemoryRouter><ApproveRecords /></MemoryRouter>); });
    await settle(200);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  it('opens on the latest day with anything waiting (1 Dec, a delete only) and shows only that day\'s delete', () => {
    onlyThese(['TT DELETED 1 DEC']);
    expect(text()).not.toContain('RETURN UPI');
    expect(text()).toContain('Showing 1 of 1 deleted records');
  });

  it('Previous walks through every day with a pending entry or a waiting delete', async () => {
    await click(button('Previous')); // 30 Nov: pending entries, no deletes
    expect(text()).toContain('RETURN UPI');
    onlyThese([]);
    await click(button('Previous')); // 29 Nov
    onlyThese(['TEST DELETED 29 NOV']);
    expect(text()).not.toContain('RETURN UPI');
    await click(button('Previous')); // 24 Nov
    onlyThese(['NA DELETED 24 NOV']);
    await click(button('Previous')); // 23 Nov (deleted that day, entry dated 21 Nov)
    onlyThese(['TEST DELETED 23 NOV']);
    expect(button('Previous').disabled).toBe(true); // 20 Nov's delete is already approved: no stop there
  });

  it('the calendar has a red dot on each day with something waiting, and none on a cleared day', async () => {
    const calBtn = dateBox()?.parentElement?.querySelector('button') as HTMLButtonElement;
    expect(calBtn).toBeTruthy();
    await click(calBtn);
    const day = (title: string) =>
      Array.from(container.querySelectorAll('button[title]')).find(b => (b.getAttribute('title') || '').startsWith(title)) as HTMLElement;
    expect(day('01-Dec-2026').getAttribute('title')).toContain('1 Pending Approvals');
    expect(day('01-Dec-2026').querySelector('.rounded-full')).toBeTruthy();
    expect(day('30-Nov-2026').getAttribute('title')).toContain('2 Pending Approvals');
    expect(day('29-Nov-2026').getAttribute('title')).toContain('1 Pending Approvals');
    expect(day('02-Dec-2026').querySelector('.rounded-full')).toBeNull();
  });

  it('once the only waiting delete of 1 Dec is approved, 1 Dec loses its dot and the page moves to 30 Nov', async () => {
    // approved (e.g. from another screen); the database hands back a new list on reload
    fake.deleted = fake.deleted.map(d => (d.id === 'd1' ? { ...d, approved: true } : d));
    await act(async () => { window.dispatchEvent(new CustomEvent('dashboard-refresh')); });
    await settle(900);
    expect(text()).toContain('RETURN UPI'); // now on 30 Nov
    onlyThese([]);
    const calBtn = dateBox()?.parentElement?.querySelector('button') as HTMLButtonElement;
    await click(calBtn);
    const dec1 = Array.from(container.querySelectorAll('button[title]')).find(b => (b.getAttribute('title') || '').startsWith('01-Dec-2026')) as HTMLElement;
    expect(dec1.querySelector('.rounded-full')).toBeNull();
    expect(button('Next').disabled).toBe(true);
  });
});
