/**
 * Add / edit forms for the invoice lists: our companies (sellers), parties (buyers / consignees)
 * and bank details. Used as pop-ups on the New Invoice page and in its "Companies, Parties & Banks" tab.
 */
import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';
import Button from '../UI/Button';
import Input from '../UI/Input';
import {
  InvoiceBank, InvoiceCompany, InvoiceParty, saveBank, saveCompany, saveParty,
} from '../../lib/invoiceDB';
import { GST_STATES, financialYear, fromGstin, isValidGstin, stateName } from '../../services/invoiceCalc';
import { getLocalBusinessDateISO } from '../../utils/dateUtils';

const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center overflow-y-auto p-4">
    <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl my-6">
      <div className="flex items-center justify-between px-5 py-3 border-b">
        <h3 className="text-lg font-semibold text-gray-900">{title}</h3>
        <button type="button" onClick={onClose} className="p-1 rounded hover:bg-gray-100" aria-label="Close"><X className="w-5 h-5" /></button>
      </div>
      <div className="p-5">{children}</div>
    </div>
  </div>
);

export const StateSelect: React.FC<{ value: string; onChange: (code: string) => void; label?: string }> = ({ value, onChange, label = 'State' }) => (
  <div>
    <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
    <select
      value={value}
      onChange={e => onChange(e.target.value)}
      className="w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
    >
      <option value="">SELECT STATE</option>
      {GST_STATES.map(s => <option key={s.code} value={s.code}>{s.code} - {s.name}</option>)}
    </select>
  </div>
);

const TextArea: React.FC<{ label: string; value: string; onChange: (v: string) => void; rows?: number; placeholder?: string }> = ({ label, value, onChange, rows = 3, placeholder }) => (
  <div>
    <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
    <textarea
      value={value}
      rows={rows}
      placeholder={placeholder}
      onChange={e => onChange(e.target.value)}
      className="w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
    />
  </div>
);

const GstinHint: React.FC<{ gstin: string }> = ({ gstin }) =>
  gstin && !isValidGstin(gstin)
    ? <p className="text-xs text-amber-700 mt-1">This does not look like a GSTIN (15 characters, e.g. 36AAQFT4671G1ZP). It is saved as typed.</p>
    : null;

// ---------------------------------------------------------------- company

const emptyCompany = (): Partial<InvoiceCompany> => ({
  name: '', address: '', gstin: '', state_name: '', state_code: '', pan: '', email: '', phone: '', jurisdiction: '',
  invoice_prefix: '', number_with_year: false, start_number: 1, start_fy: financialYear(getLocalBusinessDateISO()), is_active: true,
});

