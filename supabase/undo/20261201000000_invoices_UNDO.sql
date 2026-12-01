-- UNDO for 20261201000000_invoices.sql
-- WARNING: removes every invoice, invoice company, bank detail and party in Regular AND ITR.
-- Only run it if the invoice tables must go completely.

DROP TABLE IF EXISTS regular.invoices;
DROP TABLE IF EXISTS regular.invoice_bank_accounts;
DROP TABLE IF EXISTS regular.invoice_parties;
DROP TABLE IF EXISTS regular.invoice_companies;

DROP TABLE IF EXISTS itr.invoices;
DROP TABLE IF EXISTS itr.invoice_bank_accounts;
DROP TABLE IF EXISTS itr.invoice_parties;
DROP TABLE IF EXISTS itr.invoice_companies;

NOTIFY pgrst, 'reload schema';
