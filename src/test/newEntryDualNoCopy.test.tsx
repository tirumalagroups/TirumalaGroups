/**
 * New Entry > Dual Entry (12 Dec 2026): nothing is copied from the main entry. Typing Credit (or a
 * quantity) in the main entry leaves the dual Credit / Debit / Quantity boxes empty and unlocked; the
 * user types them. Inside the dual entry, Credit and Debit still lock each other (as in the main entry).
 * (Before: main Credit 100 filled dual Debit 100 and locked the dual Credit box; quantities flipped too.)
 */
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Any database call returns "nothing", so the page renders without the live database
const { chain } = vi.hoisted(() => {
  const chain: any = new Proxy(function () {}, {
    get: (_t, k) => (k === 'then' ? (res: any) => res({ data: [], error: null, count: 0 }) : chain),
    apply: () => chain,
  });
  return { chain };
});
vi.mock('../lib/supabase', () => ({ supabase: chain }));
vi.mock('../lib/supabaseDatabase', () => ({
  supabase: chain,
  supabaseDB: new Proxy({}, { get: () => async () => [] }),
}));
vi.mock('../lib/offlineMasterData', () => ({ fetchAndCacheMasterData: async () => undefined }));
vi.mock('../utils/addPaymentModeColumn', () => ({
  checkPaymentModeColumnExists: async () => ({ exists: true }),
  getAddColumnSQL: () => '',
}));
vi.mock('../hooks/useCashBookData', () => ({
  useCreateCashBookEntry: () => ({ mutateAsync: vi.fn() }),
  useBulkCashBookOperations: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock('../hooks/useDashboardData', () => ({
  useDropdownData: () => ({ companies: [] }),
  useRecentEntriesByDate: () => ({ data: [], isLoading: false }),
}));
vi.mock('@tanstack/react-query', async (orig) => ({
  ...(await orig<any>()),
  useQueryClient: () => new Proxy({}, { get: () => vi.fn() }),
}));
vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { username: 'MADHAV 1', is_admin: true, features: [] }, isAdmin: true })
}));
vi.mock('../contexts/TableModeContext', () => ({
  useTableMode: () => ({ mode: 'regular', isITRMode: false, isFinanceMode: false })
}));
vi.mock('../contexts/BookContext', () => ({ useBook: () => ({ currentBook: { id: 'b1', book_code: 'REG', is_locked: false } }) }));
vi.mock('../contexts/OfflineContext', () => ({ useOffline: () => ({ isOnline: false }) }));
vi.mock('react-hot-toast', () => {
  const t: any = vi.fn();
  t.success = vi.fn(); t.error = vi.fn(); t.loading = vi.fn(); t.dismiss = vi.fn();
  return { default: t };
});

import NewEntry from '../pages/NewEntry';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const settle = async (ms = 80) => { await act(async () => { await new Promise(r => setTimeout(r, ms)); }); };
const type = async (el: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle();
};
const tick = async (id: string) => { await act(async () => { (container.querySelector(`#${id}`) as HTMLInputElement).click(); }); await settle(); };
// [main, dual] boxes with this placeholder
const boxes = (placeholder: string) => Array.from(container.querySelectorAll(`input[placeholder="${placeholder}"]`)) as HTMLInputElement[];
// quantity boxes sit under their label; the main form's come first
const qty = (label: string) =>
  Array.from(container.querySelectorAll('label'))
    .filter(l => (l.textContent || '').trim().startsWith(label))
    .map(l => l.parentElement!.querySelector('input') as HTMLInputElement);

describe('New Entry: Dual Entry copies nothing from the main entry', () => {
  beforeEach(async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root.render(<MemoryRouter><NewEntry /></MemoryRouter>); });
    await settle(200);
    await tick('dualEntryEnabled');
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  it('main Credit 100: dual Credit and Debit stay empty and unlocked', async () => {
    const [mainCredit, dualCredit] = boxes('Enter credit amount');
    const [, dualDebit] = boxes('Enter debit amount');
    expect(dualCredit).toBeTruthy();
    await type(mainCredit, '100');
    expect(dualCredit.value).toBe('');
    expect(dualDebit.value).toBe('');
    expect(dualCredit.disabled).toBe(false);
    expect(dualDebit.disabled).toBe(false);
  });

  it('main Debit 100: nothing copied either', async () => {
    const [, dualCredit] = boxes('Enter credit amount');
    const [mainDebit, dualDebit] = boxes('Enter debit amount');
    await type(mainDebit, '100');
    expect(dualCredit.value).toBe('');
    expect(dualDebit.value).toBe('');
    expect(dualCredit.disabled).toBe(false);
  });

  it('dual Credit can be typed on the same side as the main entry and locks only the dual Debit', async () => {
    const [mainCredit, dualCredit] = boxes('Enter credit amount');
    const [, dualDebit] = boxes('Enter debit amount');
    await type(mainCredit, '100');
    await type(dualCredit, '100');
    expect(dualCredit.value).toBe('100');
    expect(dualDebit.disabled).toBe(true);
  });

  it('quantities are not copied: main Purchase 5 leaves both dual quantity boxes empty and unlocked', async () => {
    await tick('quantityChecked');
    const [mainPurchase, dualPurchase] = qty('Purchase Quantity');
    const [, dualSale] = qty('Sale Quantity');
    expect(dualPurchase).toBeTruthy();
    await type(mainPurchase, '5');
    expect(mainPurchase.value).toBe('5');
    expect(dualPurchase.value).toBe('');
    expect(dualSale.value).toBe('');
    expect(dualPurchase.disabled).toBe(false);
    expect(dualSale.disabled).toBe(false);
  });
});