export const CompanyForm: React.FC<{
  initial?: InvoiceCompany | null;
  user: string;
  onClose: () => void;
  onSaved: (c: InvoiceCompany) => void;
}> = ({ initial, user, onClose, onSaved }) => {
  const [c, setC] = useState<Partial<InvoiceCompany>>(() => initial ? { ...initial } : emptyCompany());
  const [saving, setSaving] = useState(false);
  const set = (k: keyof InvoiceCompany, v: any) => setC(p => ({ ...p, [k]: v }));

  const onGstin = (v: string) => {
    const g = v.toUpperCase().trim();
    const info = fromGstin(g);
    setC(p => ({
      ...p,
      gstin: g,
      state_code: info.stateCode || p.state_code,
      state_name: info.stateName || p.state_name,
      pan: info.pan && !p.pan ? info.pan : p.pan,
    }));
  };

  const save = async () => {
    if (!String(c.name || '').trim()) { toast.error('Enter the company name'); return; }
    setSaving(true);
    try {
      const saved = await saveCompany({ ...c, name: String(c.name).trim(), start_number: Math.max(1, Number(c.start_number) || 1) } as any, user);
      toast.success(initial ? 'Company saved' : 'Company added');
      onSaved(saved);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={initial ? 'Edit Company (Seller)' : 'Add Company (Seller)'} onClose={onClose}>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Input label="Company Name" required value={c.name || ''} onChange={v => set('name', v)} className="md:col-span-2" />
        <div className="md:col-span-2"><TextArea label="Address" value={c.address || ''} onChange={v => set('address', v)} placeholder="13-28, MAIN ROAD, JAGDEVPUR" /></div>
        <div>
          <Input label="GSTIN/UIN" value={c.gstin || ''} onChange={onGstin} maxLength={15} />
          <GstinHint gstin={c.gstin || ''} />
        </div>
        <StateSelect value={c.state_code || ''} onChange={code => setC(p => ({ ...p, state_code: code, state_name: stateName(code) }))} />
        <Input label="PAN" value={c.pan || ''} onChange={v => set('pan', v.toUpperCase())} maxLength={10} />
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">E-Mail</label>
          <input type="email" value={c.email || ''} onChange={e => set('email', e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
        </div>
        <Input label="Phone" value={c.phone || ''} onChange={v => set('phone', v)} />
        <Input label="Jurisdiction (printed: SUBJECT TO ... JURISDICTION)" value={c.jurisdiction || ''} onChange={v => set('jurisdiction', v)} placeholder="GAJWEL" />
      </div>
      <div className="mt-5 border-t pt-4">
        <h4 className="text-sm font-semibold text-gray-800 mb-2">Invoice numbers</h4>
        <p className="text-xs text-gray-500 mb-3">Numbers run from 1 every financial year (1 April to 31 March). Use the start number to carry on from the number you have already reached this year.</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Input label="Prefix (optional)" value={c.invoice_prefix || ''} onChange={v => set('invoice_prefix', v)} placeholder="e.g. TT/" />
          <label className="flex items-center gap-2 mt-7 text-sm text-gray-700">
            <input type="checkbox" checked={!!c.number_with_year} onChange={e => set('number_with_year', e.target.checked)} />
            Add the year (e.g. TT/26-27/33)
          </label>
          <Input label="Start number" type="number" value={String(c.start_number ?? 1)} onChange={v => set('start_number', v)} min={1} />
          <Input label="for financial year" value={c.start_fy || ''} onChange={v => set('start_fy', v)} placeholder="2026-27" />
        </div>
        <label className="flex items-center gap-2 mt-4 text-sm text-gray-700">
          <input type="checkbox" checked={c.is_active !== false} onChange={e => set('is_active', e.target.checked)} />
          In use (shown in the company list)
        </label>
      </div>
      <div className="flex justify-end gap-2 mt-6">
        <Button variant="secondary" onClick={onClose}>Close</Button>
        <Button onClick={save} disabled={saving}>{saving ? 'Saving...' : 'Save'}</Button>
      </div>
    </Modal>
  );
};

// ---------------------------------------------------------------- party

const emptyParty = (): Partial<InvoiceParty> => ({
  name: '', address: '', gstin: '', state_name: '', state_code: '', pan: '', phone: '', email: '', is_active: true,
});

export const PartyForm: React.FC<{
  initial?: InvoiceParty | null;
  user: string;
  onClose: () => void;
  onSaved: (p: InvoiceParty) => void;
}> = ({ initial, user, onClose, onSaved }) => {
  const [p, setP] = useState<Partial<InvoiceParty>>(() => initial ? { ...initial } : emptyParty());
  const [saving, setSaving] = useState(false);
  const set = (k: keyof InvoiceParty, v: any) => setP(x => ({ ...x, [k]: v }));

  const onGstin = (v: string) => {
    const g = v.toUpperCase().trim();
    const info = fromGstin(g);
    setP(x => ({
      ...x,
      gstin: g,
      state_code: info.stateCode || x.state_code,
      state_name: info.stateName || x.state_name,
      pan: info.pan && !x.pan ? info.pan : x.pan,
    }));
  };

  const save = async () => {
    if (!String(p.name || '').trim()) { toast.error('Enter the party name'); return; }
    setSaving(true);
    try {
      const saved = await saveParty({ ...p, name: String(p.name).trim() } as any, user);
      toast.success(initial ? 'Party saved' : 'Party added');
      onSaved(saved);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={initial ? 'Edit Party (Buyer / Consignee)' : 'Add Party (Buyer / Consignee)'} onClose={onClose}>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Input label="Party Name" required value={p.name || ''} onChange={v => set('name', v)} className="md:col-span-2" />
        <div className="md:col-span-2"><TextArea label="Address" value={p.address || ''} onChange={v => set('address', v)} placeholder="10-172, OPP BUS STAND, GAJWEL" /></div>
        <div>
          <Input label="GSTIN/UIN" value={p.gstin || ''} onChange={onGstin} maxLength={15} />
          <GstinHint gstin={p.gstin || ''} />
        </div>
        <StateSelect value={p.state_code || ''} onChange={code => setP(x => ({ ...x, state_code: code, state_name: stateName(code) }))} />
        <Input label="PAN" value={p.pan || ''} onChange={v => set('pan', v.toUpperCase())} maxLength={10} />
        <Input label="Phone" value={p.phone || ''} onChange={v => set('phone', v)} />
        <div className="md:col-span-2">
          <label className="block text-sm font-medium text-gray-700 mb-1">E-Mail</label>
          <input type="email" value={p.email || ''} onChange={e => set('email', e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
        </div>
      </div>
      <label className="flex items-center gap-2 mt-4 text-sm text-gray-700">
        <input type="checkbox" checked={p.is_active !== false} onChange={e => set('is_active', e.target.checked)} />
        In use (shown in the party list)
      </label>
      <div className="flex justify-end gap-2 mt-6">
        <Button variant="secondary" onClick={onClose}>Close</Button>
        <Button onClick={save} disabled={saving}>{saving ? 'Saving...' : 'Save'}</Button>
      </div>
    </Modal>
  );
};

// ---------------------------------------------------------------- bank

export const BankForm: React.FC<{
  initial?: InvoiceBank | null;
  companies: InvoiceCompany[];
  companyId?: string;
  user: string;
  onClose: () => void;
  onSaved: (b: InvoiceBank) => void;
}> = ({ initial, companies, companyId, user, onClose, onSaved }) => {
  const [b, setB] = useState<Partial<InvoiceBank>>(() => initial ? { ...initial } : {
    company_id: companyId || '', holder_name: '', bank_name: '', account_no: '', branch_ifsc: '', is_default: true,
  });
  const [saving, setSaving] = useState(false);
  const set = (k: keyof InvoiceBank, v: any) => setB(x => ({ ...x, [k]: v }));

  // A/c holder defaults to the company name
  useEffect(() => {
    if (initial || b.holder_name) return;
    const co = companies.find(c => c.id === b.company_id);
    if (co) setB(x => ({ ...x, holder_name: co.name }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b.company_id]);

  const save = async () => {
    if (!b.company_id) { toast.error('Choose the company'); return; }
    if (!String(b.bank_name || '').trim() || !String(b.account_no || '').trim()) { toast.error('Enter the bank name and account number'); return; }
    setSaving(true);
    try {
      const saved = await saveBank(b as any, user);
      toast.success(initial ? 'Bank details saved' : 'Bank details added');
      onSaved(saved);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={initial ? 'Edit Bank Details' : 'Add Bank Details'} onClose={onClose}>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="md:col-span-2">
          <label className="block text-sm font-medium text-gray-700 mb-1">Company</label>
          <select
            value={b.company_id || ''}
            onChange={e => set('company_id', e.target.value)}
            disabled={!!initial}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100"
          >
            <option value="">SELECT COMPANY</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <Input label="A/c Holder's Name" value={b.holder_name || ''} onChange={v => set('holder_name', v)} className="md:col-span-2" />
        <Input label="Bank Name" required value={b.bank_name || ''} onChange={v => set('bank_name', v)} placeholder="UNION BANK OF INDIA" />
        <Input label="A/c No." required value={b.account_no || ''} onChange={v => set('account_no', v)} />
        <Input label="Branch & IFS Code" value={b.branch_ifsc || ''} onChange={v => set('branch_ifsc', v)} placeholder="GAJWEL & UBIN0815748" className="md:col-span-2" />
      </div>
      <label className="flex items-center gap-2 mt-4 text-sm text-gray-700">
        <input type="checkbox" checked={!!b.is_default} onChange={e => set('is_default', e.target.checked)} />
        Use these bank details by default for this company
      </label>
      <div className="flex justify-end gap-2 mt-6">
        <Button variant="secondary" onClick={onClose}>Close</Button>
        <Button onClick={save} disabled={saving}>{saving ? 'Saving...' : 'Save'}</Button>
      </div>
    </Modal>
  );
};
