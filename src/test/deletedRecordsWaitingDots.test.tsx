/**
 * Deleted Records calendar (4 Dec 2026): a red dot only on days that still have a delete WAITING for
 * approval (the day it was deleted, local time). Approved deletes do not keep a dot.
 */
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { format, addDays, startOfMonth } from 'date-fns';

const fake = vi.hoisted(() => ({ deleted: [] as any[] }));

vi.mock('../lib/supabaseDatabase', () => ({
  supabase: {},
  supabaseDB: {
    debugDeletedRecords: async () => undefined,
    getDeletedCashBook: async () => fake.deleted,
    getCompanies: async () => [],
    getUsers: async () => [],
    restoreCashBookEntry: vi.fn(),
  },
}));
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

import DeletedRecords from '../pages/DeletedRecords';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const settle = async (ms = 100) => { await act(async () => { await new Promise(r => setTimeout(r, ms)); }); };

// days inside the month the calendar opens on (this month), at local noon
const first = startOfMonth(new Date());
const dayAt = (n: number) => { const d = addDays(first, n); d.setHours(12, 0, 0, 0); return d; };
const rec = (id: string, d: Date, approved: any) => ({
  id, sno: 1, c_date: format(d, 'yyyy-MM-dd'), company_name: 'BR AND BVT A/C', acc_name: 'EXPENCES A/C', sub_acc_name: '',
  particulars: `DEL ${id}`, credit: 1, debit: 0, staff: 'D A/C', users: 'MADHAV 1', approved, edited: false,
  deleted_by: 'MADHAV 1', deleted_at: d.toISOString(),
});

describe('Deleted Records: red dots only for deletes waiting for approval', () => {
  beforeEach(async () => {
    fake.deleted = [rec('w1', dayAt(1), false), rec('a1', dayAt(2), true), rec('w2', dayAt(3), null)];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root.render(<MemoryRouter><DeletedRecords /></MemoryRouter>); });
    await settle(150);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  it('dots on the waiting days only', async () => {
    const input = container.querySelector('input[placeholder="Select date..."]') as HTMLInputElement;
    await act(async () => { input.click(); });
    await settle();
    expect(container.textContent).toContain('Delete waiting for approval');
    const cell = (d: Date) =>
      Array.from(container.querySelectorAll('.calendar-container button'))
        .find(b => (b.textContent || '').trim() === String(d.getDate()) && !b.className.includes('text-gray-300')) as HTMLElement;
    const hasDot = (d: Date) => !!cell(d).querySelector('.rounded-full');
    expect(hasDot(dayAt(1))).toBe(true);   // waiting
    expect(hasDot(dayAt(2))).toBe(false);  // already approved
    expect(hasDot(dayAt(3))).toBe(true);   // waiting (no status yet)
    expect(hasDot(dayAt(4))).toBe(false);  // nothing deleted
  });
});
