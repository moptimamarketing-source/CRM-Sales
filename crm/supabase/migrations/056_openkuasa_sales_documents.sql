-- ============================================================
-- 056_openkuasa_sales_documents — customers, products, quotations,
-- invoices, credit notes, money in and refunds, copied from OpenKuasa's
-- Bendahara WITHOUT its ledger (CRM pilot Batch 3)
--
-- Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa) at
-- 316dd985fb6f4c0f377722c09985c3df4ff35434, licensed under AGPL-3.0-only
-- (see LICENSE and NOTICE). Final shapes taken from (latest first):
--   20261125110100_bendahara_document_discount_saves.sql (save functions)
--   20261125110000_bendahara_document_discount.sql (discount split)
--   20261123110000_bendahara_supplier_credit_notes.sql (finance_next_number)
--   20261122110000_bendahara_fx_foreign_account_money.sql (money in, refunds, views)
--   20261120120000_bendahara_fx_credit_notes_refunds.sql (invoice/credit note views)
--   20261119160000_bendahara_quotation_currency.sql (quotation view)
--   20261118100000_* (line discounts), 20261111090000 (void stamp)
--   20261030123000_finance_write_guards.sql (finance_mark_payment_paid)
--   20261022100000_bendahara_sales_followons.sql (quotations, credit notes, guards)
--   20261014100000_bendahara_invoices.sql, 20261013100000_bendahara_money.sql,
--   20261012170000 / 20261012160000 (accounts, contacts, products, sequences)
--
-- Modified for PTMO CRM on 2026-11-16 (plan: the original pilot plan (not included in this copy)):
--   * Table, view and function names are OpenKuasa's own (`finance_*`,
--     schema `private` for helpers) so the copied screens and data code run
--     unchanged. `org_id` is kept as the column name and holds the CRM
--     account (accounts.id); RLS is is_account_member (017): member reads,
--     'agent' writes, 'admin' for numbering. No second-factor check.
--   * No ledger: no journals, ledger accounts, posting, books lock, SST
--     returns or filed-period guards, contra entries, bank statement import,
--     transfers, supplier bills, expenses or payments out to suppliers.
--   * Ringgit only. The currency / fx_* / *_myr columns stay so the copied
--     code reads what it expects, but currency is checked to be 'MYR' and
--     fx_rate to be 1, so every *_myr figure equals its ringgit figure. The
--     FX triggers and settlement functions are left out.
--   * e-Invoice fields stay as plain columns; no e-Invoice behaviour.
--   * finance_contacts can point at the CRM contact it was made from
--     (crm_contact_id), the one addition.
--   * Each account gets 'Main Bank' and 'Cash in hand' (OpenKuasa's
--     finance_seed_accounts), now and for every new account.
-- Additive. Reversible (bottom). Applied to the isolated local stack only.
-- ============================================================

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

-- ------------------------------------------------------------
-- 1. Customers, products, accounts, numbering
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finance_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  email TEXT,
  phone TEXT,
  ssm_no TEXT,
  payment_terms_days INT NOT NULL DEFAULT 30 CHECK (payment_terms_days >= 0),
  active BOOLEAN NOT NULL DEFAULT true,
  is_customer BOOLEAN NOT NULL DEFAULT true,
  is_supplier BOOLEAN NOT NULL DEFAULT false,
  tin TEXT,
  default_currency TEXT CHECK (default_currency IS NULL OR default_currency = 'MYR'),
  crm_contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  CHECK (is_customer OR is_supplier)
);

CREATE TABLE IF NOT EXISTS public.finance_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  sku TEXT,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'product' CHECK (type IN ('product','service')),
  category TEXT,
  uom TEXT NOT NULL DEFAULT 'unit',
  price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  cost NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (cost >= 0),
  sst_rate NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (sst_rate BETWEEN 0 AND 100),
  tax_type TEXT CHECK (tax_type IS NULL OR tax_type IN ('sales','service','none')),
  sst_code TEXT CHECK (sst_code IS NULL OR char_length(sst_code) <= 20),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  UNIQUE (org_id, sku)
);

CREATE TABLE IF NOT EXISTS public.finance_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'bank' CHECK (kind IN ('bank','cash')),
  bank_name TEXT,
  account_no TEXT,
  opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
  opening_date DATE,
  active BOOLEAN NOT NULL DEFAULT true,
  currency TEXT NOT NULL DEFAULT 'MYR' CHECK (currency = 'MYR'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS finance_accounts_org_name_key ON public.finance_accounts (org_id, lower(name));

CREATE TABLE IF NOT EXISTS public.finance_sequences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL CHECK (doc_type IN ('invoice','quotation','credit_note','receipt','voucher')),
  prefix TEXT NOT NULL,
  next_number INT NOT NULL DEFAULT 1 CHECK (next_number >= 1),
  pad INT NOT NULL DEFAULT 4 CHECK (pad BETWEEN 1 AND 10),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, doc_type)
);

-- ------------------------------------------------------------
-- 2. Quotations and invoices (with their lines)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finance_quotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL,
  quotation_no TEXT,
  quote_date DATE NOT NULL DEFAULT current_date,
  valid_until DATE NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','accepted','declined')),
  sent_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  currency TEXT NOT NULL DEFAULT 'MYR' CHECK (currency = 'MYR'),
  fx_rate NUMERIC(20,10) DEFAULT 1 CHECK (fx_rate = 1),
  fx_rate_source TEXT,
  fx_rate_date DATE,
  doc_discount_pct NUMERIC(5,2) CHECK (doc_discount_pct > 0 AND doc_discount_pct <= 100),
  doc_discount_amount NUMERIC(14,2) CHECK (doc_discount_amount > 0),
  UNIQUE (org_id, id),
  UNIQUE (org_id, quotation_no),
  FOREIGN KEY (org_id, customer_id) REFERENCES public.finance_contacts(org_id, id),
  CHECK (valid_until >= quote_date),
  CHECK ((status = 'draft') = (quotation_no IS NULL) OR status <> 'draft'),
  CHECK ((status = 'accepted') = (accepted_at IS NOT NULL)),
  CONSTRAINT finance_quotations_one_doc_discount CHECK (num_nonnulls(doc_discount_pct, doc_discount_amount) <= 1)
);

CREATE TABLE IF NOT EXISTS public.finance_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL,
  invoice_no TEXT,
  invoice_date DATE NOT NULL DEFAULT current_date,
  due_date DATE NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','void')),
  posted_at TIMESTAMPTZ,
  voided_at TIMESTAMPTZ,
  quotation_id UUID,
  einvoice_status TEXT,
  einvoice_uuid TEXT,
  supply_date DATE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  currency TEXT NOT NULL DEFAULT 'MYR' CHECK (currency = 'MYR'),
  fx_rate NUMERIC(20,10) DEFAULT 1 CHECK (fx_rate = 1),
  fx_rate_source TEXT,
  fx_rate_date DATE,
  fx_rate_provider TEXT,
  fx_rate_reference TEXT,
  doc_discount_pct NUMERIC(5,2) CHECK (doc_discount_pct > 0 AND doc_discount_pct <= 100),
  doc_discount_amount NUMERIC(14,2) CHECK (doc_discount_amount > 0),
  UNIQUE (org_id, id),
  UNIQUE (org_id, invoice_no),
  FOREIGN KEY (org_id, customer_id) REFERENCES public.finance_contacts(org_id, id),
  FOREIGN KEY (org_id, quotation_id) REFERENCES public.finance_quotations(org_id, id),
  CHECK (due_date >= invoice_date),
  CONSTRAINT finance_invoices_one_doc_discount CHECK (num_nonnulls(doc_discount_pct, doc_discount_amount) <= 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS finance_invoices_one_per_quotation
  ON public.finance_invoices (org_id, quotation_id) WHERE quotation_id IS NOT NULL AND status <> 'void';

-- The money columns of a line, as OpenKuasa's final expressions; the *_myr
-- pair equals the plain pair because fx_rate is always 1 here.
CREATE TABLE IF NOT EXISTS public.finance_quotation_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  quotation_id UUID NOT NULL,
  position INT NOT NULL DEFAULT 1,
  product_id UUID,
  description TEXT NOT NULL CHECK (char_length(btrim(description)) BETWEEN 1 AND 500),
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  uom TEXT,
  pack_size TEXT,
  unit_price NUMERIC(14,4) NOT NULL CHECK (unit_price >= 0),
  sst_rate NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (sst_rate BETWEEN 0 AND 100),
  discount_pct NUMERIC(5,2) CHECK (discount_pct >= 0 AND discount_pct <= 100),
  discount_amount NUMERIC(14,2) CHECK (discount_amount >= 0),
  doc_discount_share NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (doc_discount_share >= 0),
  fx_rate NUMERIC(20,10) DEFAULT 1 CHECK (fx_rate = 1),
  amount NUMERIC(14,2) GENERATED ALWAYS AS (
    round(CASE WHEN discount_pct IS NOT NULL THEN quantity * unit_price * (1 - discount_pct / 100)
               WHEN discount_amount IS NOT NULL THEN greatest(quantity * unit_price - discount_amount, 0)
               ELSE quantity * unit_price END, 2) - doc_discount_share) STORED,
  sst_amount NUMERIC(14,2) GENERATED ALWAYS AS (
    round(greatest((CASE WHEN discount_pct IS NOT NULL THEN quantity * unit_price * (1 - discount_pct / 100)
                         WHEN discount_amount IS NOT NULL THEN greatest(quantity * unit_price - discount_amount, 0)
                         ELSE quantity * unit_price END) - doc_discount_share, 0) * sst_rate / 100, 2)) STORED,
  amount_myr NUMERIC(14,2) GENERATED ALWAYS AS (
    round(CASE WHEN discount_pct IS NOT NULL THEN quantity * unit_price * (1 - discount_pct / 100)
               WHEN discount_amount IS NOT NULL THEN greatest(quantity * unit_price - discount_amount, 0)
               ELSE quantity * unit_price END, 2) - doc_discount_share) STORED,
  sst_amount_myr NUMERIC(14,2) GENERATED ALWAYS AS (
    round(greatest((CASE WHEN discount_pct IS NOT NULL THEN quantity * unit_price * (1 - discount_pct / 100)
                         WHEN discount_amount IS NOT NULL THEN greatest(quantity * unit_price - discount_amount, 0)
                         ELSE quantity * unit_price END) - doc_discount_share, 0) * sst_rate / 100, 2)) STORED,
  FOREIGN KEY (org_id, quotation_id) REFERENCES public.finance_quotations(org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, product_id) REFERENCES public.finance_products(org_id, id),
  CONSTRAINT finance_quotation_lines_one_discount CHECK (num_nonnulls(discount_pct, discount_amount) <= 1),
  CONSTRAINT finance_quotation_lines_discount_fits CHECK (coalesce(discount_amount, 0) <= round(quantity * unit_price, 2))
);

