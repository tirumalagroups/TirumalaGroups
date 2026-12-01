/**
 * Invoice tables (New Invoice / Invoice Reports). Regular and ITR each have their own copies:
 * the supabase client picks the schema from the mode the app is in.
 * SQL: supabase/migrations/20261201000000_invoices.sql
 */
import { supabase } from './supabase';
import {
  InvoiceItem, TaxType, financialYear, formatInvoiceNo, nextInvoiceSeq,
} from '../services/invoiceCalc';

export interface InvoiceCompany {
  id: string;
  name: string;
  address: string;
  gstin: string;
  state_name: string;
  state_code: string;
  pan: string;
  email: string;
  phone: string;
  jurisdiction: string;
  invoice_prefix: string;
  number_with_year: boolean;
  start_number: number;
  start_fy: string;
  is_active: boolean;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface InvoiceBank {
  id: string;
  company_id: string;
  holder_name: string;
  bank_name: string;
  account_no: string;
  branch_ifsc: string;
  is_default: boolean;
  created_by?: string | null;
  created_at?: string;
}

export interface InvoiceParty {
  id: string;
  name: string;
  address: string;
  gstin: string;
  state_name: string;
  state_code: string;
  pan: string;
  phone: string;
  email: string;
  is_active: boolean;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

/** Copy of a company / party kept on the invoice */
export interface PartySnapshot {
  name: string;
  address: string;
  gstin: string;
  state_name: string;
  state_code: string;
  pan?: string;
  email?: string;
  phone?: string;
  jurisdiction?: string;
}

export interface BankSnapshot {
  holder_name: string;
  bank_name: string;
  account_no: string;
  branch_ifsc: string;
}

export interface Invoice {
  id: string;
  company_id: string;
  fy: string;
  invoice_seq: number;
  invoice_no: string;
  invoice_date: string;
  status: 'ACTIVE' | 'CANCELLED';
  seller: PartySnapshot;
  buyer_party_id: string | null;
  buyer: PartySnapshot;
  consignee_party_id: string | null;
  consignee: PartySnapshot;
  place_of_supply: string;
  place_of_supply_code: string;
  tax_type: TaxType;
  irn: string;
  ack_no: string;
  ack_date: string | null;
  signed_qr: string;
  eway_bill_no: string;
  delivery_note: string;
  payment_terms: string;
  reference_no_date: string;
  other_references: string;
  buyer_order_no: string;
  buyer_order_date: string | null;
  dispatch_doc_no: string;
  delivery_note_date: string | null;
  dispatched_through: string;
  destination: string;
  lr_rr_no: string;
  lr_rr_date: string | null;
  vehicle_no: string;
  terms_of_delivery: string;
  items: InvoiceItem[];
  total_qty: number;
  taxable_value: number;
  cgst: number;
  sgst: number;
  igst: number;
  round_off: number;
  grand_total: number;
  bank: BankSnapshot | Record<string, never>;
  declaration: string;
  cancel_reason: string;
  cancelled_by: string | null;
  cancelled_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_by: string | null;
  updated_at: string;
}

export type InvoiceInput = Omit<Invoice,
  'id' | 'fy' | 'invoice_seq' | 'invoice_no' | 'status' | 'cancel_reason' | 'cancelled_by' | 'cancelled_at' |
  'created_by' | 'created_at' | 'updated_by' | 'updated_at'>;

export const INVOICE_SQL_FILE = 'supabase/migrations/20261201000000_invoices.sql';

const isMissingTable = (error: any): boolean => {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return code === 'PGRST205' || code === '42P01' || (msg.includes('invoice') && (msg.includes('does not exist') || msg.includes('could not find')));
};

/** Turns a database error into a message an operator can act on */
export function invoiceError(error: any, what: string): Error {
  if (isMissingTable(error)) {
    return new Error(`The invoice tables are not set up yet. Ask the admin to run the SQL file ${INVOICE_SQL_FILE} in Supabase.`);
  }
  if (String(error?.code || '') === '42501' || /row-level security|permission denied/i.test(String(error?.message || ''))) {
    return new Error(`You are not allowed to ${what}. Only an admin can edit or cancel an invoice.`);
  }
  return new Error(`Could not ${what}: ${error?.message || error}`);
}

const db = () => supabase as any;
const now = () => new Date().toISOString();

// ---------------------------------------------------------------- companies

export async function listCompanies(): Promise<InvoiceCompany[]> {
  const { data, error } = await db().from('invoice_companies').select('*').order('name');
  if (error) throw invoiceError(error, 'load the companies');
  return data || [];
}

export async function saveCompany(c: Partial<InvoiceCompany> & { name: string }, user: string): Promise<InvoiceCompany> {
  const row: any = { ...c, updated_at: now() };
  delete row.created_at;
  if (c.id) {
    delete row.created_by;
    const { data, error } = await db().from('invoice_companies').update(row).eq('id', c.id).select().single();
    if (error) throw invoiceError(error, 'save the company');
    return data;
  }
  delete row.id;
  const { data, error } = await db().from('invoice_companies').insert([{ ...row, created_by: user }]).select().single();
  if (error) throw invoiceError(error, 'add the company');
  return data;
}

export async function deleteCompany(id: string): Promise<void> {
  const { count, error: cErr } = await db().from('invoices').select('id', { count: 'exact', head: true }).eq('company_id', id);
  if (cErr) throw invoiceError(cErr, 'check the company');
  if ((count || 0) > 0) throw new Error('This company has invoices, so it cannot be deleted. Untick "In use" instead.');
  const { error } = await db().from('invoice_companies').delete().eq('id', id);
  if (error) throw invoiceError(error, 'delete the company');
}

// ---------------------------------------------------------------- bank details

export async function listBanks(): Promise<InvoiceBank[]> {
  const { data, error } = await db().from('invoice_bank_accounts').select('*').order('created_at');
  if (error) throw invoiceError(error, 'load the bank details');
  return data || [];
}

export async function saveBank(b: Partial<InvoiceBank> & { company_id: string }, user: string): Promise<InvoiceBank> {
  const row: any = { ...b };
  delete row.created_at;
  if (b.is_default) {
    // only one default per company
    const { error } = await db().from('invoice_bank_accounts').update({ is_default: false }).eq('company_id', b.company_id);
    if (error) throw invoiceError(error, 'save the bank details');
  }
  if (b.id) {
    delete row.created_by;
    const { data, error } = await db().from('invoice_bank_accounts').update(row).eq('id', b.id).select().single();
    if (error) throw invoiceError(error, 'save the bank details');
    return data;
  }
  delete row.id;
  const { data, error } = await db().from('invoice_bank_accounts').insert([{ ...row, created_by: user }]).select().single();
  if (error) throw invoiceError(error, 'add the bank details');
  return data;
}

export async function deleteBank(id: string): Promise<void> {
  const { error } = await db().from('invoice_bank_accounts').delete().eq('id', id);
  if (error) throw invoiceError(error, 'delete the bank details');
}

// ---------------------------------------------------------------- parties

export async function listParties(): Promise<InvoiceParty[]> {
  const { data, error } = await db().from('invoice_parties').select('*').order('name');
  if (error) throw invoiceError(error, 'load the parties');
  return data || [];
}

export async function saveParty(p: Partial<InvoiceParty> & { name: string }, user: string): Promise<InvoiceParty> {
  const row: any = { ...p, updated_at: now() };
  delete row.created_at;
  if (p.id) {
    delete row.created_by;
    const { data, error } = await db().from('invoice_parties').update(row).eq('id', p.id).select().single();
    if (error) throw invoiceError(error, 'save the party');
    return data;
  }
  delete row.id;
  const { data, error } = await db().from('invoice_parties').insert([{ ...row, created_by: user }]).select().single();
  if (error) throw invoiceError(error, 'add the party');
  return data;
}

export async function deleteParty(id: string): Promise<void> {
  const { error } = await db().from('invoice_parties').delete().eq('id', id);
  if (error) throw invoiceError(error, 'delete the party');
}

// ---------------------------------------------------------------- invoices

export interface InvoiceFilter {
  from?: string;
  to?: string;
  companyId?: string;
  partyId?: string;
  status?: 'ACTIVE' | 'CANCELLED' | '';
}

export async function listInvoices(f: InvoiceFilter = {}): Promise<Invoice[]> {
  let q = db().from('invoices').select('*');
  if (f.from) q = q.gte('invoice_date', f.from);
  if (f.to) q = q.lte('invoice_date', f.to);
  if (f.companyId) q = q.eq('company_id', f.companyId);
  if (f.partyId) q = q.eq('buyer_party_id', f.partyId);
  if (f.status) q = q.eq('status', f.status);
  const { data, error } = await q.order('invoice_date', { ascending: true }).order('invoice_seq', { ascending: true });
  if (error) throw invoiceError(error, 'load the invoices');
  return data || [];
}

export async function getInvoice(id: string): Promise<Invoice | null> {
  const { data, error } = await db().from('invoices').select('*').eq('id', id).maybeSingle();
  if (error) throw invoiceError(error, 'load the invoice');
  return data || null;
}

async function usedSeqs(companyId: string, fy: string): Promise<number[]> {
  const { data, error } = await db().from('invoices').select('invoice_seq').eq('company_id', companyId).eq('fy', fy);
  if (error) throw invoiceError(error, 'work out the invoice number');
  return (data || []).map((r: any) => Number(r.invoice_seq));
}

/** The number the next invoice of this company on this date will get */
export async function previewNextNumber(company: InvoiceCompany, invoiceDate: string): Promise<{ fy: string; seq: number; invoiceNo: string }> {
  const fy = financialYear(invoiceDate);
  const seq = nextInvoiceSeq(company, fy, await usedSeqs(company.id, fy));
  return { fy, seq, invoiceNo: formatInvoiceNo(company, fy, seq) };
}

/** Saves a new invoice with the next free number (tries again if someone else took that number first). */
export async function createInvoice(input: InvoiceInput, company: InvoiceCompany, user: string): Promise<Invoice> {
  const fy = financialYear(input.invoice_date);
  if (!fy) throw new Error('Enter the invoice date.');
  for (let attempt = 0; attempt < 4; attempt++) {
    const seq = nextInvoiceSeq(company, fy, await usedSeqs(company.id, fy));
    const invoiceNo = formatInvoiceNo(company, fy, seq);
    const row = {
      ...input,
      fy,
      invoice_seq: seq,
      invoice_no: invoiceNo,
      // Dispatch Doc No: the invoice number unless typed
      dispatch_doc_no: input.dispatch_doc_no || invoiceNo,
      status: 'ACTIVE',
      created_by: user,
      updated_by: user,
    };
    const { data, error } = await db().from('invoices').insert([row]).select().single();
    if (!error) return data;
    if (String(error.code) !== '23505') throw invoiceError(error, 'save the invoice');
  }
  throw new Error('Could not get a free invoice number. Please try saving again.');
}

/** Admin only: changes an invoice. The company, number and financial year stay as they are. */
export async function updateInvoice(id: string, input: InvoiceInput, existing: Invoice, user: string): Promise<Invoice> {
  if (existing.status === 'CANCELLED') throw new Error('A cancelled invoice cannot be changed.');
  if (financialYear(input.invoice_date) !== existing.fy) {
    throw new Error(`The date must stay in the financial year ${existing.fy} of invoice ${existing.invoice_no}.`);
  }
  const row: any = { ...input, company_id: existing.company_id, updated_by: user, updated_at: now() };
  const { data, error } = await db().from('invoices').update(row).eq('id', id).select().single();
  if (error) throw invoiceError(error, 'save the invoice');
  return data;
}

/** Admin only: cancels an invoice. It stays in the list (marked cancelled) and keeps its number. */
export async function cancelInvoice(id: string, reason: string, user: string): Promise<void> {
  const { error } = await db().from('invoices')
    .update({ status: 'CANCELLED', cancel_reason: reason, cancelled_by: user, cancelled_at: now(), updated_by: user, updated_at: now() })
    .eq('id', id);
  if (error) throw invoiceError(error, 'cancel the invoice');
}
