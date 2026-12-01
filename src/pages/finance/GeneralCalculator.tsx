import { getLocalBusinessDateISO } from '../../utils/dateUtils';
import React, { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import Card from '../../components/UI/Card';
import { FinanceSmartCalendar } from '../../components/finance/FinanceSmartCalendar';
import { 
  ArrowLeft, 
  Printer 
} from 'lucide-react';
import FinancePrintPreview from '../../components/finance/FinancePrintPreview';

import { financeLedgerSettingsService } from '../../services/financeLedgerSettingsService';
import { FinanceLedgerSetting } from '../../lib/supabaseFinance';
import { buildHPContract, hpCalculatorFigures } from '../../services/hpLedgerEngine';

const LOAN_LABELS: Record<string, string> = {
  'CD': 'CASH DEPOSIT (CD)',
  'HP': 'HIRE PURCHASE (HP)',
  'STBD': 'SHORT TERM BUSINESS DEPOSIT (STBD)',
  'TBD': 'TERM BUSINESS DEPOSIT (TBD)'
};

const FALLBACKS: Record<string, any> = {
  'CD': { rate: 3, overdue: 0.75, method: 'SIMPLE_DAILY' },
  'HP': { rate: 3, overdue: 0.75, method: 'FLAT_EMI' },
  'STBD': { rate: 3, overdue: 0.75, method: 'FLAT_EMI' },
  'TBD': { rate: 3, overdue: 0.75, method: 'COMPOUND_MONTHLY' }
};

const GeneralCalculator: React.FC = () => {
  const navigate = useNavigate();

  // Inputs State
  const [loanType, setLoanType] = useState<string>('CD');
  const [principal, setPrincipal] = useState<string>('100000');
  const [loanDate, setLoanDate] = useState<string>(() => getLocalBusinessDateISO());
  const [period, setPeriod] = useState<string>('365');
  const [rate, setRate] = useState<string>('3');
  const [overdue, setOverdue] = useState<string>('0.75');
  const [overdueDays, setOverdueDays] = useState<string>('0');
  const [amountPaid, setAmountPaid] = useState<string>('0');
  const [documentVal, setDocumentVal] = useState<string>('100');
  // HP only: days between installments (the HP Ledger's period)
  const [hpDays, setHpDays] = useState<string>('30');

  // Print Preview Modal State
  const [showPrintModal, setShowPrintModal] = useState(false);

  const [ledgerSettings, setLedgerSettings] = useState<Record<string, FinanceLedgerSetting>>({});

  useEffect(() => {
    const fetchSettings = async () => {
      const settings = await financeLedgerSettingsService.getAllLedgerSettings();
      setLedgerSettings(settings);
      
      const activeSetting = settings['CD'];
      const defaults = activeSetting || FALLBACKS['CD'];
      setRate(String(defaults.rate));
      setOverdue(String(defaults.overdue));
   };
    fetchSettings();
 }, []);

  const handleLoanTypeChange = (type: string) => {
    setLoanType(type);
    const activeSetting = ledgerSettings[type];
    const defaults = activeSetting || FALLBACKS[type];
    setRate(String(defaults.rate));
    setOverdue(String(defaults.overdue));
    
    // Set some sensible default periods based on type to be helpful
    if (type === 'CD') {
      setPeriod('365');
   } else if (type === 'HP') {
      setPeriod('10');
      setHpDays('30');
   } else {
      setPeriod('12');
   }
    setOverdueDays('0');
 };

  // Perform Live Calculation Math
  const calculation = useMemo(() => {
    const P = Math.max(0, parseFloat(principal) || 0);
    const R = Math.max(0, parseFloat(rate) || 0);
    const O = Math.max(0, parseFloat(overdue) || 0);
    const per = Math.max(0, parseFloat(period) || 0);
    const oDays = Math.max(0, parseInt(overdueDays) || 0);
    const doc = Math.max(0, parseFloat(documentVal) || 0);
    const paid = Math.max(0, parseFloat(amountPaid) || 0);

    let interest = 0;
    let penalty = 0;

    if (loanType === 'HP') {
      // Same rules as the HP Ledger (hpLedgerEngine): rate per 30 days, installment 1 and
      // document charges kept on the loan date, late interest and penalty per day
      const n = Math.max(1, Math.round(per) || 1);
      const days = Math.max(1, Math.round(parseFloat(hpDays) || 30));
      const hp = hpCalculatorFigures(buildHPContract({
        date: loanDate, amount: P, duration_months: n, period_days: days,
        interest_rate: R, penalty_percent: O, document_charges: doc,
      }), oDays, paid);
      return {
        interest: hp.totalInterest,
        penalty: hp.lateCharges,
        totalBalance: hp.totalBalance,
        forClose: hp.forClose,
        payout: hp.netCash,
        hp,
      };
    }

    if (loanType === 'CD') {
      // Interest = Principal × Rate% × PeriodDays / 30
      interest = P * (R / 100) * (per / 30);
      // Penalty = Principal × Overdue% × OverdueDays / 30
      penalty = P * (O / 100) * (oDays / 30);
   } else if (loanType === 'HP' || loanType === 'STBD') {
      // Treat Period as instalments/months
      // Total Interest = Principal × Rate% × Period / 100
      interest = P * (R / 100) * per;
      // Penalty = Principal × Overdue% × OverdueDays / 30
      penalty = P * (O / 100) * (oDays / 30);
   } else if (loanType === 'TBD') {
      // Monthly compounding
      const totalCompound = P * Math.pow(1 + (R / 100), per);
      interest = totalCompound - P;
      // Penalty = Principal × Overdue% × OverdueDays / 30
      penalty = P * (O / 100) * (oDays / 30);
   }

    const payout = P - doc;
    const forClose = P + interest + penalty - paid;
    const totalBalance = forClose;

    return {
      interest: Math.round(interest),
      penalty: Math.round(penalty),
      totalBalance: Math.round(totalBalance),
      forClose: Math.round(forClose),
      payout: Math.round(payout),
      hp: null as ReturnType<typeof hpCalculatorFigures> | null,
   };
 }, [loanType, principal, rate, overdue, period, overdueDays, documentVal, amountPaid, hpDays, loanDate]);
  const isHP = loanType === 'HP';
  const fmt = (v: number) => v.toLocaleString('en-IN', isHP ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : undefined);


  return (
    <div className="space-y-6 p-6 max-w-7xl mx-auto select-none print:p-0 font-outfit">
      
      {/* Top Header Actions Bar */}
      <div className={`flex flex-col sm:flex-row justify-between sm:items-center gap-4 border-b border-slate-100 pb-5 no-print`}>
        <div>
          <div className="text-slate-400 flex items-center gap-1.5 finance-small-label uppercase">
            <span>DASHBOARD</span>
            <span>/</span>
            <span className="text-slate-600">CALCULATOR</span>
          </div>
          <h1 className="mt-1 finance-h1">GENERAL CALCULATOR</h1>
          <p className="mt-0.5 finance-small-label uppercase">
            SIMULATE EXACT LOAN CALCULATIONS. DEFAULTS FROM LEDGER SETTINGS.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => navigate('/finance')}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors shadow-sm finance-button uppercase"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            BACK
          </button>
          <button
            onClick={() => setShowPrintModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0b1329] text-white border border-slate-800 rounded-lg hover:bg-slate-800 transition-colors shadow-sm finance-button uppercase"
          >
            <Printer className="w-3.5 h-3.5" />
            PRINT
          </button>
        </div>
      </div>

      {/* Main Grid Layout */}
      <div className={`grid grid-cols-1 lg:grid-cols-2 gap-6 no-print`}>
        
        {/* Left Column: Inputs Card */}
        <Card
          title={
            <div className="flex justify-between items-center w-full">
              <span className="text-slate-900 finance-header-time uppercase">INPUTS</span>
              <span className="px-2 py-0.5 text-[9px] bg-slate-100 text-slate-800 border border-slate-200 rounded finance-input uppercase">
                {loanType}
              </span>
            </div>
         }
          subtitle={
            <span className="text-slate-400 finance-small-label uppercase">
              {LOAN_LABELS[loanType]}
            </span>
         }
          className="shadow-sm border-slate-150 rounded-xl"
        >
          <div className="space-y-4">
            
            {/* Loan Type Selector */}
            <div>
              <label className="finance-caption uppercase">LOAN TYPE</label>
              <select
                value={loanType}
                onChange={(e) => handleLoanTypeChange(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg p-2 text-slate-800 focus:ring-1 focus:ring-slate-900 focus:outline-none h-9 shadow-sm finance-header-time uppercase"
              >
                <option value="CD">CASH DEPOSIT (CD)</option>
                <option value="HP">HIRE PURCHASE (HP)</option>
                <option value="STBD">SHORT TERM BUSINESS DEPOSIT (STBD)</option>
                <option value="TBD">TERM BUSINESS DEPOSIT (TBD)</option>
              </select>
            </div>

            {/* Principal & Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="finance-caption uppercase">PRINCIPAL ()</label>
                <input
                  type="number"
                  value={principal}
                  onChange={(e) => setPrincipal(e.target.value)}
                  placeholder="0"
                  className="w-full bg-white border border-slate-200 rounded-lg p-2 text-slate-800 focus:ring-1 focus:ring-slate-900 focus:outline-none h-9 shadow-sm finance-header-time"
                />
              </div>

              <div>
                <FinanceSmartCalendar
                  label="DATE"
                  value={loanDate}
                  onChange={setLoanDate}
                  module="CD_LEDGER"
                />
              </div>
            </div>

            {/* Period & Interest Rate */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="finance-caption uppercase">
                  {loanType === 'CD' ? 'PERIOD (DAYS)' : isHP ? 'INSTALLMENTS' : 'PERIOD (MONTHS / INSTALMENTS)'}
                </label>
                <input
                  type="number"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                  placeholder="0"
                  className="w-full bg-white border border-slate-200 rounded-lg p-2 text-slate-800 focus:ring-1 focus:ring-slate-900 focus:outline-none h-9 shadow-sm finance-header-time"
                />
              </div>

              <div>
                <label className="finance-caption uppercase">{isHP ? 'RATE (% PER 30 DAYS)' : 'RATE (% / MONTH)'}</label>
                <input
                  type="number"
                  step="any"
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                  placeholder="0"
                  className="w-full bg-white border border-slate-200 rounded-lg p-2 text-slate-800 focus:ring-1 focus:ring-slate-900 focus:outline-none h-9 shadow-sm finance-header-time"
                />
              </div>
            </div>

            {isHP && (
              <div>
                <label className="finance-caption uppercase">DAYS PER INSTALLMENT</label>
                <input
                  type="number"
                  value={hpDays}
                  onChange={(e) => setHpDays(e.target.value)}
                  placeholder="30"
                  className="w-full bg-white border border-slate-200 rounded-lg p-2 text-slate-800 focus:ring-1 focus:ring-slate-900 focus:outline-none h-9 shadow-sm finance-header-time"
                />
              </div>
            )}

            {/* Overdue Rate & Overdue Days */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="finance-caption uppercase">{isHP ? 'PENALTY (% PER 30 DAYS)' : 'OVERDUE (% / MONTH)'}</label>
                <input
                  type="number"
                  step="any"
                  value={overdue}
                  onChange={(e) => setOverdue(e.target.value)}
                  placeholder="0"
                  className="w-full bg-white border border-slate-200 rounded-lg p-2 text-slate-800 focus:ring-1 focus:ring-slate-900 focus:outline-none h-9 shadow-sm finance-header-time"
                />
              </div>

              <div>
                <label className="finance-caption uppercase">{isHP ? 'DAYS LATE (ONE INSTALLMENT)' : 'OVERDUE (DAYS)'}</label>
                <input
                  type="number"
                  value={overdueDays}
                  onChange={(e) => setOverdueDays(e.target.value)}
                  placeholder="0"
                  className="w-full bg-white border border-slate-200 rounded-lg p-2 text-slate-800 focus:ring-1 focus:ring-slate-900 focus:outline-none h-9 shadow-sm finance-header-time"
                />
              </div>
            </div>

            {/* Amount Paid & Document Charges */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="finance-caption uppercase">AMOUNT PAID ()</label>
                <input
                  type="number"
                  value={amountPaid}
                  onChange={(e) => setAmountPaid(e.target.value)}
                  placeholder="0"
                  className="w-full bg-white border border-slate-200 rounded-lg p-2 text-slate-800 focus:ring-1 focus:ring-slate-900 focus:outline-none h-9 shadow-sm finance-header-time"
                />
              </div>

              <div>
                <label className="finance-caption uppercase">DOCUMENT ()</label>
                <input
                  type="number"
                  value={documentVal}
                  onChange={(e) => setDocumentVal(e.target.value)}
                  placeholder="0"
                  className="w-full bg-white border border-slate-200 rounded-lg p-2 text-slate-800 focus:ring-1 focus:ring-slate-900 focus:outline-none h-9 shadow-sm finance-header-time"
                />
              </div>
            </div>

          </div>
        </Card>

        {/* Right Column: Summary Card */}
        <Card
          title={<span className="text-slate-900 finance-header-time uppercase">SUMMARY</span>}
          subtitle={<span className="text-slate-400 finance-small-label uppercase">CALCULATION RESULTS</span>}
          className="shadow-sm border-slate-150 rounded-xl"
        >
          <div className="grid grid-cols-2 gap-4">
            
            {/* Period */}
            <div className="p-4 bg-slate-50/50 rounded-xl border border-slate-100">
              <span className="text-slate-400 block finance-small-label uppercase">
                {loanType === 'CD' ? 'PERIOD (DAYS)' : isHP ? `INSTALLMENTS (EVERY ${hpDays || 30} DAYS)` : 'PERIOD (MONTHS)'}
              </span>
              <span className="font-mono mt-1 text-slate-900 block finance-h1">
                {period || '0'}
              </span>
            </div>

            {/* Interest */}
            <div className="p-4 bg-slate-50/50 rounded-xl border border-slate-100">
              <span className="text-slate-400 block finance-small-label uppercase">{isHP ? 'TOTAL INTEREST' : 'INTEREST'}</span>
              <span className="font-mono mt-1 text-red-650 block finance-h1">
                {fmt(calculation.interest)}
              </span>
            </div>

            {/* Penalty */}
            <div className="p-4 bg-slate-50/50 rounded-xl border border-slate-100">
              <span className="text-slate-400 block finance-small-label uppercase">{isHP ? 'LATE INTEREST + PENALTY' : 'PENALTY'}</span>
              <span className="font-mono mt-1 text-red-650 block finance-h1">
                {fmt(calculation.penalty)}
              </span>
            </div>

            {/* Amount Paid */}
            <div className="p-4 bg-slate-50/50 rounded-xl border border-slate-100">
              <span className="text-slate-400 block finance-small-label uppercase">AMOUNT PAID</span>
              <span className="font-mono mt-1 text-emerald-650 block finance-h1">
                {(parseFloat(amountPaid) || 0).toLocaleString('en-IN')}
              </span>
            </div>

            {/* Document Charges */}
            <div className="p-4 bg-slate-50/50 rounded-xl border border-slate-100">
              <span className="text-slate-400 block finance-small-label uppercase">DOCUMENT CHARGES</span>
              <span className="font-mono mt-1 text-slate-900 block finance-h1">
                {(parseFloat(documentVal) || 0).toLocaleString('en-IN')}
              </span>
            </div>

            {/* Payout */}
            <div className="p-4 bg-emerald-50/50 rounded-xl border border-emerald-100">
              <span className="text-emerald-700 block finance-small-label uppercase">PAYOUT</span>
              <span className="font-mono mt-1 text-emerald-700 block finance-h1">
                {fmt(calculation.payout)}
              </span>
            </div>

            {calculation.hp && (
              <div className="p-4 bg-indigo-50/60 rounded-xl border border-indigo-100 col-span-2 text-indigo-900 finance-caption leading-relaxed">
                <span className="block">INSTALLMENT: {fmt(calculation.hp.installmentAmount)} ({fmt(calculation.hp.principalPerInstallment)} PRINCIPAL + {fmt(calculation.hp.interestPerInstallment)} INTEREST) EVERY {hpDays || 30} DAYS</span>
                <span className="block">KEPT ON THE LOAN DATE: {fmt(calculation.hp.keptBack)} (INSTALLMENT 1 + DOCUMENT CHARGES)</span>
                <span className="block">FOR CLOSE = CLOSING ON THE FIRST DUE DATE ({calculation.hp.schedule[1]?.dueDate?.split('-').reverse().join('/') || '-'})</span>
              </div>
            )}

            {/* Total Balance */}
            <div className="p-4 bg-slate-50/50 rounded-xl border border-slate-100 col-span-2">
              <span className="text-slate-400 block finance-small-label uppercase">TOTAL BALANCE</span>
              <span className="font-mono mt-1 text-slate-900 block finance-h1">
                {fmt(calculation.totalBalance)}
              </span>
            </div>

            {/* For Close */}
            <div className="p-4 bg-slate-50/50 rounded-xl border border-slate-100 col-span-2">
              <span className="text-slate-400 block finance-small-label uppercase">FOR CLOSE</span>
              <span className="font-mono mt-1 text-slate-900 block finance-h1">
                {fmt(calculation.forClose)}
              </span>
            </div>

          </div>
        </Card>

      </div>

      {/* MODAL: Print Preview Panel */}
      <FinancePrintPreview
        isOpen={showPrintModal}
        onClose={() => setShowPrintModal(false)}
        title="General Calculator"
        documentTitle="GENERAL CALCULATOR SIMULATION"
      >
        <div className="text-center pb-6 border-b-2 border-slate-900">
          <h2 className="finance-brand">TIRUMALA FINANCE</h2>
          <p className="mt-1 finance-header-time uppercase">GENERAL CALCULATOR LEDGER SIMULATION</p>
          <p className="text-slate-600 mt-0.5 finance-small-label">
            PRINTED DATE: {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
          </p>
        </div>

        {/* Simulation Details Table */}
        <div className="my-6">
          <h3 className="mb-2 border-b border-slate-300 pb-1 finance-header-time uppercase">1. SIMULATION INPUTS</h3>
          <table className="min-w-full border border-slate-300 finance-caption">
            <tbody>
              <tr className="border-b border-slate-200">
                <td className="bg-slate-50 px-3 py-2 w-1/3 border-r border-slate-300 finance-input">LOAN TYPE</td>
                <td className="px-3 py-2 finance-input uppercase">{LOAN_LABELS[loanType] || loanType}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="bg-slate-50 px-3 py-2 w-1/3 border-r border-slate-300 finance-input">PRINCIPAL</td>
                <td className="px-3 py-2 font-mono finance-input">{(parseFloat(principal) || 0).toLocaleString('en-IN')}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="bg-slate-50 px-3 py-2 w-1/3 border-r border-slate-300 finance-input">DATE</td>
                <td className="px-3 py-2 finance-input">{loanDate.split('-').reverse().join('/')}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="bg-slate-50 px-3 py-2 w-1/3 border-r border-slate-300 finance-input">LOAN PERIOD</td>
                <td className="px-3 py-2 finance-input">{period} {loanType === 'CD' ? 'DAYS' : isHP ? `INSTALLMENTS, EVERY ${hpDays || 30} DAYS` : 'MONTHS'}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="bg-slate-50 px-3 py-2 w-1/3 border-r border-slate-300 finance-input">INTEREST RATE</td>
                <td className="px-3 py-2 finance-input">{rate}% {isHP ? 'PER 30 DAYS' : '/ MONTH'}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="bg-slate-50 px-3 py-2 w-1/3 border-r border-slate-300 finance-input">OVERDUE DAYS</td>
                <td className="px-3 py-2 finance-input">{overdueDays} DAYS</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="bg-slate-50 px-3 py-2 w-1/3 border-r border-slate-300 finance-input">OVERDUE RATE</td>
                <td className="px-3 py-2 finance-input">{overdue}% / MONTH</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="bg-slate-50 px-3 py-2 w-1/3 border-r border-slate-300 finance-input">DOCUMENT CHARGES</td>
                <td className="px-3 py-2 font-mono finance-input">{(parseFloat(documentVal) || 0).toLocaleString('en-IN')}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="bg-slate-50 px-3 py-2 w-1/3 border-r border-slate-300 finance-input">PAYOUT DISBURSED</td>
                <td className="px-3 py-2 font-mono text-emerald-700 finance-input">{fmt(calculation.payout)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Simulation Summary Table */}
        <div className="my-6">
          <h3 className="mb-2 border-b border-slate-300 pb-1 finance-header-time uppercase">2. CALCULATION SUMMARY</h3>
          <table className="min-w-full border border-slate-300 finance-caption">
            <tbody>
              <tr className="border-b border-slate-200">
                <td className="bg-slate-50 px-3 py-2 w-1/3 border-r border-slate-300 finance-input">INTEREST</td>
                <td className="px-3 py-2 font-mono finance-input">{fmt(calculation.interest)}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="bg-slate-50 px-3 py-2 w-1/3 border-r border-slate-300 finance-input">PENALTY</td>
                <td className="px-3 py-2 font-mono finance-input">{fmt(calculation.penalty)}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="bg-slate-50 px-3 py-2 w-1/3 border-r border-slate-300 finance-input">AMOUNT PAID</td>
                <td className="px-3 py-2 font-mono finance-input">{(parseFloat(amountPaid) || 0).toLocaleString('en-IN')}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="bg-slate-50 px-3 py-2 w-1/3 border-r border-slate-300 finance-input">TOTAL BALANCE</td>
                <td className="px-3 py-2 font-mono text-red-700 finance-input">{fmt(calculation.totalBalance)}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="bg-slate-50 px-3 py-2 w-1/3 border-r border-slate-300 font-sans finance-input">FOR CLOSE</td>
                <td className="px-3 py-2 font-mono text-slate-900 finance-input">{fmt(calculation.forClose)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Signatures */}
        <div className="flex justify-between items-center mt-20 pt-8 border-t border-slate-300 finance-header-time uppercase">
          <div>
            <p>CUSTOMER SIGNATURE</p>
            <p className="text-slate-400 mt-8 finance-small-label">VERIFIED INTEREST DETAILS</p>
          </div>
          <div className="text-right">
            <p>AUDITED BY FINANCE CLERK</p>
            <p className="text-slate-400 mt-8 finance-small-label">THIRUMALA GROUP OFFICIAL</p>
          </div>
        </div>
      </FinancePrintPreview>

    </div>
  );
};

export default GeneralCalculator;