CREATE TABLE IF NOT EXISTS public.finance_invoice_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL,
  position INT NOT NULL DEFAULT 1,
  product_id UUID,
  description TEXT NOT NULL CHECK (char_length(btrim(description)) BETWEEN 1 AND 500),
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  uom TEXT,
  pack_size TEXT,
  unit_price NUMERIC(14,4) NOT NULL CHECK (unit_price >= 0),
  sst_rate NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (sst_rate BETWEEN 0 AND 100),
  tax_type TEXT CHECK (tax_type IS NULL OR tax_type IN ('sales','service','none')),
  sst_code TEXT,
  discount_pct NUMERIC(5,2) CHECK (discount_pct >= 0 AND discount_pct <= 100),
  discount_amount NUMERIC(14,2) CHECK (discount_amount >= 0),
  doc_discount_share NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (doc_discount_share >= 0),
  fx_rate NUMERIC(20,10) DEFAULT 1 CHECK (fx_rate = 1),
  amount NUMERIC(14,2) GENERATED ALWAYS AS (
    round(CASE WHEN discount_pct IS NOT NULL THEN quantity * unit_price * (1 - discount_pct / 100)
               WHEN discount_amount IS NOT NULL THEN greatest(quantity * unit_price - discount_amount, 0)
               ELSE quantity * unit_price END, 2) - doc_discount_share) STORED,
  sst_amount NUMERIC(14,2) GENERATED ALWAYS AS (
    round(greatest((CASE WHEN discount_pct IS NOT NULL THEN quantity * unit_price * (1 - discount_pct / 100)
                         WHEN discount_amount IS NOT NULL THEN greatest(quantity * unit_price - discount_amount, 0)
                         ELSE quantity * unit_price END) - doc_discount_share, 0) * sst_rate / 100, 2)) STORED,
  amount_myr NUMERIC(14,2) GENERATED ALWAYS AS (
    round(CASE WHEN discount_pct IS NOT NULL THEN quantity * unit_price * (1 - discount_pct / 100)
               WHEN discount_amount IS NOT NULL THEN greatest(quantity * unit_price - discount_amount, 0)
               ELSE quantity * unit_price END, 2) - doc_discount_share) STORED,
  sst_amount_myr NUMERIC(14,2) GENERATED ALWAYS AS (
    round(greatest((CASE WHEN discount_pct IS NOT NULL THEN quantity * unit_price * (1 - discount_pct / 100)
                         WHEN discount_amount IS NOT NULL THEN greatest(quantity * unit_price - discount_amount, 0)
                         ELSE quantity * unit_price END) - doc_discount_share, 0) * sst_rate / 100, 2)) STORED,
  FOREIGN KEY (org_id, invoice_id) REFERENCES public.finance_invoices(org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, product_id) REFERENCES public.finance_products(org_id, id),
  CONSTRAINT finance_invoice_lines_one_discount CHECK (num_nonnulls(discount_pct, discount_amount) <= 1),
  CONSTRAINT finance_invoice_lines_discount_fits CHECK (coalesce(discount_amount, 0) <= round(quantity * unit_price, 2))
);

-- ------------------------------------------------------------
-- 3. Credit notes, money (in and out), allocations
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finance_credit_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL,
  credit_note_no TEXT,
  credit_date DATE NOT NULL DEFAULT current_date,
  reason TEXT NOT NULL DEFAULT 'other' CHECK (reason IN ('returns','pricing_adjustment','overbilling','goodwill','other')),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','void')),
  issued_at TIMESTAMPTZ,
  voided_at TIMESTAMPTZ,
  currency TEXT NOT NULL DEFAULT 'MYR' CHECK (currency = 'MYR'),
  fx_rate NUMERIC(20,10) DEFAULT 1,
  amount_myr NUMERIC(14,2),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  UNIQUE (org_id, credit_note_no),
  FOREIGN KEY (org_id, invoice_id) REFERENCES public.finance_invoices(org_id, id)
);

CREATE TABLE IF NOT EXISTS public.finance_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('in','out')),
  account_id UUID NOT NULL,
  txn_date DATE NOT NULL DEFAULT current_date,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0 AND amount <> 'NaN'),
  method TEXT NOT NULL CHECK (method IN ('bank_transfer','fpx','duitnow','card','ewallet','cash','cheque')),
  reference TEXT,
  number TEXT,
  contact_id UUID,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','posted','void')),
  notes TEXT,
  voided_at TIMESTAMPTZ,
  currency TEXT NOT NULL DEFAULT 'MYR' CHECK (currency = 'MYR'),
  fx_rate NUMERIC(20,10),
  fx_rate_source TEXT,
  fx_rate_date DATE,
  amount_myr NUMERIC(14,2),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, account_id) REFERENCES public.finance_accounts(org_id, id),
  FOREIGN KEY (org_id, contact_id) REFERENCES public.finance_contacts(org_id, id)
);

CREATE TABLE IF NOT EXISTS public.finance_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  transaction_id UUID NOT NULL,
  invoice_id UUID,
  credit_note_id UUID,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  reason TEXT,
  amount_myr NUMERIC(14,2),
  carried_myr NUMERIC(14,2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, transaction_id) REFERENCES public.finance_transactions(org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, invoice_id) REFERENCES public.finance_invoices(org_id, id),
  FOREIGN KEY (org_id, credit_note_id) REFERENCES public.finance_credit_notes(org_id, id),
  CHECK (num_nonnulls(invoice_id, credit_note_id) = 1)
);
CREATE INDEX IF NOT EXISTS finance_allocations_invoice_idx ON public.finance_allocations (org_id, invoice_id);
CREATE INDEX IF NOT EXISTS finance_allocations_note_idx ON public.finance_allocations (org_id, credit_note_id);
CREATE INDEX IF NOT EXISTS finance_allocations_txn_idx ON public.finance_allocations (org_id, transaction_id);

-- ------------------------------------------------------------
-- 4. Access: members read; agents write; numbering is admin+
-- ------------------------------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['finance_contacts','finance_products','finance_accounts','finance_quotations',
    'finance_quotation_lines','finance_invoices','finance_invoice_lines','finance_credit_notes',
    'finance_transactions','finance_allocations','finance_sequences'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_write', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_account_member(org_id))', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.is_account_member(org_id, %L)) WITH CHECK (public.is_account_member(org_id, %L))',
      t || '_write', t, 'agent', 'agent');
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
  END LOOP;
END $$;
GRANT INSERT, UPDATE, DELETE ON public.finance_contacts, public.finance_products, public.finance_accounts,
  public.finance_quotations, public.finance_quotation_lines, public.finance_invoices, public.finance_invoice_lines,
  public.finance_credit_notes TO authenticated;
-- Money moves only through the definer functions below; a person may void or delete what the guards allow.
GRANT UPDATE (status, updated_at) ON public.finance_transactions TO authenticated;
GRANT DELETE ON public.finance_transactions TO authenticated;
GRANT UPDATE (prefix, next_number, pad, updated_at) ON public.finance_sequences TO authenticated;
DROP POLICY IF EXISTS finance_sequences_write ON public.finance_sequences;
CREATE POLICY finance_sequences_write ON public.finance_sequences FOR UPDATE TO authenticated
  USING (public.is_account_member(org_id, 'admin')) WITH CHECK (public.is_account_member(org_id, 'admin'));
-- The account number is kept from people who only read, as OpenKuasa does.
REVOKE SELECT ON public.finance_accounts FROM authenticated;
GRANT SELECT (id, org_id, name, kind, bank_name, opening_balance, opening_date, active, currency, created_at, updated_at)
  ON public.finance_accounts TO authenticated;

