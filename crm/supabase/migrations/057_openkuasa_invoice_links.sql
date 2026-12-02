-- ============================================================
-- 057_openkuasa_invoice_links — a contact's billing customer, and the
-- invoices of a deal (CRM pilot Batch 3)
--
-- Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
-- supabase/migrations/20261102083000_kasturi_invoice_links.sql at
-- 316dd985fb6f4c0f377722c09985c3df4ff35434, licensed under AGPL-3.0-only
-- (see LICENSE and NOTICE). Modified for PTMO CRM on 2026-11-16:
--   * contacts (CRM's) gains finance_customer_id; crm_deals -> deals.
--   * crm_deal_invoices keeps OpenKuasa's name and its org_id column (the
--     CRM account), like the finance_ tables of 056.
--   * is_account_member (017) in place of private.is_org_member/writer.
-- Depends on 056. Additive (one nullable column on contacts). Reversible.
-- ============================================================

ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS finance_customer_id UUID;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contacts_finance_customer_fkey') THEN
    ALTER TABLE public.contacts ADD CONSTRAINT contacts_finance_customer_fkey
      FOREIGN KEY (account_id, finance_customer_id) REFERENCES public.finance_contacts(org_id, id)
      ON DELETE SET NULL (finance_customer_id);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_contacts_finance_customer_id ON public.contacts (finance_customer_id);

-- deals needs (id, account_id) as a key for the link's foreign key.
CREATE UNIQUE INDEX IF NOT EXISTS idx_deals_id_account ON public.deals (id, account_id);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_id_account_key') THEN
    ALTER TABLE public.deals ADD CONSTRAINT deals_id_account_key UNIQUE USING INDEX idx_deals_id_account;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.crm_deal_invoices (
  org_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  deal_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (invoice_id),
  FOREIGN KEY (deal_id, org_id) REFERENCES public.deals(id, account_id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, invoice_id) REFERENCES public.finance_invoices(org_id, id) ON DELETE CASCADE
);
ALTER TABLE public.crm_deal_invoices ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS crm_deal_invoices_org_id_idx ON public.crm_deal_invoices (org_id);
CREATE INDEX IF NOT EXISTS crm_deal_invoices_deal_id_idx ON public.crm_deal_invoices (deal_id);
DROP POLICY IF EXISTS crm_deal_invoices_select ON public.crm_deal_invoices;
DROP POLICY IF EXISTS crm_deal_invoices_insert ON public.crm_deal_invoices;
DROP POLICY IF EXISTS crm_deal_invoices_delete ON public.crm_deal_invoices;
CREATE POLICY crm_deal_invoices_select ON public.crm_deal_invoices FOR SELECT TO authenticated USING (is_account_member(org_id));
CREATE POLICY crm_deal_invoices_insert ON public.crm_deal_invoices FOR INSERT TO authenticated
  WITH CHECK (is_account_member(org_id, 'agent') AND (created_by IS NULL OR created_by = (SELECT auth.uid())));
CREATE POLICY crm_deal_invoices_delete ON public.crm_deal_invoices FOR DELETE TO authenticated USING (is_account_member(org_id, 'agent'));
REVOKE ALL ON public.crm_deal_invoices FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.crm_deal_invoices TO authenticated;

-- Reverse (by hand, in a transaction):
--   DROP TABLE IF EXISTS public.crm_deal_invoices;
--   ALTER TABLE public.deals DROP CONSTRAINT IF EXISTS deals_id_account_key;
--   ALTER TABLE public.contacts DROP CONSTRAINT IF EXISTS contacts_finance_customer_fkey;
--   ALTER TABLE public.contacts DROP COLUMN IF EXISTS finance_customer_id;
