/**
 * Deleted Records calendar (17 Dec 2026, this page only): a red dot on the ENTRY DATE of every deleted
 * entry, whether the delete is approved or still waiting. Picking a date lists the entries of that date.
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
const rec = (id: string, entry: Date, deleted: Date, approved: any) => ({
  id, sno: 1, c_date: format(entry, 'yyyy-MM-dd'), company_name: 'BR AND BVT A/C', acc_name: 'EXPENCES A/C', sub_acc_name: '',
  particulars: `DEL ${id}`, credit: 1, debit: 0, staff: 'D A/C', users: 'MADHAV 1', approved, edited: false,
  deleted_by: 'MADHAV 1', deleted_at: deleted.toISOString(),
});

describe('Deleted Records: red dots on the entry date, approved or not', () => {
  beforeEach(async () => {
    fake.deleted = [
      rec('e1', dayAt(1), dayAt(5), false),  // entry day 1, deleted day 5, waiting
      rec('e2', dayAt(2), dayAt(5), true),   // entry day 2, deleted day 5, approved
      rec('e3', dayAt(3), dayAt(3), null),   // entry day 3, deleted the same day, no status yet
    ];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root.render(<MemoryRouter><DeletedRecords /></MemoryRouter>); });
    await settle(150);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  const openCalendar = async () => {
    const input = container.querySelector('input[placeholder="Select date..."]') as HTMLInputElement;
    await act(async () => { input.click(); });
    await settle();
  };
  const cell = (d: Date) =>
    Array.from(container.querySelectorAll('.calendar-container button'))
      .find(b => (b.textContent || '').trim() === String(d.getDate()) && !b.className.includes('text-gray-300')) as HTMLElement;
  const hasDot = (d: Date) => !!cell(d).querySelector('.rounded-full');
  const listed = () => Array.from(container.querySelectorAll('tbody tr')).map(tr => tr.textContent || '').join(' | ');

  it('dots on every entry date with a delete, approved or waiting, and not on the delete day', async () => {
    await openCalendar();
    expect(container.textContent).toContain('Entries deleted from this date');
    expect(hasDot(dayAt(1))).toBe(true);   // waiting
    expect(hasDot(dayAt(2))).toBe(true);   // approved: still a dot
    expect(hasDot(dayAt(3))).toBe(true);   // no status yet
    expect(hasDot(dayAt(4))).toBe(false);  // nothing deleted
    expect(hasDot(dayAt(5))).toBe(false);  // only the day of the delete, not an entry date
  });

  it('today is light blue, not red', async () => {
    await openCalendar();
    const t = cell(new Date());
    expect(t.className).toContain('bg-blue-100');
    expect(t.className).not.toMatch(/(^|\s)bg-red-\d/);  // hover:bg-red-100 is fine
  });

  it('picking a date lists the deleted entries of that entry date', async () => {
    await openCalendar();
    await act(async () => { cell(dayAt(2)).click(); });
    await settle();
    expect(listed()).toContain('DEL e2');
    expect(listed()).not.toContain('DEL e1');
    expect(listed()).not.toContain('DEL e3');
  });
});