-- ------------------------------------------------------------
-- 5. Numbering (OpenKuasa finance_next_number, trimmed to sales documents)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finance_next_number(target_org UUID, doc TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  default_prefix TEXT;
  p TEXT;
  n INTEGER;
  w INTEGER;
BEGIN
  IF NOT public.is_account_member(target_org, 'agent') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  default_prefix := CASE doc
    WHEN 'invoice' THEN 'INV-'
    WHEN 'quotation' THEN 'QT-'
    WHEN 'credit_note' THEN 'CN-'
    WHEN 'receipt' THEN 'RC-'
    WHEN 'voucher' THEN 'PV-'
  END;
  IF default_prefix IS NULL THEN
    RAISE EXCEPTION 'unknown document type %', doc USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.finance_sequences (org_id, doc_type, prefix) VALUES (target_org, doc, default_prefix)
  ON CONFLICT (org_id, doc_type) DO NOTHING;
  UPDATE public.finance_sequences
     SET next_number = next_number + 1, updated_at = now()
   WHERE org_id = target_org AND doc_type = doc
  RETURNING prefix, next_number - 1, pad INTO p, n, w;
  RETURN p || lpad(n::TEXT, greatest(w, length(n::TEXT)), '0');
END $$;

-- ------------------------------------------------------------
-- 6. Guards (OpenKuasa's business rules)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.finance_quotation_guard()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF tg_op = 'INSERT' THEN
    IF new.status <> 'draft' THEN RAISE EXCEPTION 'a quotation starts as a draft' USING ERRCODE = 'FIN01'; END IF;
    RETURN new;
  END IF;
  IF tg_op = 'DELETE' THEN
    IF old.status <> 'draft' AND EXISTS (SELECT 1 FROM public.accounts WHERE id = old.org_id) THEN
      RAISE EXCEPTION 'a quotation that has been sent cannot be deleted' USING ERRCODE = 'FIN01';
    END IF;
    RETURN old;
  END IF;
  IF new.status = old.status
     AND (to_jsonb(new) - 'created_by') = (to_jsonb(old) - 'created_by')
     AND (new.created_by IS NULL OR new.created_by = old.created_by) THEN
    RETURN new;
  END IF;
  IF old.status = 'draft' THEN
    IF new.status NOT IN ('draft','sent') THEN
      RAISE EXCEPTION 'a quotation is sent before it is accepted or declined' USING ERRCODE = 'FIN01';
    END IF;
    IF new.status = 'sent' AND coalesce((
      SELECT sum(amount + sst_amount) FROM public.finance_quotation_lines
       WHERE org_id = new.org_id AND quotation_id = new.id), 0) <= 0 THEN
      RAISE EXCEPTION 'a quotation needs an amount before it is sent' USING ERRCODE = 'FIN10';
    END IF;
    RETURN new;
  END IF;
  IF (to_jsonb(new) - 'status' - 'accepted_at' - 'updated_at')
     IS DISTINCT FROM (to_jsonb(old) - 'status' - 'accepted_at' - 'updated_at') THEN
    RAISE EXCEPTION 'a quotation that has been sent cannot be changed' USING ERRCODE = 'FIN01';
  END IF;
  IF new.status = old.status OR new.status NOT IN ('accepted','declined') THEN
    RAISE EXCEPTION 'a quotation that has been sent cannot be changed' USING ERRCODE = 'FIN01';
  END IF;
  IF EXISTS (SELECT 1 FROM public.finance_invoices
              WHERE org_id = old.org_id AND quotation_id = old.id AND status <> 'void') THEN
    RAISE EXCEPTION 'the quotation has an invoice' USING ERRCODE = 'FIN13';
  END IF;
  RETURN new;
END $$;

CREATE OR REPLACE FUNCTION private.finance_quotation_line_guard()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE s TEXT;
BEGIN
  IF tg_op = 'DELETE' AND NOT EXISTS (SELECT 1 FROM public.accounts WHERE id = old.org_id) THEN RETURN old; END IF;
  IF tg_op <> 'INSERT' THEN
    SELECT status INTO s FROM public.finance_quotations WHERE org_id = old.org_id AND id = old.quotation_id FOR SHARE;
    IF s IS NOT NULL AND s <> 'draft' THEN
      RAISE EXCEPTION 'the lines of a quotation that has been sent cannot be changed' USING ERRCODE = 'FIN01';
    END IF;
  END IF;
  IF tg_op <> 'DELETE' THEN
    SELECT status INTO s FROM public.finance_quotations WHERE org_id = new.org_id AND id = new.quotation_id FOR SHARE;
    IF s IS NOT NULL AND s <> 'draft' THEN
      RAISE EXCEPTION 'the lines of a quotation that has been sent cannot be changed' USING ERRCODE = 'FIN01';
    END IF;
    RETURN new;
  END IF;
  RETURN old;
END $$;

CREATE OR REPLACE FUNCTION private.finance_invoice_guard()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF tg_op = 'INSERT' THEN
    IF new.status <> 'draft' THEN RAISE EXCEPTION 'an invoice starts as a draft' USING ERRCODE = 'FIN01'; END IF;
    IF new.quotation_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.finance_quotations q
       WHERE q.org_id = new.org_id AND q.id = new.quotation_id AND q.status = 'accepted' AND q.customer_id = new.customer_id) THEN
      RAISE EXCEPTION 'an invoice is made from an accepted quotation of the same customer' USING ERRCODE = 'FIN04';
    END IF;
    RETURN new;
  END IF;
  IF tg_op = 'DELETE' THEN
    IF old.status <> 'draft' AND EXISTS (SELECT 1 FROM public.accounts WHERE id = old.org_id) THEN
      RAISE EXCEPTION 'a posted invoice cannot be deleted' USING ERRCODE = 'FIN01';
    END IF;
    RETURN old;
  END IF;
  IF new.status = old.status
     AND (to_jsonb(new) - 'created_by') = (to_jsonb(old) - 'created_by')
     AND (new.created_by IS NULL OR new.created_by = old.created_by) THEN
    RETURN new;
  END IF;
  IF old.status = 'draft' THEN
    IF new.status NOT IN ('draft','posted') THEN
      RAISE EXCEPTION 'a draft invoice is deleted, not voided' USING ERRCODE = 'FIN01';
    END IF;
    IF new.status = 'posted' AND coalesce((
      SELECT sum(amount + sst_amount) FROM public.finance_invoice_lines
       WHERE org_id = new.org_id AND invoice_id = new.id), 0) <= 0 THEN
      RAISE EXCEPTION 'an invoice needs an amount before it is posted' USING ERRCODE = 'FIN10';
    END IF;
    IF new.customer_id IS DISTINCT FROM old.customer_id AND new.quotation_id IS NOT NULL
       AND new.quotation_id IS NOT DISTINCT FROM old.quotation_id THEN
      new.quotation_id := NULL;
    END IF;
    IF new.quotation_id IS NOT NULL AND new.quotation_id IS DISTINCT FROM old.quotation_id AND NOT EXISTS (
      SELECT 1 FROM public.finance_quotations q
       WHERE q.org_id = new.org_id AND q.id = new.quotation_id AND q.status = 'accepted' AND q.customer_id = new.customer_id) THEN
      RAISE EXCEPTION 'an invoice is made from an accepted quotation of the same customer' USING ERRCODE = 'FIN04';
    END IF;
    RETURN new;
  END IF;
  IF old.status = 'posted' AND new.status = 'posted' THEN
    IF (to_jsonb(new) - 'einvoice_status' - 'einvoice_uuid' - 'updated_at')
       IS DISTINCT FROM (to_jsonb(old) - 'einvoice_status' - 'einvoice_uuid' - 'updated_at') THEN
      RAISE EXCEPTION 'a posted invoice cannot be changed' USING ERRCODE = 'FIN01';
    END IF;
    RETURN new;
  END IF;
  IF old.status = 'posted' AND new.status = 'void' THEN
    IF (to_jsonb(new) - 'status' - 'updated_at' - 'voided_at') IS DISTINCT FROM (to_jsonb(old) - 'status' - 'updated_at' - 'voided_at') THEN
      RAISE EXCEPTION 'a posted invoice cannot be changed' USING ERRCODE = 'FIN01';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.finance_allocations a
        JOIN public.finance_transactions t ON t.org_id = a.org_id AND t.id = a.transaction_id
       WHERE a.org_id = old.org_id AND a.invoice_id = old.id AND t.status IN ('draft','scheduled','posted')) THEN
      RAISE EXCEPTION 'the invoice has payments' USING ERRCODE = 'FIN02';
    END IF;
    IF EXISTS (SELECT 1 FROM public.finance_credit_notes
                WHERE org_id = old.org_id AND invoice_id = old.id AND status IN ('draft','issued')) THEN
      RAISE EXCEPTION 'the invoice has credit notes' USING ERRCODE = 'FIN12';
    END IF;
    RETURN new;
  END IF;
  RAISE EXCEPTION 'a posted invoice cannot be changed' USING ERRCODE = 'FIN01';
END $$;

CREATE OR REPLACE FUNCTION private.finance_invoice_line_guard()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE s TEXT;
BEGIN
  IF tg_op = 'DELETE' AND NOT EXISTS (SELECT 1 FROM public.accounts WHERE id = old.org_id) THEN RETURN old; END IF;
  IF tg_op <> 'INSERT' THEN
    SELECT status INTO s FROM public.finance_invoices WHERE org_id = old.org_id AND id = old.invoice_id FOR SHARE;
    IF s IS NOT NULL AND s <> 'draft' THEN
      RAISE EXCEPTION 'the lines of a posted invoice cannot be changed' USING ERRCODE = 'FIN01';
    END IF;
  END IF;
  IF tg_op <> 'DELETE' THEN
    SELECT status INTO s FROM public.finance_invoices WHERE org_id = new.org_id AND id = new.invoice_id FOR SHARE;
    IF s IS NOT NULL AND s <> 'draft' THEN
      RAISE EXCEPTION 'the lines of a posted invoice cannot be changed' USING ERRCODE = 'FIN01';
    END IF;
    RETURN new;
  END IF;
  RETURN old;
END $$;

CREATE OR REPLACE FUNCTION private.finance_refunds_held(target_org UUID, target_invoice UUID, skip UUID)
RETURNS NUMERIC LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT
    coalesce((SELECT sum(a.amount) FROM public.finance_allocations a
               JOIN public.finance_transactions x ON x.org_id = a.org_id AND x.id = a.transaction_id
              WHERE a.org_id = target_org AND a.invoice_id = target_invoice AND (skip IS NULL OR a.id <> skip)
                AND x.direction = 'out' AND x.status IN ('draft','scheduled')), 0)
    + coalesce((SELECT sum(a.amount) FROM public.finance_credit_notes n
                 JOIN public.finance_allocations a ON a.org_id = n.org_id AND a.credit_note_id = n.id
                 JOIN public.finance_transactions x ON x.org_id = a.org_id AND x.id = a.transaction_id
                WHERE n.org_id = target_org AND n.invoice_id = target_invoice AND (skip IS NULL OR a.id <> skip)
                  AND x.direction = 'out' AND x.status IN ('draft','scheduled')), 0);
$$;

