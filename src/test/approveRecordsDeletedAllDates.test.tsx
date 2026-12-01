/**
 * Approve Records > Deleted Records (1 Dec 2026): every delete waiting for approval shows, whatever
 * date the page is on. The page jumps to the latest date with pending entries (30 Nov here), and
 * the 24 Nov version listed only deletes made on that day, so deletes of 1 Dec, 29 Nov, 24 Nov and
 * 23 Nov were hidden ("Showing 0 of 0").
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

const pending = (id: string, c_date: string) => ({
  id, sno: 30, c_date, company_name: 'BR AND BVT A/C', acc_name: 'EXPENCES A/C', sub_acc_name: 'EXPENCES A/C',
  particulars: 'RETURN UPI', credit: 4000, debit: 0, staff: 'D A/C', users: 'rama', approved: 'false', book_id: 'b1', created_at: `${c_date}T08:18:00Z`, entry_time: `${c_date}T08:18:00Z`,
});
const deleted = (id: string, c_date: string, deleted_at: string, particulars: string, approved: any = false) => ({
  id, sno: 1, c_date, company_name: 'BR AND BVT A/C', acc_name: 'EXPENCES A/C', sub_acc_name: 'EXPENCES A/C',
  particulars, credit: 1, debit: 0, staff: 'BAJAJ WARANGAL A/C', users: 'MADHAV 1', approved, deleted_by: 'MADHAV 1', deleted_at, created_at: `${c_date}T08:00:00Z`, entry_time: `${c_date}T08:00:00Z`,
});

describe('Approve Records: deleted entries waiting for approval', () => {
  beforeEach(async () => {
    fake.db.seed({ cash_book: [pending('p1', '2026-11-30'), pending('p2', '2026-11-30')] });
    fake.deleted = [
      deleted('d1', '2026-12-01', '2026-12-01T11:25:00Z', 'TT DELETED 1 DEC'),
      deleted('d2', '2026-11-29', '2026-11-29T04:29:00Z', 'TEST DELETED 29 NOV'),
      deleted('d3', '2026-11-24', '2026-11-24T05:37:00Z', 'NA DELETED 24 NOV'),
      deleted('d4', '2026-11-21', '2026-11-23T08:28:00Z', 'TEST DELETED 23 NOV'),
      deleted('d5', '2026-11-20', '2026-11-20T08:28:00Z', 'ALREADY APPROVED DELETE', true),
    ];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root.render(<MemoryRouter><ApproveRecords /></MemoryRouter>); });
    await settle(150);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  it('on 30 Nov (latest pending date, nothing deleted that day) all 4 waiting deletes still show', () => {
    expect(text()).toContain('RETURN UPI'); // the page is on 30 Nov
    for (const p of ['TT DELETED 1 DEC', 'TEST DELETED 29 NOV', 'NA DELETED 24 NOV', 'TEST DELETED 23 NOV']) {
      expect(text()).toContain(p);
    }
    expect(text()).not.toContain('ALREADY APPROVED DELETE');
    expect(text()).toContain('4 delete requests waiting for approval (all dates), out of 5 deleted records');
  });
});
