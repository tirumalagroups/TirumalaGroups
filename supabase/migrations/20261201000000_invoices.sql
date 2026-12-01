-- =====================================================================================
-- New Invoice and Invoice Reports (1 Dec 2026)
--
-- Regular and ITR each keep their own invoices, so every table is made in both schemas:
--   invoice_companies      our companies that make invoices (seller): address, GSTIN, PAN, state,
--                          invoice number settings
--   invoice_bank_accounts  bank details printed on the invoice, saved per company
--   invoice_parties        buyers / consignees: address, GSTIN, state
--   invoices               one row per invoice; the goods rows are kept in "items", and the seller,
--                          buyer, consignee and bank details are copied in at saving time, so an old
--                          invoice never changes when a saved company or party is edited later
--
-- Rules (same login rules as every other Regular / ITR table):
--   * anyone with access to the mode reads and adds; companies, parties and bank details can also
--     be changed by them
--   * only an admin edits or cancels an invoice, and only an admin deletes anything
--
-- Changes no existing data. Safe to run more than once.
-- Undo: supabase/undo/20261201000000_invoices_UNDO.sql
-- =====================================================================================

DO $$
DECLARE
  s text;
BEGIN
  FOREACH s IN ARRAY ARRAY['regular', 'itr'] LOOP

    EXECUTE format($t$
      CREATE TABLE IF NOT EXISTS %1$I.invoice_companies (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name text NOT NULL,
        address text NOT NULL DEFAULT '',
        gstin text NOT NULL DEFAULT '',
        state_name text NOT NULL DEFAULT '',
        state_code text NOT NULL DEFAULT '',
        pan text NOT NULL DEFAULT '',
        email text NOT NULL DEFAULT '',
        phone text NOT NULL DEFAULT '',
        jurisdiction text NOT NULL DEFAULT '',
        invoice_prefix text NOT NULL DEFAULT '',
        number_with_year boolean NOT NULL DEFAULT false,
        start_number integer NOT NULL DEFAULT 1 CHECK (start_number >= 1),
        start_fy text NOT NULL DEFAULT '',
        is_active boolean NOT NULL DEFAULT true,
        created_by text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )$t$, s);

    EXECUTE format($t$
      CREATE TABLE IF NOT EXISTS %1$I.invoice_bank_accounts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        company_id uuid NOT NULL REFERENCES %1$I.invoice_companies(id) ON DELETE CASCADE,
        holder_name text NOT NULL DEFAULT '',
        bank_name text NOT NULL DEFAULT '',
        account_no text NOT NULL DEFAULT '',
        branch_ifsc text NOT NULL DEFAULT '',
        is_default boolean NOT NULL DEFAULT false,
        created_by text,
        created_at timestamptz NOT NULL DEFAULT now()
      )$t$, s);

    EXECUTE format($t$
      CREATE TABLE IF NOT EXISTS %1$I.invoice_parties (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name text NOT NULL,
        address text NOT NULL DEFAULT '',
        gstin text NOT NULL DEFAULT '',
        state_name text NOT NULL DEFAULT '',
        state_code text NOT NULL DEFAULT '',
        pan text NOT NULL DEFAULT '',
        phone text NOT NULL DEFAULT '',
        email text NOT NULL DEFAULT '',
        is_active boolean NOT NULL DEFAULT true,
        created_by text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )$t$, s);

    EXECUTE format($t$
      CREATE TABLE IF NOT EXISTS %1$I.invoices (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        company_id uuid NOT NULL REFERENCES %1$I.invoice_companies(id),
        fy text NOT NULL,                      -- financial year, e.g. 2026-27 (1 Apr to 31 Mar)
        invoice_seq integer NOT NULL CHECK (invoice_seq >= 1),
        invoice_no text NOT NULL,
        invoice_date date NOT NULL,
        status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CANCELLED')),
        seller jsonb NOT NULL DEFAULT '{}'::jsonb,
        buyer_party_id uuid,
        buyer jsonb NOT NULL DEFAULT '{}'::jsonb,
        consignee_party_id uuid,
        consignee jsonb NOT NULL DEFAULT '{}'::jsonb,
        place_of_supply text NOT NULL DEFAULT '',
        place_of_supply_code text NOT NULL DEFAULT '',
        tax_type text NOT NULL DEFAULT 'CGST_SGST' CHECK (tax_type IN ('CGST_SGST', 'IGST')),
        irn text NOT NULL DEFAULT '',
        ack_no text NOT NULL DEFAULT '',
        ack_date date,
        signed_qr text NOT NULL DEFAULT '',
        eway_bill_no text NOT NULL DEFAULT '',
        delivery_note text NOT NULL DEFAULT '',
        payment_terms text NOT NULL DEFAULT '',
        reference_no_date text NOT NULL DEFAULT '',
        other_references text NOT NULL DEFAULT '',
        buyer_order_no text NOT NULL DEFAULT '',
        buyer_order_date date,
        dispatch_doc_no text NOT NULL DEFAULT '',
        delivery_note_date date,
        dispatched_through text NOT NULL DEFAULT '',
        destination text NOT NULL DEFAULT '',
        lr_rr_no text NOT NULL DEFAULT '',
        lr_rr_date date,
        vehicle_no text NOT NULL DEFAULT '',
        terms_of_delivery text NOT NULL DEFAULT '',
        items jsonb NOT NULL DEFAULT '[]'::jsonb,
        total_qty numeric(14, 3) NOT NULL DEFAULT 0,
        taxable_value numeric(14, 2) NOT NULL DEFAULT 0,
        cgst numeric(14, 2) NOT NULL DEFAULT 0,
        sgst numeric(14, 2) NOT NULL DEFAULT 0,
        igst numeric(14, 2) NOT NULL DEFAULT 0,
        round_off numeric(6, 2) NOT NULL DEFAULT 0,
        grand_total numeric(14, 2) NOT NULL DEFAULT 0,
        bank jsonb NOT NULL DEFAULT '{}'::jsonb,
        declaration text NOT NULL DEFAULT '',
        cancel_reason text NOT NULL DEFAULT '',
        cancelled_by text,
        cancelled_at timestamptz,
        created_by text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_by text,
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (company_id, fy, invoice_seq)
      )$t$, s);

    EXECUTE format('CREATE INDEX IF NOT EXISTS invoices_date_idx ON %I.invoices (invoice_date)', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS invoice_bank_accounts_company_idx ON %I.invoice_bank_accounts (company_id)', s);

    -- Same rights as the other tables of the schema (rules below decide who may do what)
    EXECUTE format('GRANT ALL ON %1$I.invoice_companies, %1$I.invoice_bank_accounts, %1$I.invoice_parties, %1$I.invoices TO anon, authenticated, service_role', s);

    -- Rules
    EXECUTE format('ALTER TABLE %I.invoice_companies ENABLE ROW LEVEL SECURITY', s);
    EXECUTE format('ALTER TABLE %I.invoice_bank_accounts ENABLE ROW LEVEL SECURITY', s);
    EXECUTE format('ALTER TABLE %I.invoice_parties ENABLE ROW LEVEL SECURITY', s);
    EXECUTE format('ALTER TABLE %I.invoices ENABLE ROW LEVEL SECURITY', s);

    -- Companies, bank details, parties: mode users read, add and change; admins delete
    EXECUTE format('DROP POLICY IF EXISTS app_read ON %I.invoice_companies', s);
    EXECUTE format('DROP POLICY IF EXISTS app_add ON %I.invoice_companies', s);
    EXECUTE format('DROP POLICY IF EXISTS app_change ON %I.invoice_companies', s);
    EXECUTE format('DROP POLICY IF EXISTS app_admin_delete ON %I.invoice_companies', s);
    EXECUTE format('CREATE POLICY app_read ON %I.invoice_companies FOR SELECT TO anon, authenticated USING ((SELECT public.app_allow(%L)))', s, s);
    EXECUTE format('CREATE POLICY app_add ON %I.invoice_companies FOR INSERT TO anon, authenticated WITH CHECK ((SELECT public.app_allow(%L)))', s, s);
    EXECUTE format('CREATE POLICY app_change ON %I.invoice_companies FOR UPDATE TO anon, authenticated USING ((SELECT public.app_allow(%L))) WITH CHECK ((SELECT public.app_allow(%L)))', s, s, s);
    EXECUTE format('CREATE POLICY app_admin_delete ON %I.invoice_companies FOR DELETE TO anon, authenticated USING ((SELECT public.app_admin_allow()))', s);

    EXECUTE format('DROP POLICY IF EXISTS app_read ON %I.invoice_bank_accounts', s);
    EXECUTE format('DROP POLICY IF EXISTS app_add ON %I.invoice_bank_accounts', s);
    EXECUTE format('DROP POLICY IF EXISTS app_change ON %I.invoice_bank_accounts', s);
    EXECUTE format('DROP POLICY IF EXISTS app_admin_delete ON %I.invoice_bank_accounts', s);
    EXECUTE format('CREATE POLICY app_read ON %I.invoice_bank_accounts FOR SELECT TO anon, authenticated USING ((SELECT public.app_allow(%L)))', s, s);
    EXECUTE format('CREATE POLICY app_add ON %I.invoice_bank_accounts FOR INSERT TO anon, authenticated WITH CHECK ((SELECT public.app_allow(%L)))', s, s);
    EXECUTE format('CREATE POLICY app_change ON %I.invoice_bank_accounts FOR UPDATE TO anon, authenticated USING ((SELECT public.app_allow(%L))) WITH CHECK ((SELECT public.app_allow(%L)))', s, s, s);
    EXECUTE format('CREATE POLICY app_admin_delete ON %I.invoice_bank_accounts FOR DELETE TO anon, authenticated USING ((SELECT public.app_admin_allow()))', s);

    EXECUTE format('DROP POLICY IF EXISTS app_read ON %I.invoice_parties', s);
    EXECUTE format('DROP POLICY IF EXISTS app_add ON %I.invoice_parties', s);
    EXECUTE format('DROP POLICY IF EXISTS app_change ON %I.invoice_parties', s);
    EXECUTE format('DROP POLICY IF EXISTS app_admin_delete ON %I.invoice_parties', s);
    EXECUTE format('CREATE POLICY app_read ON %I.invoice_parties FOR SELECT TO anon, authenticated USING ((SELECT public.app_allow(%L)))', s, s);
    EXECUTE format('CREATE POLICY app_add ON %I.invoice_parties FOR INSERT TO anon, authenticated WITH CHECK ((SELECT public.app_allow(%L)))', s, s);
    EXECUTE format('CREATE POLICY app_change ON %I.invoice_parties FOR UPDATE TO anon, authenticated USING ((SELECT public.app_allow(%L))) WITH CHECK ((SELECT public.app_allow(%L)))', s, s, s);
    EXECUTE format('CREATE POLICY app_admin_delete ON %I.invoice_parties FOR DELETE TO anon, authenticated USING ((SELECT public.app_admin_allow()))', s);

    -- Invoices: mode users read and add; only admins edit or cancel (update) and delete
    EXECUTE format('DROP POLICY IF EXISTS app_read ON %I.invoices', s);
    EXECUTE format('DROP POLICY IF EXISTS app_add ON %I.invoices', s);
    EXECUTE format('DROP POLICY IF EXISTS app_admin_change ON %I.invoices', s);
    EXECUTE format('DROP POLICY IF EXISTS app_admin_delete ON %I.invoices', s);
    EXECUTE format('CREATE POLICY app_read ON %I.invoices FOR SELECT TO anon, authenticated USING ((SELECT public.app_allow(%L)))', s, s);
    EXECUTE format('CREATE POLICY app_add ON %I.invoices FOR INSERT TO anon, authenticated WITH CHECK ((SELECT public.app_allow(%L)))', s, s);
    EXECUTE format('CREATE POLICY app_admin_change ON %I.invoices FOR UPDATE TO anon, authenticated USING ((SELECT public.app_admin_allow())) WITH CHECK ((SELECT public.app_admin_allow()))', s);
    EXECUTE format('CREATE POLICY app_admin_delete ON %I.invoices FOR DELETE TO anon, authenticated USING ((SELECT public.app_admin_allow()))', s);
  END LOOP;
END $$;

-- Tell the API about the new tables
NOTIFY pgrst, 'reload schema';

-- Check: 8 tables (4 in regular, 4 in itr), each with row security on and its rules
SELECT n.nspname AS schema, c.relname AS table_name, c.relrowsecurity AS rules_on,
       (SELECT count(*) FROM pg_policies p WHERE p.schemaname = n.nspname AND p.tablename = c.relname) AS rules
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('regular', 'itr') AND c.relname IN ('invoice_companies', 'invoice_bank_accounts', 'invoice_parties', 'invoices')
ORDER BY 1, 2;