-- ------------------------------------------------------------
-- 7. Views (OpenKuasa's columns; ringgit figures stand for *_myr)
-- ------------------------------------------------------------
CREATE OR REPLACE VIEW public.finance_invoice_totals WITH (security_invoker = true) AS
SELECT
  i.id, i.org_id, i.customer_id, c.name AS customer_name, i.invoice_no, i.invoice_date, i.due_date, i.notes,
  i.status, i.posted_at, i.einvoice_status, i.einvoice_uuid, i.created_by, i.created_at, i.updated_at,
  coalesce(l.subtotal, 0)::NUMERIC(14,2) AS subtotal,
  coalesce(l.sst, 0)::NUMERIC(14,2) AS sst,
  v.total::NUMERIC(14,2) AS total,
  v.paid::NUMERIC(14,2) AS paid,
  v.balance::NUMERIC(14,2) AS balance,
  CASE
    WHEN i.status IN ('draft','void') THEN i.status
    WHEN v.total > 0 AND v.balance <= 0 THEN 'paid'
    WHEN i.due_date < current_date THEN 'overdue'
    ELSE 'sent'
  END AS display_status,
  v.credited::NUMERIC(14,2) AS credited,
  v.refunded::NUMERIC(14,2) AS refunded,
  0::NUMERIC(14,2) AS set_off,
  i.currency, i.fx_rate, i.fx_rate_source, i.fx_rate_date, i.fx_rate_provider, i.fx_rate_reference, i.supply_date,
  coalesce(l.subtotal, 0)::NUMERIC(14,2) AS subtotal_myr,
  coalesce(l.sst, 0)::NUMERIC(14,2) AS sst_myr,
  v.total::NUMERIC(14,2) AS total_myr,
  v.balance::NUMERIC(14,2) AS balance_myr,
  v.paid::NUMERIC(14,2) AS paid_myr
FROM public.finance_invoices i
JOIN public.finance_contacts c ON c.org_id = i.org_id AND c.id = i.customer_id
LEFT JOIN LATERAL (
  SELECT sum(amount) AS subtotal, sum(sst_amount) AS sst FROM public.finance_invoice_lines
   WHERE org_id = i.org_id AND invoice_id = i.id) l ON TRUE
LEFT JOIN LATERAL (
  SELECT sum(a.amount) AS paid FROM public.finance_allocations a
    JOIN public.finance_transactions t ON t.org_id = a.org_id AND t.id = a.transaction_id
   WHERE a.org_id = i.org_id AND a.invoice_id = i.id AND t.direction = 'in' AND t.status = 'posted') p ON TRUE
LEFT JOIN LATERAL (
  SELECT sum(n.amount) AS credited FROM public.finance_credit_notes n
   WHERE n.org_id = i.org_id AND n.invoice_id = i.id AND n.status = 'issued') k ON TRUE
LEFT JOIN LATERAL (
  SELECT sum(a.amount) AS refunded FROM public.finance_allocations a
    JOIN public.finance_transactions t ON t.org_id = a.org_id AND t.id = a.transaction_id
   WHERE a.org_id = i.org_id AND a.invoice_id = i.id AND t.direction = 'out' AND t.status = 'posted') ri ON TRUE
LEFT JOIN LATERAL (
  SELECT sum(a.amount) AS refunded FROM public.finance_credit_notes n
    JOIN public.finance_allocations a ON a.org_id = n.org_id AND a.credit_note_id = n.id
    JOIN public.finance_transactions t ON t.org_id = a.org_id AND t.id = a.transaction_id
   WHERE n.org_id = i.org_id AND n.invoice_id = i.id AND t.direction = 'out' AND t.status = 'posted') rn ON TRUE
CROSS JOIN LATERAL (
  SELECT
    coalesce(l.subtotal, 0) + coalesce(l.sst, 0) AS total,
    coalesce(p.paid, 0) AS paid,
    coalesce(k.credited, 0) AS credited,
    coalesce(ri.refunded, 0) + coalesce(rn.refunded, 0) AS refunded,
    coalesce(l.subtotal, 0) + coalesce(l.sst, 0) - coalesce(p.paid, 0) - coalesce(k.credited, 0)
      + coalesce(ri.refunded, 0) + coalesce(rn.refunded, 0) AS balance
) v;

CREATE OR REPLACE VIEW public.finance_quotation_totals WITH (security_invoker = true) AS
SELECT
  q.id, q.org_id, q.customer_id, c.name AS customer_name, q.quotation_no, q.quote_date, q.valid_until, q.notes,
  q.status, q.sent_at, q.accepted_at, q.created_by, q.created_at, q.updated_at,
  coalesce(l.subtotal, 0)::NUMERIC(14,2) AS subtotal,
  coalesce(l.sst, 0)::NUMERIC(14,2) AS sst,
  (coalesce(l.subtotal, 0) + coalesce(l.sst, 0))::NUMERIC(14,2) AS total,
  CASE WHEN q.status = 'sent' AND q.valid_until < current_date THEN 'expired' ELSE q.status END AS display_status,
  x.id AS invoice_id, x.invoice_no,
  q.currency, q.fx_rate, q.fx_rate_source, q.fx_rate_date,
  coalesce(l.subtotal, 0)::NUMERIC(14,2) AS subtotal_myr,
  coalesce(l.sst, 0)::NUMERIC(14,2) AS sst_myr,
  (coalesce(l.subtotal, 0) + coalesce(l.sst, 0))::NUMERIC(14,2) AS total_myr
FROM public.finance_quotations q
JOIN public.finance_contacts c ON c.org_id = q.org_id AND c.id = q.customer_id
LEFT JOIN LATERAL (
  SELECT sum(amount) AS subtotal, sum(sst_amount) AS sst FROM public.finance_quotation_lines
   WHERE org_id = q.org_id AND quotation_id = q.id) l ON TRUE
LEFT JOIN public.finance_invoices x ON x.org_id = q.org_id AND x.quotation_id = q.id AND x.status <> 'void';

CREATE OR REPLACE VIEW public.finance_credit_note_totals WITH (security_invoker = true) AS
SELECT
  n.id, n.org_id, n.invoice_id, i.invoice_no, i.customer_id, c.name AS customer_name, n.credit_note_no,
  n.credit_date, n.reason, n.amount, n.notes, n.status, n.issued_at, n.created_by, n.created_at, n.updated_at,
  coalesce(r.refunded, 0)::NUMERIC(14,2) AS refunded,
  n.currency, n.fx_rate, n.amount::NUMERIC(14,2) AS amount_myr
FROM public.finance_credit_notes n
JOIN public.finance_invoices i ON i.org_id = n.org_id AND i.id = n.invoice_id
JOIN public.finance_contacts c ON c.org_id = i.org_id AND c.id = i.customer_id
LEFT JOIN LATERAL (
  SELECT sum(a.amount) AS refunded FROM public.finance_allocations a
    JOIN public.finance_transactions t ON t.org_id = a.org_id AND t.id = a.transaction_id
   WHERE a.org_id = n.org_id AND a.credit_note_id = n.id AND t.direction = 'out' AND t.status = 'posted') r ON TRUE;

CREATE OR REPLACE VIEW public.finance_payments_in WITH (security_invoker = true) AS
SELECT
  a.id AS allocation_id, t.id AS transaction_id, t.org_id, t.number, t.txn_date, t.method, a.amount,
  t.amount AS transaction_amount, t.status, t.reference, t.account_id, acc.name AS account_name,
  i.id AS invoice_id, i.invoice_no, c.name AS customer_name, t.created_at,
  i.currency, a.amount::NUMERIC(14,2) AS amount_myr, a.amount::NUMERIC(14,2) AS carried_myr,
  0::NUMERIC(14,2) AS realised_myr, t.currency AS transaction_currency, t.amount::NUMERIC(14,2) AS transaction_amount_myr
FROM public.finance_allocations a
JOIN public.finance_transactions t ON t.org_id = a.org_id AND t.id = a.transaction_id
JOIN public.finance_invoices i ON i.org_id = a.org_id AND i.id = a.invoice_id
JOIN public.finance_contacts c ON c.org_id = i.org_id AND c.id = i.customer_id
JOIN public.finance_accounts acc ON acc.org_id = t.org_id AND acc.id = t.account_id
WHERE t.direction = 'in';

CREATE OR REPLACE VIEW public.finance_refunds WITH (security_invoker = true) AS
SELECT
  a.id AS allocation_id, t.id AS transaction_id, t.org_id, t.number, t.txn_date, t.method, a.amount,
  t.amount AS transaction_amount, t.status, t.reference, coalesce(a.reason, 'other') AS reason, t.notes,
  t.account_id, acc.name AS account_name, i.id AS invoice_id, i.invoice_no, n.id AS credit_note_id,
  n.credit_note_no, i.customer_id, c.name AS customer_name, t.created_at,
  i.currency, a.amount::NUMERIC(14,2) AS amount_myr, a.amount::NUMERIC(14,2) AS carried_myr,
  0::NUMERIC(14,2) AS realised_myr, t.currency AS transaction_currency, t.amount::NUMERIC(14,2) AS transaction_amount_myr
FROM public.finance_allocations a
JOIN public.finance_transactions t ON t.org_id = a.org_id AND t.id = a.transaction_id
LEFT JOIN public.finance_credit_notes n ON n.org_id = a.org_id AND n.id = a.credit_note_id
JOIN public.finance_invoices i ON i.org_id = a.org_id AND i.id = coalesce(a.invoice_id, n.invoice_id)
JOIN public.finance_contacts c ON c.org_id = i.org_id AND c.id = i.customer_id
JOIN public.finance_accounts acc ON acc.org_id = t.org_id AND acc.id = t.account_id
WHERE t.direction = 'out';

GRANT SELECT ON public.finance_invoice_totals, public.finance_quotation_totals, public.finance_credit_note_totals,
  public.finance_payments_in, public.finance_refunds TO authenticated;
REVOKE ALL ON public.finance_invoice_totals, public.finance_quotation_totals, public.finance_credit_note_totals,
  public.finance_payments_in, public.finance_refunds FROM anon;

-- ------------------------------------------------------------
-- 8. Credit note, allocation and money guards
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.finance_credit_note_guard()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  doc_status TEXT;
  pos RECORD;
BEGIN
  IF tg_op = 'DELETE' THEN
    IF old.status <> 'draft' AND EXISTS (SELECT 1 FROM public.accounts WHERE id = old.org_id) THEN
      RAISE EXCEPTION 'an issued credit note cannot be deleted' USING ERRCODE = 'FIN01';
    END IF;
    RETURN old;
  END IF;
  IF tg_op = 'INSERT' THEN
    IF new.status <> 'draft' THEN RAISE EXCEPTION 'a credit note starts as a draft' USING ERRCODE = 'FIN01'; END IF;
  ELSE
    IF new.status = old.status
       AND (to_jsonb(new) - 'created_by') = (to_jsonb(old) - 'created_by')
       AND (new.created_by IS NULL OR new.created_by = old.created_by) THEN
      RETURN new;
    END IF;
    IF old.status = 'issued' AND new.status = 'void' THEN
      IF (to_jsonb(new) - 'status' - 'updated_at' - 'voided_at') IS DISTINCT FROM (to_jsonb(old) - 'status' - 'updated_at' - 'voided_at') THEN
        RAISE EXCEPTION 'an issued credit note cannot be changed' USING ERRCODE = 'FIN01';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.finance_allocations a
          JOIN public.finance_transactions t ON t.org_id = a.org_id AND t.id = a.transaction_id
         WHERE a.org_id = old.org_id AND a.credit_note_id = old.id AND t.status IN ('draft','scheduled','posted')) THEN
        RAISE EXCEPTION 'the credit note has refunds' USING ERRCODE = 'FIN02';
      END IF;
      PERFORM 1 FROM public.finance_invoices WHERE org_id = old.org_id AND id = old.invoice_id FOR UPDATE;
      SELECT total, paid, credited, refunded INTO pos FROM public.finance_invoice_totals
       WHERE org_id = old.org_id AND id = old.invoice_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'a credit note can only go against a posted invoice' USING ERRCODE = 'FIN04';
      END IF;
      IF pos.refunded + private.finance_refunds_held(old.org_id, old.invoice_id, NULL)
         > greatest(pos.paid + pos.credited - old.amount - pos.total, 0) THEN
        RAISE EXCEPTION 'refunds on the invoice depend on this credit note' USING ERRCODE = 'FIN02';
      END IF;
      RETURN new;
    END IF;
    IF old.status <> 'draft' THEN RAISE EXCEPTION 'an issued credit note cannot be changed' USING ERRCODE = 'FIN01'; END IF;
    IF new.status = 'void' THEN RAISE EXCEPTION 'a draft credit note is deleted, not voided' USING ERRCODE = 'FIN01'; END IF;
  END IF;
  SELECT status INTO doc_status FROM public.finance_invoices WHERE org_id = new.org_id AND id = new.invoice_id FOR UPDATE;
  IF NOT FOUND THEN RETURN new; END IF;
  IF doc_status <> 'posted' THEN
    RAISE EXCEPTION 'a credit note can only go against a posted invoice' USING ERRCODE = 'FIN04';
  END IF;
  SELECT total, credited INTO pos FROM public.finance_invoice_totals WHERE org_id = new.org_id AND id = new.invoice_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'a credit note can only go against a posted invoice' USING ERRCODE = 'FIN04';
  END IF;
  IF new.amount > pos.total - pos.credited THEN
    RAISE EXCEPTION 'more than the invoice has left to credit' USING ERRCODE = 'FIN05';
  END IF;
  RETURN new;
END $$;

-- The sales branches of OpenKuasa's allocation guard (bills and expenses are not here).
CREATE OR REPLACE FUNCTION private.finance_allocation_guard()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  t RECORD;
  has_txn BOOLEAN;
  doc_status TEXT;
  taken NUMERIC;
  note RECORD;
  target_invoice UUID;
  pos RECORD;
