/**
 * "Companies, Parties & Banks" tab of New Invoice: the saved sellers, buyers / consignees and bank
 * details. Anyone with the menu can add and change them; only an admin deletes.
 */
import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Edit, Plus, Trash2 } from 'lucide-react';
import Button from '../UI/Button';
import {
  InvoiceBank, InvoiceCompany, InvoiceParty, deleteBank, deleteCompany, deleteParty,
} from '../../lib/invoiceDB';
import { BankForm, CompanyForm, PartyForm } from './InvoiceMasterForms';

interface Props {
  companies: InvoiceCompany[];
  parties: InvoiceParty[];
  banks: InvoiceBank[];
  user: string;
  isAdmin: boolean;
  onChanged: () => void;
}

const th = 'px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase border-b';
const td = 'px-3 py-2 text-sm text-gray-800 border-b align-top';

const InvoiceLists: React.FC<Props> = ({ companies, parties, banks, user, isAdmin, onChanged }) => {
  const [companyForm, setCompanyForm] = useState<{ open: boolean; item: InvoiceCompany | null }>({ open: false, item: null });
  const [partyForm, setPartyForm] = useState<{ open: boolean; item: InvoiceParty | null }>({ open: false, item: null });
  const [bankForm, setBankForm] = useState<{ open: boolean; item: InvoiceBank | null; companyId?: string }>({ open: false, item: null });
  const [confirm, setConfirm] = useState<{ kind: 'company' | 'party' | 'bank'; id: string; name: string } | null>(null);

  const doDelete = async () => {
    if (!confirm) return;
    try {
      if (confirm.kind === 'company') await deleteCompany(confirm.id);
      else if (confirm.kind === 'party') await deleteParty(confirm.id);
      else await deleteBank(confirm.id);
      toast.success('Deleted');
      onChanged();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setConfirm(null);
    }
  };

  const companyName = (id: string) => companies.find(c => c.id === id)?.name || '';

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-lg border border-gray-200 shadow-sm">
        <div className="flex items-center justify-between px-4 py-3 border-b">
          <div>
            <h3 className="font-semibold text-gray-900">Our Companies (Seller)</h3>
            <p className="text-xs text-gray-500">The company that makes the invoice. Its address, GSTIN and PAN print at the top and bottom.</p>
          </div>
          <Button size="sm" icon={Plus} onClick={() => setCompanyForm({ open: true, item: null })}>Add Company</Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead><tr><th className={th}>Name</th><th className={th}>GSTIN</th><th className={th}>State</th><th className={th}>Numbers</th><th className={th}>In use</th><th className={th}></th></tr></thead>
            <tbody>
              {companies.length === 0 && <tr><td className={td} colSpan={6}>No company yet. Add the company that makes the invoices.</td></tr>}
              {companies.map(c => (
                <tr key={c.id}>
                  <td className={td}><div className="font-semibold">{c.name}</div><div className="text-xs text-gray-500 whitespace-pre-line">{c.address}</div></td>
                  <td className={td}>{c.gstin}</td>
                  <td className={td}>{c.state_name}{c.state_code ? ` (${c.state_code})` : ''}</td>
                  <td className={td}>{c.invoice_prefix || ''}{c.number_with_year ? 'YY-YY/' : ''}N{c.start_fy ? `, starts at ${c.start_number} in ${c.start_fy}` : ''}</td>
                  <td className={td}>{c.is_active ? 'Yes' : 'No'}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>
                    <button type="button" className="p-1 text-blue-600 hover:bg-blue-50 rounded" title="Edit" onClick={() => setCompanyForm({ open: true, item: c })}><Edit className="w-4 h-4" /></button>
                    {isAdmin && <button type="button" className="p-1 text-red-600 hover:bg-red-50 rounded ml-1" title="Delete" onClick={() => setConfirm({ kind: 'company', id: c.id, name: c.name })}><Trash2 className="w-4 h-4" /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-white rounded-lg border border-gray-200 shadow-sm">
        <div className="flex items-center justify-between px-4 py-3 border-b">
          <div>
            <h3 className="font-semibold text-gray-900">Bank Details</h3>
            <p className="text-xs text-gray-500">Printed under "Company's Bank Details". The default one is picked for new invoices.</p>
          </div>
          <Button size="sm" icon={Plus} onClick={() => setBankForm({ open: true, item: null })} disabled={companies.length === 0}>Add Bank Details</Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead><tr><th className={th}>Company</th><th className={th}>A/c Holder</th><th className={th}>Bank</th><th className={th}>A/c No.</th><th className={th}>Branch & IFSC</th><th className={th}>Default</th><th className={th}></th></tr></thead>
            <tbody>
              {banks.length === 0 && <tr><td className={td} colSpan={7}>No bank details yet.</td></tr>}
              {banks.map(b => (
                <tr key={b.id}>
                  <td className={td}>{companyName(b.company_id)}</td>
                  <td className={td}>{b.holder_name}</td>
                  <td className={td}>{b.bank_name}</td>
                  <td className={td}>{b.account_no}</td>
                  <td className={td}>{b.branch_ifsc}</td>
                  <td className={td}>{b.is_default ? 'Yes' : ''}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>
                    <button type="button" className="p-1 text-blue-600 hover:bg-blue-50 rounded" title="Edit" onClick={() => setBankForm({ open: true, item: b })}><Edit className="w-4 h-4" /></button>
                    {isAdmin && <button type="button" className="p-1 text-red-600 hover:bg-red-50 rounded ml-1" title="Delete" onClick={() => setConfirm({ kind: 'bank', id: b.id, name: `${b.bank_name} ${b.account_no}` })}><Trash2 className="w-4 h-4" /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-white rounded-lg border border-gray-200 shadow-sm">
        <div className="flex items-center justify-between px-4 py-3 border-b">
          <div>
            <h3 className="font-semibold text-gray-900">Parties (Buyer / Consignee)</h3>
            <p className="text-xs text-gray-500">Picked as "Buyer (Bill to)" and "Consignee (Ship to)". Their address and GSTIN fill in by themselves.</p>
          </div>
          <Button size="sm" icon={Plus} onClick={() => setPartyForm({ open: true, item: null })}>Add Party</Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead><tr><th className={th}>Name</th><th className={th}>GSTIN</th><th className={th}>State</th><th className={th}>Phone</th><th className={th}>In use</th><th className={th}></th></tr></thead>
            <tbody>
              {parties.length === 0 && <tr><td className={td} colSpan={6}>No party yet.</td></tr>}
              {parties.map(p => (
                <tr key={p.id}>
                  <td className={td}><div className="font-semibold">{p.name}</div><div className="text-xs text-gray-500 whitespace-pre-line">{p.address}</div></td>
                  <td className={td}>{p.gstin}</td>
                  <td className={td}>{p.state_name}{p.state_code ? ` (${p.state_code})` : ''}</td>
                  <td className={td}>{p.phone}</td>
                  <td className={td}>{p.is_active ? 'Yes' : 'No'}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>
                    <button type="button" className="p-1 text-blue-600 hover:bg-blue-50 rounded" title="Edit" onClick={() => setPartyForm({ open: true, item: p })}><Edit className="w-4 h-4" /></button>
                    {isAdmin && <button type="button" className="p-1 text-red-600 hover:bg-red-50 rounded ml-1" title="Delete" onClick={() => setConfirm({ kind: 'party', id: p.id, name: p.name })}><Trash2 className="w-4 h-4" /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {companyForm.open && (
        <CompanyForm initial={companyForm.item} user={user} onClose={() => setCompanyForm({ open: false, item: null })}
          onSaved={() => { setCompanyForm({ open: false, item: null }); onChanged(); }} />
      )}
      {partyForm.open && (
        <PartyForm initial={partyForm.item} user={user} onClose={() => setPartyForm({ open: false, item: null })}
          onSaved={() => { setPartyForm({ open: false, item: null }); onChanged(); }} />
      )}
      {bankForm.open && (
        <BankForm initial={bankForm.item} companies={companies} companyId={bankForm.companyId} user={user}
          onClose={() => setBankForm({ open: false, item: null })}
          onSaved={() => { setBankForm({ open: false, item: null }); onChanged(); }} />
      )}
      {confirm && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-5">
            <h3 className="text-lg font-semibold text-gray-900">Delete?</h3>
            <p className="text-sm text-gray-700 mt-2">Delete <b>{confirm.name}</b>? Invoices already made keep their own copy of these details.</p>
            <div className="flex justify-end gap-2 mt-5">
              <Button variant="secondary" onClick={() => setConfirm(null)}>Keep</Button>
              <Button variant="danger" onClick={doDelete}>Delete</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InvoiceLists;
