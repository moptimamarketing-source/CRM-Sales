-- ============================================================
-- 052_contact_lead_fields_and_follow_ups — where a lead stands, and
-- what has to happen next
--
-- A contact in CRM today is a phone number and a name. Nothing records
-- whether the parent is a fresh enquiry, has been called back, is ready
-- to enrol or already pays — so every branch keeps that in a notebook or
-- a spreadsheet, and "who still needs a call this week?" has no answer
-- on screen.
--
-- The Contacts screen copied from OpenKuasa (pilot, ADR-003) already has
-- the places for it: status views, a lead-score badge, a country column
-- and follow-up reminders. This migration gives them somewhere to live,
-- with OpenKuasa's own value sets (src/lib/crm/contacts.ts and
-- crm_activities at 316dd98) so the copied screen needs no translation:
--
--   contacts.lead_status  lead | contacted | qualified | customer | archived
--   contacts.lead_score   0–100
--   contacts.country      ISO 3166-1 alpha-2, or NULL
--   contact_follow_ups    one reminder per row; open while completed_at IS NULL
--
-- `lead_status`, not `status`: conversations and issues already have a
-- status, and a bare `status` on contacts invites the wrong join.
--
-- country stays NULL for every existing contact. The screen derives a
-- country from the phone number while it is NULL, so nothing changes on
-- screen until someone sets one. No backfill, no rewrite of any row.
--
-- WHAT THIS MIGRATION MAY NOT TOUCH
-- ---------------------------------
-- 042, 043, 044 and 048 are in the repo but have never run in
-- production. Nothing here references account_members, my_accounts(),
-- broadcasts.whatsapp_config_id or quick_replies.whatsapp_config_id.
-- Verify this file on a baseline with those four REMOVED
-- (the isolated local stack does exactly that).
--
-- `is_account_member()` is 017's version — the one in production,
-- reading profiles.account_id and profiles.account_role.
--
-- Depends on: accounts (001), contacts (001), profiles (001),
-- is_account_member (017). All live.
--
-- Additive only: three columns with defaults or NULL, one new table.
-- Idempotent — safe to re-run. Reversible — see the block at the bottom.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Lead fields on contacts
-- ------------------------------------------------------------
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS lead_status TEXT NOT NULL DEFAULT 'lead';
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS lead_score INTEGER NOT NULL DEFAULT 0;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS country TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contacts_lead_status_check') THEN
    ALTER TABLE contacts ADD CONSTRAINT contacts_lead_status_check
      CHECK (lead_status IN ('lead', 'contacted', 'qualified', 'customer', 'archived'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contacts_lead_score_check') THEN
    ALTER TABLE contacts ADD CONSTRAINT contacts_lead_score_check
      CHECK (lead_score BETWEEN 0 AND 100);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contacts_country_check') THEN
    ALTER TABLE contacts ADD CONSTRAINT contacts_country_check
      CHECK (country IS NULL OR country ~ '^[A-Z]{2}$');
  END IF;
END $$;

-- The Contacts views filter by status inside one account.
CREATE INDEX IF NOT EXISTS idx_contacts_account_lead_status ON contacts(account_id, lead_status);

-- ------------------------------------------------------------
-- 2. Follow-ups
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contact_follow_ups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  -- A reminder about a contact means nothing without the contact.
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  due_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  owner_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- What the screen asks for: open follow-ups of an account, by contact,
-- soonest first.
CREATE INDEX IF NOT EXISTS idx_contact_follow_ups_open
  ON contact_follow_ups(account_id, contact_id, due_at)
  WHERE completed_at IS NULL;

-- ------------------------------------------------------------
-- 3. Row level security
-- ------------------------------------------------------------
-- Same shape as 051_call_logs: members read, agents and up write,
-- admins delete. Writes also require the contact to be in the same
-- account, so a follow-up can never point across zones even if a
-- client sends a foreign contact id.
ALTER TABLE contact_follow_ups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS contact_follow_ups_select ON contact_follow_ups;
DROP POLICY IF EXISTS contact_follow_ups_insert ON contact_follow_ups;
DROP POLICY IF EXISTS contact_follow_ups_update ON contact_follow_ups;
DROP POLICY IF EXISTS contact_follow_ups_delete ON contact_follow_ups;

CREATE POLICY contact_follow_ups_select ON contact_follow_ups FOR SELECT
  USING (is_account_member(account_id));
CREATE POLICY contact_follow_ups_insert ON contact_follow_ups FOR INSERT
  WITH CHECK (
    is_account_member(account_id, 'agent')
    AND EXISTS (SELECT 1 FROM contacts c WHERE c.id = contact_id AND c.account_id = contact_follow_ups.account_id)
  );
CREATE POLICY contact_follow_ups_update ON contact_follow_ups FOR UPDATE
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (
    is_account_member(account_id, 'agent')
    AND EXISTS (SELECT 1 FROM contacts c WHERE c.id = contact_id AND c.account_id = contact_follow_ups.account_id)
  );
CREATE POLICY contact_follow_ups_delete ON contact_follow_ups FOR DELETE
  USING (is_account_member(account_id, 'admin'));

-- ------------------------------------------------------------
-- Reverse (run by hand only, in a transaction):
--   DROP TABLE IF EXISTS contact_follow_ups;
--   DROP INDEX IF EXISTS idx_contacts_account_lead_status;
--   ALTER TABLE contacts DROP CONSTRAINT IF EXISTS contacts_country_check;
--   ALTER TABLE contacts DROP CONSTRAINT IF EXISTS contacts_lead_score_check;
--   ALTER TABLE contacts DROP CONSTRAINT IF EXISTS contacts_lead_status_check;
--   ALTER TABLE contacts DROP COLUMN IF EXISTS country;
--   ALTER TABLE contacts DROP COLUMN IF EXISTS lead_score;
--   ALTER TABLE contacts DROP COLUMN IF EXISTS lead_status;
-- Dropping the columns loses any status, score or country staff entered.
-- ------------------------------------------------------------