BEGIN
  IF tg_op = 'DELETE' AND NOT EXISTS (SELECT 1 FROM public.accounts WHERE id = old.org_id) THEN RETURN old; END IF;
  IF tg_op = 'UPDATE' AND new.org_id IS DISTINCT FROM old.org_id THEN
    RAISE EXCEPTION 'the split of a payment does not move to another workspace' USING ERRCODE = 'FIN09';
  END IF;
  IF tg_op <> 'INSERT' THEN
    SELECT amount, status INTO t FROM public.finance_transactions WHERE org_id = old.org_id AND id = old.transaction_id FOR SHARE;
    IF FOUND AND t.status IN ('posted','void') THEN
      RAISE EXCEPTION 'the split of a posted payment cannot be changed' USING ERRCODE = 'FIN09';
    END IF;
    IF tg_op = 'DELETE' THEN RETURN old; END IF;
  END IF;

  SELECT amount, status, direction INTO t FROM public.finance_transactions
   WHERE org_id = new.org_id AND id = new.transaction_id FOR SHARE;
  has_txn := FOUND;
  IF has_txn AND t.status IN ('posted','void') THEN
    RAISE EXCEPTION 'the split of a posted payment cannot be changed' USING ERRCODE = 'FIN09';
  END IF;
  IF new.credit_note_id IS NOT NULL AND has_txn AND t.direction <> 'out' THEN
    RAISE EXCEPTION 'only money out refunds a credit note' USING ERRCODE = 'FIN04';
  END IF;

  SELECT coalesce(sum(amount), 0) INTO taken FROM public.finance_allocations
   WHERE org_id = new.org_id AND transaction_id = new.transaction_id AND id <> new.id;
  IF has_txn AND taken + new.amount > t.amount THEN
    RAISE EXCEPTION 'the split is more than the payment' USING ERRCODE = 'FIN03';
  END IF;

  target_invoice := new.invoice_id;
  IF new.credit_note_id IS NOT NULL THEN
    SELECT invoice_id, status, amount INTO note FROM public.finance_credit_notes
     WHERE org_id = new.org_id AND id = new.credit_note_id FOR UPDATE;
    IF NOT FOUND OR note.status <> 'issued' THEN
      RAISE EXCEPTION 'a refund can only go against an issued credit note' USING ERRCODE = 'FIN04';
    END IF;
    target_invoice := note.invoice_id;
  END IF;

  SELECT status INTO doc_status FROM public.finance_invoices WHERE org_id = new.org_id AND id = target_invoice FOR UPDATE;
  IF doc_status IS DISTINCT FROM 'posted' THEN
    RAISE EXCEPTION 'a payment can only go against a posted invoice' USING ERRCODE = 'FIN04';
  END IF;
  SELECT balance INTO pos FROM public.finance_invoice_totals WHERE org_id = new.org_id AND id = target_invoice;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'a payment can only go against a posted invoice' USING ERRCODE = 'FIN04';
  END IF;

  IF has_txn AND t.direction = 'out' THEN
    IF pos.balance >= 0 THEN
      RAISE EXCEPTION 'only money in pays an invoice; a refund needs the customer to be in credit' USING ERRCODE = 'FIN04';
    END IF;
    IF private.finance_refunds_held(new.org_id, target_invoice, new.id) + new.amount > -pos.balance THEN
      RAISE EXCEPTION 'more than the customer is in credit' USING ERRCODE = 'FIN05';
    END IF;
    IF new.credit_note_id IS NOT NULL THEN
      SELECT coalesce(sum(a.amount), 0) INTO taken FROM public.finance_allocations a
        JOIN public.finance_transactions x ON x.org_id = a.org_id AND x.id = a.transaction_id
       WHERE a.org_id = new.org_id AND a.credit_note_id = new.credit_note_id AND a.id <> new.id
         AND x.status IN ('draft','scheduled','posted');
      IF taken + new.amount > note.amount THEN
        RAISE EXCEPTION 'more than the credit note' USING ERRCODE = 'FIN05';
      END IF;
    END IF;
    RETURN new;
  END IF;

  SELECT coalesce(sum(a.amount), 0) INTO taken FROM public.finance_allocations a
    JOIN public.finance_transactions x ON x.org_id = a.org_id AND x.id = a.transaction_id
   WHERE a.org_id = new.org_id AND a.invoice_id = target_invoice AND a.id <> new.id
     AND x.direction = 'in' AND x.status IN ('draft','scheduled');
  IF taken + new.amount > pos.balance THEN
    RAISE EXCEPTION 'more than is still owed on the invoice' USING ERRCODE = 'FIN05';
  END IF;
  RETURN new;
END $$;

-- Money: only the definer functions write a draft or post it; a person may void a
-- posted payment or refund, and delete a refund that has not been paid yet.
CREATE OR REPLACE FUNCTION private.finance_transaction_guard()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF tg_op = 'DELETE' THEN
    IF old.status IN ('posted','void') AND EXISTS (SELECT 1 FROM public.accounts WHERE id = old.org_id) THEN
      RAISE EXCEPTION 'a posted payment is voided, not deleted' USING ERRCODE = 'FIN09';
    END IF;
    RETURN old;
  END IF;
  IF old.status = 'void' THEN
    RAISE EXCEPTION 'a void payment cannot be changed' USING ERRCODE = 'FIN09';
  END IF;
  IF old.status = 'posted' THEN
    IF new.status = 'posted' AND (to_jsonb(new) - 'updated_at') = (to_jsonb(old) - 'updated_at') THEN RETURN new; END IF;
    IF new.status <> 'void'
       OR (to_jsonb(new) - 'status' - 'updated_at' - 'voided_at') IS DISTINCT FROM (to_jsonb(old) - 'status' - 'updated_at' - 'voided_at') THEN
      RAISE EXCEPTION 'a posted payment cannot be changed' USING ERRCODE = 'FIN09';
    END IF;
  END IF;
  IF old.status = 'scheduled' AND new.status NOT IN ('scheduled','posted','void') THEN
    RAISE EXCEPTION 'a scheduled payment is paid, voided or deleted' USING ERRCODE = 'FIN09';
  END IF;
  RETURN new;
END $$;

-- Stamps voided_at when a document or payment is voided (OpenKuasa finance_void_stamp).
CREATE OR REPLACE FUNCTION private.finance_void_stamp()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF new.status = 'void' THEN
    IF tg_op = 'INSERT' OR old.status IS DISTINCT FROM 'void' THEN new.voided_at := coalesce(new.voided_at, now()); END IF;
  ELSE
    new.voided_at := NULL;
  END IF;
  RETURN new;
END $$;

-- ------------------------------------------------------------
-- 9. Document discount split (OpenKuasa 20261125110000, verbatim apart from names)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.finance_doc_discount_split(p_kind TEXT, p_doc UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  h RECORD;
  tbl TEXT;
  fk TEXT;
  shared BOOLEAN;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_kind || ':' || p_doc::TEXT, 0));
  IF p_kind = 'invoice' THEN
    SELECT org_id, status, doc_discount_pct, doc_discount_amount INTO h FROM public.finance_invoices WHERE id = p_doc;
    tbl := 'finance_invoice_lines'; fk := 'invoice_id';
  ELSIF p_kind = 'quotation' THEN
    SELECT org_id, status, doc_discount_pct, doc_discount_amount INTO h FROM public.finance_quotations WHERE id = p_doc;
    tbl := 'finance_quotation_lines'; fk := 'quotation_id';
  ELSE
    RETURN;
  END IF;
  IF NOT FOUND OR h.status <> 'draft' THEN RETURN; END IF;
  IF num_nonnulls(h.doc_discount_pct, h.doc_discount_amount) = 0 THEN
    EXECUTE format('select exists (select 1 from public.%I where org_id = $1 and %I = $2 and doc_discount_share <> 0)', tbl, fk)
      INTO shared USING h.org_id, p_doc;
    IF NOT shared THEN RETURN; END IF;
  END IF;
  PERFORM set_config('openkuasa.doc_discount_split', '1', true);
  EXECUTE format($q$
    with l as (
      select id, position,
        round(case when discount_pct is not null then quantity * unit_price * (1 - discount_pct / 100)
                   when discount_amount is not null then greatest(quantity * unit_price - discount_amount, 0)
                   else quantity * unit_price end, 2) * 100 as n
      from public.%I where org_id = $1 and %I = $2
    ),
    t as (select coalesce(sum(n), 0) as s from l),
    dd as (
      select t.s, least(case when $3::numeric is not null then round(t.s * $3::numeric / 100)
                             when $4::numeric is not null then $4::numeric * 100 else 0 end, t.s) as d
      from t
    ),
    f as (
      select l.id, l.position, dd.d,
        case when dd.s > 0 then div(dd.d * l.n, dd.s) else 0 end as fl,
        case when dd.s > 0 then mod(dd.d * l.n, dd.s) else 0 end as rem
      from l cross join dd
    ),
    k as (
      select f.id, f.fl, f.d - sum(f.fl) over () as leftover,
        row_number() over (order by f.rem desc, f.position, f.id) as rk
      from f
    ),
    sh as (select id, ((fl + case when rk <= leftover then 1 else 0 end) / 100)::numeric(14,2) as share from k)
    update public.%I x set doc_discount_share = sh.share from sh
     where x.id = sh.id and x.doc_discount_share is distinct from sh.share
  $q$, tbl, fk, tbl)
  USING h.org_id, p_doc, h.doc_discount_pct, h.doc_discount_amount;
  PERFORM set_config('openkuasa.doc_discount_split', '', true);
END $$;

CREATE OR REPLACE FUNCTION private.finance_doc_discount_share_guard()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF coalesce(current_setting('openkuasa.doc_discount_split', true), '') = '1' AND pg_trigger_depth() > 1 THEN RETURN new; END IF;
  IF tg_op = 'INSERT' THEN new.doc_discount_share := 0; ELSE new.doc_discount_share := old.doc_discount_share; END IF;
  RETURN new;
END $$;

CREATE OR REPLACE FUNCTION private.finance_doc_discount_line_split()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  kind TEXT := CASE WHEN tg_table_name = 'finance_invoice_lines' THEN 'invoice' ELSE 'quotation' END;
  fk TEXT := CASE WHEN tg_table_name = 'finance_invoice_lines' THEN 'invoice_id' ELSE 'quotation_id' END;
  old_doc UUID;
  new_doc UUID;
BEGIN
  IF tg_op <> 'INSERT' THEN
    old_doc := (to_jsonb(old) ->> fk)::UUID;
    PERFORM private.finance_doc_discount_split(kind, old_doc);
  END IF;
  IF tg_op <> 'DELETE' THEN
    new_doc := (to_jsonb(new) ->> fk)::UUID;
    IF new_doc IS DISTINCT FROM old_doc THEN PERFORM private.finance_doc_discount_split(kind, new_doc); END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION private.finance_doc_discount_header_split()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE kind TEXT := CASE WHEN tg_table_name = 'finance_invoices' THEN 'invoice' ELSE 'quotation' END;
BEGIN
  IF new.status <> 'draft' THEN
    RAISE EXCEPTION 'change the discount on the draft, then %', CASE WHEN kind = 'invoice' THEN 'post it' ELSE 'send it' END
      USING ERRCODE = 'FIN01';
  END IF;
  PERFORM private.finance_doc_discount_split(kind, new.id);
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION private.finance_doc_discount_check()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  kind TEXT;
  docs UUID[];
  doc UUID;
  h RECORD;
  s NUMERIC;
  d NUMERIC;
BEGIN
  IF tg_table_name IN ('finance_invoices', 'finance_invoice_lines') THEN kind := 'invoice'; ELSE kind := 'quotation'; END IF;
  IF tg_table_name IN ('finance_invoices', 'finance_quotations') THEN docs := ARRAY[new.id];
  ELSIF tg_op = 'DELETE' THEN docs := ARRAY[(to_jsonb(old) ->> (kind || '_id'))::UUID];
  ELSIF tg_op = 'UPDATE' THEN docs := ARRAY[(to_jsonb(old) ->> (kind || '_id'))::UUID, (to_jsonb(new) ->> (kind || '_id'))::UUID];
  ELSE docs := ARRAY[(to_jsonb(new) ->> (kind || '_id'))::UUID];
  END IF;
  FOREACH doc IN ARRAY docs LOOP
    IF kind = 'invoice' THEN
      SELECT org_id, status, doc_discount_pct, doc_discount_amount INTO h FROM public.finance_invoices WHERE id = doc;
    ELSE
      SELECT org_id, status, doc_discount_pct, doc_discount_amount INTO h FROM public.finance_quotations WHERE id = doc;
    END IF;
    IF NOT FOUND OR h.status <> 'draft' OR num_nonnulls(h.doc_discount_pct, h.doc_discount_amount) = 0 THEN CONTINUE; END IF;
    IF kind = 'invoice' THEN
      SELECT coalesce(sum(round(CASE WHEN discount_pct IS NOT NULL THEN quantity * unit_price * (1 - discount_pct / 100)
                                     WHEN discount_amount IS NOT NULL THEN greatest(quantity * unit_price - discount_amount, 0)
                                     ELSE quantity * unit_price END, 2)), 0) INTO s
        FROM public.finance_invoice_lines WHERE org_id = h.org_id AND invoice_id = doc;
    ELSE
      SELECT coalesce(sum(round(CASE WHEN discount_pct IS NOT NULL THEN quantity * unit_price * (1 - discount_pct / 100)
                                     WHEN discount_amount IS NOT NULL THEN greatest(quantity * unit_price - discount_amount, 0)
                                     ELSE quantity * unit_price END, 2)), 0) INTO s
        FROM public.finance_quotation_lines WHERE org_id = h.org_id AND quotation_id = doc;
    END IF;
    d := coalesce(round(s * h.doc_discount_pct / 100, 2), h.doc_discount_amount);
    IF d >= s THEN
      RAISE EXCEPTION 'A discount on the whole document must leave something to pay.' USING ERRCODE = 'FIN62';
    END IF;
  END LOOP;
  RETURN NULL;
END $$;

-- ------------------------------------------------------------
-- 10. Triggers (OpenKuasa's names, so the BEFORE triggers fire in its order)
-- ------------------------------------------------------------
DROP TRIGGER IF EXISTS finance_quotation_guard ON public.finance_quotations;
CREATE TRIGGER finance_quotation_guard BEFORE INSERT OR UPDATE OR DELETE ON public.finance_quotations
  FOR EACH ROW EXECUTE FUNCTION private.finance_quotation_guard();
DROP TRIGGER IF EXISTS finance_quotation_line_guard ON public.finance_quotation_lines;
CREATE TRIGGER finance_quotation_line_guard BEFORE INSERT OR UPDATE OR DELETE ON public.finance_quotation_lines
  FOR EACH ROW EXECUTE FUNCTION private.finance_quotation_line_guard();
DROP TRIGGER IF EXISTS finance_invoice_guard ON public.finance_invoices;
CREATE TRIGGER finance_invoice_guard BEFORE INSERT OR UPDATE OR DELETE ON public.finance_invoices
  FOR EACH ROW EXECUTE FUNCTION private.finance_invoice_guard();
DROP TRIGGER IF EXISTS finance_invoice_line_guard ON public.finance_invoice_lines;
CREATE TRIGGER finance_invoice_line_guard BEFORE INSERT OR UPDATE OR DELETE ON public.finance_invoice_lines
  FOR EACH ROW EXECUTE FUNCTION private.finance_invoice_line_guard();
DROP TRIGGER IF EXISTS finance_credit_note_guard ON public.finance_credit_notes;
CREATE TRIGGER finance_credit_note_guard BEFORE INSERT OR UPDATE OR DELETE ON public.finance_credit_notes
  FOR EACH ROW EXECUTE FUNCTION private.finance_credit_note_guard();
DROP TRIGGER IF EXISTS finance_allocation_guard ON public.finance_allocations;
CREATE TRIGGER finance_allocation_guard BEFORE INSERT OR UPDATE OR DELETE ON public.finance_allocations
  FOR EACH ROW EXECUTE FUNCTION private.finance_allocation_guard();
DROP TRIGGER IF EXISTS finance_transaction_guard ON public.finance_transactions;
CREATE TRIGGER finance_transaction_guard BEFORE UPDATE OR DELETE ON public.finance_transactions
  FOR EACH ROW EXECUTE FUNCTION private.finance_transaction_guard();
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['finance_invoices','finance_credit_notes','finance_transactions'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS finance_void_stamp ON public.%I', t);
    EXECUTE format('CREATE TRIGGER finance_void_stamp BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.finance_void_stamp()', t);
  END LOOP;
END $$;
DROP TRIGGER IF EXISTS finance_invoice_line_share ON public.finance_invoice_lines;
CREATE TRIGGER finance_invoice_line_share BEFORE INSERT OR UPDATE OF doc_discount_share ON public.finance_invoice_lines
  FOR EACH ROW EXECUTE FUNCTION private.finance_doc_discount_share_guard();
DROP TRIGGER IF EXISTS finance_quotation_line_share ON public.finance_quotation_lines;
CREATE TRIGGER finance_quotation_line_share BEFORE INSERT OR UPDATE OF doc_discount_share ON public.finance_quotation_lines
  FOR EACH ROW EXECUTE FUNCTION private.finance_doc_discount_share_guard();
DROP TRIGGER IF EXISTS finance_invoice_line_split ON public.finance_invoice_lines;
CREATE TRIGGER finance_invoice_line_split
  AFTER INSERT OR DELETE OR UPDATE OF quantity, unit_price, discount_pct, discount_amount, sst_rate, position, invoice_id
  ON public.finance_invoice_lines FOR EACH ROW EXECUTE FUNCTION private.finance_doc_discount_line_split();
DROP TRIGGER IF EXISTS finance_quotation_line_split ON public.finance_quotation_lines;
CREATE TRIGGER finance_quotation_line_split
  AFTER INSERT OR DELETE OR UPDATE OF quantity, unit_price, discount_pct, discount_amount, sst_rate, position, quotation_id
  ON public.finance_quotation_lines FOR EACH ROW EXECUTE FUNCTION private.finance_doc_discount_line_split();
DROP TRIGGER IF EXISTS finance_invoice_doc_discount_split ON public.finance_invoices;
CREATE TRIGGER finance_invoice_doc_discount_split
  AFTER UPDATE OF doc_discount_pct, doc_discount_amount ON public.finance_invoices FOR EACH ROW
  WHEN (new.doc_discount_pct IS DISTINCT FROM old.doc_discount_pct OR new.doc_discount_amount IS DISTINCT FROM old.doc_discount_amount)
  EXECUTE FUNCTION private.finance_doc_discount_header_split();
DROP TRIGGER IF EXISTS finance_quotation_doc_discount_split ON public.finance_quotations;
CREATE TRIGGER finance_quotation_doc_discount_split
  AFTER UPDATE OF doc_discount_pct, doc_discount_amount ON public.finance_quotations FOR EACH ROW
  WHEN (new.doc_discount_pct IS DISTINCT FROM old.doc_discount_pct OR new.doc_discount_amount IS DISTINCT FROM old.doc_discount_amount)
  EXECUTE FUNCTION private.finance_doc_discount_header_split();
DROP TRIGGER IF EXISTS finance_invoice_doc_discount_fits ON public.finance_invoices;
CREATE CONSTRAINT TRIGGER finance_invoice_doc_discount_fits
  AFTER INSERT OR UPDATE OF doc_discount_pct, doc_discount_amount ON public.finance_invoices
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (new.doc_discount_pct IS NOT NULL OR new.doc_discount_amount IS NOT NULL)
  EXECUTE FUNCTION private.finance_doc_discount_check();
DROP TRIGGER IF EXISTS finance_quotation_doc_discount_fits ON public.finance_quotations;
CREATE CONSTRAINT TRIGGER finance_quotation_doc_discount_fits
  AFTER INSERT OR UPDATE OF doc_discount_pct, doc_discount_amount ON public.finance_quotations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (new.doc_discount_pct IS NOT NULL OR new.doc_discount_amount IS NOT NULL)
  EXECUTE FUNCTION private.finance_doc_discount_check();
DROP TRIGGER IF EXISTS finance_invoice_line_doc_discount_fits ON public.finance_invoice_lines;
CREATE CONSTRAINT TRIGGER finance_invoice_line_doc_discount_fits
  AFTER DELETE OR UPDATE OF quantity, unit_price, discount_pct, discount_amount, invoice_id ON public.finance_invoice_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.finance_doc_discount_check();
DROP TRIGGER IF EXISTS finance_quotation_line_doc_discount_fits ON public.finance_quotation_lines;
CREATE CONSTRAINT TRIGGER finance_quotation_line_doc_discount_fits
  AFTER DELETE OR UPDATE OF quantity, unit_price, discount_pct, discount_amount, quotation_id ON public.finance_quotation_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.finance_doc_discount_check();

-- ------------------------------------------------------------
-- 11. The document functions (OpenKuasa's, ringgit only)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finance_save_quotation(target_org UUID, quotation JSONB, lines JSONB)
RETURNS UUID LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  qid UUID := nullif(quotation->>'id', '')::UUID;
  n INTEGER;
  sets_discount BOOLEAN := quotation ? 'doc_discount_pct' OR quotation ? 'doc_discount_amount';
  q_disc_pct NUMERIC(5,2) := nullif(quotation->>'doc_discount_pct', '')::NUMERIC(5,2);
  q_disc_amount NUMERIC(14,2) := nullif(quotation->>'doc_discount_amount', '')::NUMERIC(14,2);
  e_pct NUMERIC;
  e_amount NUMERIC;
  s NUMERIC;
  d NUMERIC;
BEGIN
  IF jsonb_typeof(lines) IS DISTINCT FROM 'array' OR jsonb_array_length(lines) = 0 THEN
    RAISE EXCEPTION 'a quotation needs at least one line' USING ERRCODE = 'FIN10';
  END IF;
  IF coalesce(nullif(quotation->>'currency', ''), 'MYR') <> 'MYR' THEN
    RAISE EXCEPTION 'quotations are in ringgit' USING ERRCODE = 'FIN38';
  END IF;
  IF sets_discount THEN
    e_pct := q_disc_pct; e_amount := q_disc_amount;
    IF qid IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.finance_quotations WHERE org_id = target_org AND id = qid AND status = 'draft') THEN
      e_pct := NULL; e_amount := NULL;
    END IF;
  ELSIF qid IS NOT NULL THEN
    SELECT doc_discount_pct, doc_discount_amount INTO e_pct, e_amount
      FROM public.finance_quotations WHERE org_id = target_org AND id = qid AND status = 'draft';
  END IF;
  IF num_nonnulls(e_pct, e_amount) = 1 AND (e_pct IS NULL OR (e_pct > 0 AND e_pct <= 100)) AND (e_amount IS NULL OR e_amount > 0) THEN
    SELECT coalesce(sum(round(CASE
        WHEN nullif(l->>'discount_pct', '') IS NOT NULL
          THEN (l->>'quantity')::NUMERIC(14,3) * (l->>'unit_price')::NUMERIC(14,4) * (1 - nullif(l->>'discount_pct', '')::NUMERIC(5,2) / 100)
        WHEN nullif(l->>'discount_amount', '') IS NOT NULL
          THEN greatest((l->>'quantity')::NUMERIC(14,3) * (l->>'unit_price')::NUMERIC(14,4) - nullif(l->>'discount_amount', '')::NUMERIC(14,2), 0)
        ELSE (l->>'quantity')::NUMERIC(14,3) * (l->>'unit_price')::NUMERIC(14,4) END, 2)), 0) INTO s
      FROM jsonb_array_elements(lines) AS l;
    d := coalesce(round(s * e_pct / 100, 2), e_amount);
    IF d >= s THEN
      RAISE EXCEPTION 'A discount on the whole document must leave something to pay.' USING ERRCODE = 'FIN62';
    END IF;
  END IF;

  IF qid IS NULL THEN
    INSERT INTO public.finance_quotations (org_id, customer_id, quote_date, valid_until, notes, status, doc_discount_pct, doc_discount_amount)
    VALUES (target_org, (quotation->>'customer_id')::UUID, (quotation->>'quote_date')::DATE, (quotation->>'valid_until')::DATE,
            nullif(quotation->>'notes', ''), 'draft', q_disc_pct, q_disc_amount)
    RETURNING id INTO qid;
  ELSE
    UPDATE public.finance_quotations
       SET customer_id = (quotation->>'customer_id')::UUID,
           quote_date = (quotation->>'quote_date')::DATE,
           valid_until = (quotation->>'valid_until')::DATE,
           notes = nullif(quotation->>'notes', ''),
           doc_discount_pct = CASE WHEN sets_discount THEN q_disc_pct ELSE doc_discount_pct END,
           doc_discount_amount = CASE WHEN sets_discount THEN q_disc_amount ELSE doc_discount_amount END,
           updated_at = now()
     WHERE org_id = target_org AND id = qid;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n = 0 THEN RAISE EXCEPTION 'the quotation no longer exists' USING ERRCODE = 'FIN11'; END IF;
    DELETE FROM public.finance_quotation_lines WHERE org_id = target_org AND quotation_id = qid;
  END IF;

  INSERT INTO public.finance_quotation_lines
    (org_id, quotation_id, position, product_id, description, quantity, uom, pack_size, unit_price, sst_rate, discount_pct, discount_amount)
  SELECT target_org, qid, l.ord::INTEGER, nullif(l.line->>'product_id', '')::UUID, l.line->>'description',
         (l.line->>'quantity')::NUMERIC, nullif(l.line->>'uom', ''), nullif(l.line->>'pack_size', ''),
         (l.line->>'unit_price')::NUMERIC, coalesce((l.line->>'sst_rate')::NUMERIC, 0),
         nullif(l.line->>'discount_pct', '')::NUMERIC, nullif(l.line->>'discount_amount', '')::NUMERIC
    FROM jsonb_array_elements(lines) WITH ORDINALITY AS l(line, ord);
  RETURN qid;
END $$;

CREATE OR REPLACE FUNCTION public.finance_send_quotation(target_org UUID, target_quotation UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  q RECORD;
  total NUMERIC;
  no TEXT;
BEGIN
  SELECT status, quotation_no INTO q FROM public.finance_quotations WHERE org_id = target_org AND id = target_quotation FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'the quotation no longer exists' USING ERRCODE = 'FIN11'; END IF;
  IF q.status <> 'draft' THEN RAISE EXCEPTION 'the quotation has already been sent' USING ERRCODE = 'FIN01'; END IF;
  SELECT coalesce(sum(amount + sst_amount), 0) INTO total FROM public.finance_quotation_lines
   WHERE org_id = target_org AND quotation_id = target_quotation;
  IF total <= 0 THEN RAISE EXCEPTION 'a quotation needs an amount before it is sent' USING ERRCODE = 'FIN10'; END IF;
  no := coalesce(q.quotation_no, public.finance_next_number(target_org, 'quotation'));
  UPDATE public.finance_quotations SET status = 'sent', quotation_no = no, sent_at = now(), updated_at = now()
   WHERE org_id = target_org AND id = target_quotation;
  RETURN no;
END $$;

CREATE OR REPLACE FUNCTION public.finance_convert_quotation(target_org UUID, target_quotation UUID, invoice_date DATE DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  q RECORD;
  terms INTEGER;
  iid UUID;
  d DATE := coalesce(invoice_date, current_date);
BEGIN
  SELECT status, customer_id, notes, doc_discount_pct, doc_discount_amount INTO q FROM public.finance_quotations
   WHERE org_id = target_org AND id = target_quotation FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'the quotation no longer exists' USING ERRCODE = 'FIN11'; END IF;
  IF q.status <> 'accepted' THEN RAISE EXCEPTION 'only an accepted quotation becomes an invoice' USING ERRCODE = 'FIN04'; END IF;
  IF EXISTS (SELECT 1 FROM public.finance_invoices WHERE org_id = target_org AND quotation_id = target_quotation AND status <> 'void') THEN
    RAISE EXCEPTION 'the quotation has an invoice' USING ERRCODE = 'FIN13';
  END IF;
  SELECT payment_terms_days INTO terms FROM public.finance_contacts WHERE org_id = target_org AND id = q.customer_id;
  INSERT INTO public.finance_invoices (org_id, customer_id, invoice_date, due_date, notes, status, quotation_id, doc_discount_pct, doc_discount_amount)
  VALUES (target_org, q.customer_id, d, d + coalesce(terms, 30), q.notes, 'draft', target_quotation, q.doc_discount_pct, q.doc_discount_amount)
  RETURNING id INTO iid;
  INSERT INTO public.finance_invoice_lines
    (org_id, invoice_id, position, product_id, description, quantity, uom, pack_size, unit_price, sst_rate, discount_pct, discount_amount)
  SELECT target_org, iid, l.position, l.product_id, l.description, l.quantity, l.uom, l.pack_size, l.unit_price, l.sst_rate,
         l.discount_pct, l.discount_amount
    FROM public.finance_quotation_lines l
   WHERE l.org_id = target_org AND l.quotation_id = target_quotation
   ORDER BY l.position, l.id;
  RETURN iid;
END $$;

CREATE OR REPLACE FUNCTION public.finance_save_invoice(target_org UUID, invoice JSONB, lines JSONB)
RETURNS UUID LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  iid UUID := nullif(invoice->>'id', '')::UUID;
  n INTEGER;
  sets_supply BOOLEAN := invoice ? 'supply_date';
  sets_discount BOOLEAN := invoice ? 'doc_discount_pct' OR invoice ? 'doc_discount_amount';
  i_supply DATE := nullif(invoice->>'supply_date', '')::DATE;
  i_disc_pct NUMERIC(5,2) := nullif(invoice->>'doc_discount_pct', '')::NUMERIC(5,2);
  i_disc_amount NUMERIC(14,2) := nullif(invoice->>'doc_discount_amount', '')::NUMERIC(14,2);
  e_pct NUMERIC;
  e_amount NUMERIC;
  s NUMERIC;
  d NUMERIC;
BEGIN
  IF jsonb_typeof(lines) IS DISTINCT FROM 'array' OR jsonb_array_length(lines) = 0 THEN
    RAISE EXCEPTION 'an invoice needs at least one line' USING ERRCODE = 'FIN10';
  END IF;
  IF coalesce(nullif(invoice->>'currency', ''), 'MYR') <> 'MYR' THEN
    RAISE EXCEPTION 'invoices are in ringgit' USING ERRCODE = 'FIN38';
  END IF;
  IF sets_discount THEN
    e_pct := i_disc_pct; e_amount := i_disc_amount;
    IF iid IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.finance_invoices WHERE org_id = target_org AND id = iid AND status = 'draft') THEN
      e_pct := NULL; e_amount := NULL;
    END IF;
  ELSIF iid IS NOT NULL THEN
    SELECT doc_discount_pct, doc_discount_amount INTO e_pct, e_amount
      FROM public.finance_invoices WHERE org_id = target_org AND id = iid AND status = 'draft';
  END IF;
  IF num_nonnulls(e_pct, e_amount) = 1 AND (e_pct IS NULL OR (e_pct > 0 AND e_pct <= 100)) AND (e_amount IS NULL OR e_amount > 0) THEN
    SELECT coalesce(sum(round(CASE
        WHEN nullif(l->>'discount_pct', '') IS NOT NULL
          THEN (l->>'quantity')::NUMERIC(14,3) * (l->>'unit_price')::NUMERIC(14,4) * (1 - nullif(l->>'discount_pct', '')::NUMERIC(5,2) / 100)
        WHEN nullif(l->>'discount_amount', '') IS NOT NULL
          THEN greatest((l->>'quantity')::NUMERIC(14,3) * (l->>'unit_price')::NUMERIC(14,4) - nullif(l->>'discount_amount', '')::NUMERIC(14,2), 0)
        ELSE (l->>'quantity')::NUMERIC(14,3) * (l->>'unit_price')::NUMERIC(14,4) END, 2)), 0) INTO s
      FROM jsonb_array_elements(lines) AS l;
    d := coalesce(round(s * e_pct / 100, 2), e_amount);
    IF d >= s THEN
      RAISE EXCEPTION 'A discount on the whole document must leave something to pay.' USING ERRCODE = 'FIN62';
    END IF;
  END IF;

  IF iid IS NULL THEN
    INSERT INTO public.finance_invoices (org_id, customer_id, invoice_date, due_date, notes, status, supply_date, doc_discount_pct, doc_discount_amount)
    VALUES (target_org, (invoice->>'customer_id')::UUID, (invoice->>'invoice_date')::DATE, (invoice->>'due_date')::DATE,
            nullif(invoice->>'notes', ''), 'draft', i_supply, i_disc_pct, i_disc_amount)
    RETURNING id INTO iid;
  ELSE
    UPDATE public.finance_invoices
       SET customer_id = (invoice->>'customer_id')::UUID,
           invoice_date = (invoice->>'invoice_date')::DATE,
           due_date = (invoice->>'due_date')::DATE,
           notes = nullif(invoice->>'notes', ''),
           supply_date = CASE WHEN sets_supply THEN i_supply ELSE supply_date END,
           doc_discount_pct = CASE WHEN sets_discount THEN i_disc_pct ELSE doc_discount_pct END,
           doc_discount_amount = CASE WHEN sets_discount THEN i_disc_amount ELSE doc_discount_amount END,
           updated_at = now()
     WHERE org_id = target_org AND id = iid;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n = 0 THEN RAISE EXCEPTION 'the invoice no longer exists' USING ERRCODE = 'FIN11'; END IF;
    DELETE FROM public.finance_invoice_lines WHERE org_id = target_org AND invoice_id = iid;
  END IF;

  INSERT INTO public.finance_invoice_lines
    (org_id, invoice_id, position, product_id, description, quantity, uom, pack_size, unit_price, sst_rate, discount_pct, discount_amount)
  SELECT target_org, iid, l.ord::INTEGER, nullif(l.line->>'product_id', '')::UUID, l.line->>'description',
         (l.line->>'quantity')::NUMERIC, nullif(l.line->>'uom', ''), nullif(l.line->>'pack_size', ''),
         (l.line->>'unit_price')::NUMERIC, coalesce((l.line->>'sst_rate')::NUMERIC, 0),
         nullif(l.line->>'discount_pct', '')::NUMERIC, nullif(l.line->>'discount_amount', '')::NUMERIC
    FROM jsonb_array_elements(lines) WITH ORDINALITY AS l(line, ord);
  RETURN iid;
END $$;

CREATE OR REPLACE FUNCTION public.finance_post_invoice(target_org UUID, target_invoice UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  i RECORD;
  total NUMERIC;
  no TEXT;
BEGIN
  SELECT status, invoice_no INTO i FROM public.finance_invoices WHERE org_id = target_org AND id = target_invoice FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'the invoice no longer exists' USING ERRCODE = 'FIN11'; END IF;
  IF i.status <> 'draft' THEN RAISE EXCEPTION 'the invoice is already posted' USING ERRCODE = 'FIN01'; END IF;
  SELECT coalesce(sum(amount + sst_amount), 0) INTO total FROM public.finance_invoice_lines
   WHERE org_id = target_org AND invoice_id = target_invoice;
  IF total <= 0 THEN RAISE EXCEPTION 'an invoice needs an amount before it is posted' USING ERRCODE = 'FIN10'; END IF;
  no := coalesce(i.invoice_no, public.finance_next_number(target_org, 'invoice'));
  UPDATE public.finance_invoices SET status = 'posted', invoice_no = no, posted_at = now(), updated_at = now()
   WHERE org_id = target_org AND id = target_invoice;
  RETURN no;
END $$;

CREATE OR REPLACE FUNCTION public.finance_save_credit_note(target_org UUID, note JSONB)
RETURNS UUID LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  nid UUID := nullif(note->>'id', '')::UUID;
  n INTEGER;
BEGIN
  IF nid IS NULL THEN
    INSERT INTO public.finance_credit_notes (org_id, invoice_id, credit_date, reason, amount, notes, status)
    VALUES (target_org, (note->>'invoice_id')::UUID, coalesce((note->>'credit_date')::DATE, current_date),
            coalesce(nullif(note->>'reason', ''), 'other'), (note->>'amount')::NUMERIC, nullif(note->>'notes', ''), 'draft')
    RETURNING id INTO nid;
  ELSE
    UPDATE public.finance_credit_notes
       SET invoice_id = (note->>'invoice_id')::UUID,
           credit_date = coalesce((note->>'credit_date')::DATE, current_date),
           reason = coalesce(nullif(note->>'reason', ''), 'other'),
           amount = (note->>'amount')::NUMERIC,
           notes = nullif(note->>'notes', ''),
           updated_at = now()
     WHERE org_id = target_org AND id = nid;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n = 0 THEN RAISE EXCEPTION 'the credit note no longer exists' USING ERRCODE = 'FIN11'; END IF;
  END IF;
  RETURN nid;
END $$;

CREATE OR REPLACE FUNCTION public.finance_issue_credit_note(target_org UUID, target_note UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  c RECORD;
  no TEXT;
BEGIN
  SELECT status, credit_note_no INTO c FROM public.finance_credit_notes WHERE org_id = target_org AND id = target_note FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'the credit note no longer exists' USING ERRCODE = 'FIN11'; END IF;
  IF c.status <> 'draft' THEN RAISE EXCEPTION 'the credit note is already issued' USING ERRCODE = 'FIN01'; END IF;
  no := coalesce(c.credit_note_no, public.finance_next_number(target_org, 'credit_note'));
  UPDATE public.finance_credit_notes SET status = 'issued', credit_note_no = no, issued_at = now(), updated_at = now()
   WHERE org_id = target_org AND id = target_note;
  RETURN no;
END $$;

CREATE OR REPLACE FUNCTION public.finance_record_payment_in(target_org UUID, payment JSONB, allocations JSONB)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  tid UUID;
  total NUMERIC;
  customers UUID[];
  no TEXT;
BEGIN
  IF NOT public.is_account_member(target_org, 'agent') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(allocations) IS DISTINCT FROM 'array' OR jsonb_array_length(allocations) = 0 THEN
    RAISE EXCEPTION 'no invoice was chosen' USING ERRCODE = 'FIN06';
  END IF;
  SELECT coalesce(sum(round((a->>'amount')::NUMERIC, 2)), 0) INTO total FROM jsonb_array_elements(allocations) AS a;
  SELECT array_agg(DISTINCT i.customer_id) INTO customers
    FROM jsonb_array_elements(allocations) AS a
    JOIN public.finance_invoices i ON i.org_id = target_org AND i.id = (a->>'invoice_id')::UUID;
  IF customers IS NULL OR array_length(customers, 1) <> 1 THEN
    RAISE EXCEPTION 'one payment is from one customer' USING ERRCODE = 'FIN06';
  END IF;
  INSERT INTO public.finance_transactions (org_id, direction, account_id, txn_date, amount, method, reference, contact_id, notes, status)
  VALUES (target_org, 'in', (payment->>'account_id')::UUID, coalesce((payment->>'txn_date')::DATE, current_date), total,
          payment->>'method', nullif(payment->>'reference', ''), customers[1], nullif(payment->>'notes', ''), 'draft')
  RETURNING id INTO tid;
  INSERT INTO public.finance_allocations (org_id, transaction_id, invoice_id, amount)
  SELECT target_org, tid, (a->>'invoice_id')::UUID, (a->>'amount')::NUMERIC
    FROM jsonb_array_elements(allocations) AS a
   ORDER BY (a->>'invoice_id')::UUID;
  no := public.finance_next_number(target_org, 'receipt');
  UPDATE public.finance_transactions SET status = 'posted', number = no, updated_at = now()
   WHERE org_id = target_org AND id = tid;
  RETURN tid;
END $$;

CREATE OR REPLACE FUNCTION public.finance_record_refund(target_org UUID, refund JSONB)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  tid UUID;
  inv UUID := nullif(refund->>'invoice_id', '')::UUID;
  note UUID := nullif(refund->>'credit_note_id', '')::UUID;
  customer UUID;
  amt NUMERIC := round((refund->>'amount')::NUMERIC, 2);
  want TEXT := coalesce(refund->>'status', 'posted');
  no TEXT;
BEGIN
  IF NOT public.is_account_member(target_org, 'agent') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF want NOT IN ('posted','scheduled') THEN RAISE EXCEPTION 'unknown refund status %', want USING ERRCODE = '22023'; END IF;
  IF num_nonnulls(inv, note) <> 1 THEN
    RAISE EXCEPTION 'a refund is against one invoice or one credit note' USING ERRCODE = 'FIN06';
  END IF;
  IF note IS NOT NULL THEN
    SELECT i.customer_id INTO customer FROM public.finance_credit_notes n
      JOIN public.finance_invoices i ON i.org_id = n.org_id AND i.id = n.invoice_id
     WHERE n.org_id = target_org AND n.id = note;
  ELSE
    SELECT customer_id INTO customer FROM public.finance_invoices WHERE org_id = target_org AND id = inv;
  END IF;
  IF customer IS NULL THEN RAISE EXCEPTION 'no invoice or credit note was found' USING ERRCODE = 'FIN06'; END IF;
  INSERT INTO public.finance_transactions (org_id, direction, account_id, txn_date, amount, method, reference, contact_id, notes, status)
  VALUES (target_org, 'out', (refund->>'account_id')::UUID, coalesce((refund->>'txn_date')::DATE, current_date), amt,
          refund->>'method', nullif(refund->>'reference', ''), customer, nullif(refund->>'notes', ''), 'draft')
  RETURNING id INTO tid;
  INSERT INTO public.finance_allocations (org_id, transaction_id, invoice_id, credit_note_id, amount, reason)
  VALUES (target_org, tid, inv, note, amt, coalesce(nullif(refund->>'reason', ''), 'other'));
  IF want = 'posted' THEN no := public.finance_next_number(target_org, 'voucher'); END IF;
  UPDATE public.finance_transactions SET status = want, number = no, updated_at = now() WHERE org_id = target_org AND id = tid;
  RETURN tid;
END $$;

CREATE OR REPLACE FUNCTION public.finance_mark_payment_paid(target_org UUID, target_txn UUID, paid_on DATE)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  t RECORD;
  no TEXT;
BEGIN
  IF NOT public.is_account_member(target_org, 'agent') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT status, number, direction INTO t FROM public.finance_transactions WHERE org_id = target_org AND id = target_txn FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'the payment no longer exists' USING ERRCODE = 'FIN11'; END IF;
  IF t.status <> 'scheduled' THEN RAISE EXCEPTION 'only a scheduled payment can be marked paid' USING ERRCODE = 'FIN09'; END IF;
  IF t.direction <> 'out' THEN RAISE EXCEPTION 'only money out is marked paid' USING ERRCODE = 'FIN09'; END IF;
  no := coalesce(t.number, public.finance_next_number(target_org, 'voucher'));
  UPDATE public.finance_transactions SET status = 'posted', number = no, txn_date = coalesce(paid_on, current_date), updated_at = now()
   WHERE org_id = target_org AND id = target_txn;
  RETURN no;
END $$;

-- The account numbers a writer may read (OpenKuasa finance_account_numbers).
CREATE OR REPLACE FUNCTION public.finance_account_numbers(target_org UUID)
RETURNS TABLE (id UUID, account_no TEXT) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT a.id, a.account_no FROM public.finance_accounts a
   WHERE a.org_id = target_org AND public.is_account_member(target_org, 'agent');
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.finance_next_number(uuid, text)',
    'public.finance_save_quotation(uuid, jsonb, jsonb)',
    'public.finance_send_quotation(uuid, uuid)',
    'public.finance_convert_quotation(uuid, uuid, date)',
    'public.finance_save_invoice(uuid, jsonb, jsonb)',
    'public.finance_post_invoice(uuid, uuid)',
    'public.finance_save_credit_note(uuid, jsonb)',
    'public.finance_issue_credit_note(uuid, uuid)',
    'public.finance_record_payment_in(uuid, jsonb, jsonb)',
    'public.finance_record_refund(uuid, jsonb)',
    'public.finance_mark_payment_paid(uuid, uuid, date)',
    'public.finance_account_numbers(uuid)',
    'private.finance_doc_discount_split(text, uuid)',
    'private.finance_refunds_held(uuid, uuid, uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION private.finance_quotation_guard(), private.finance_quotation_line_guard(), private.finance_invoice_guard(),
  private.finance_invoice_line_guard(), private.finance_credit_note_guard(), private.finance_allocation_guard(),
  private.finance_transaction_guard(), private.finance_void_stamp(), private.finance_doc_discount_share_guard(),
  private.finance_doc_discount_line_split(), private.finance_doc_discount_header_split(), private.finance_doc_discount_check()
  FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 12. Every account starts with a bank and a cash account
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.finance_seed_accounts()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.finance_accounts (org_id, name, kind) VALUES (new.id, 'Main Bank', 'bank'), (new.id, 'Cash in hand', 'cash')
  ON CONFLICT DO NOTHING;
  RETURN new;
END $$;
REVOKE ALL ON FUNCTION private.finance_seed_accounts() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS finance_seed_accounts ON public.accounts;
CREATE TRIGGER finance_seed_accounts AFTER INSERT ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION private.finance_seed_accounts();
INSERT INTO public.finance_accounts (org_id, name, kind)
SELECT a.id, v.name, v.kind FROM public.accounts a
CROSS JOIN (VALUES ('Main Bank', 'bank'), ('Cash in hand', 'cash')) AS v(name, kind)
ON CONFLICT DO NOTHING;

-- ------------------------------------------------------------
-- Reverse (run by hand only, in a transaction):
--   DROP TRIGGER IF EXISTS finance_seed_accounts ON public.accounts;
--   DROP VIEW IF EXISTS public.finance_refunds, public.finance_payments_in, public.finance_credit_note_totals,
--     public.finance_quotation_totals, public.finance_invoice_totals;
--   DROP TABLE IF EXISTS public.finance_allocations, public.finance_transactions, public.finance_credit_notes,
--     public.finance_invoice_lines, public.finance_quotation_lines, public.finance_invoices, public.finance_quotations,
--     public.finance_sequences, public.finance_accounts, public.finance_products, public.finance_contacts;
--   DROP FUNCTION IF EXISTS (every public.finance_* and private.finance_* function above);
--   DROP SCHEMA IF EXISTS private;   -- only if nothing else has been put there since
-- Dropping the tables loses every customer, document and payment.
-- ------------------------------------------------------------
