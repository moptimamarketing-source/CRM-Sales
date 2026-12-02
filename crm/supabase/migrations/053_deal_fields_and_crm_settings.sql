-- ============================================================
-- 053_deal_fields_and_crm_settings — why a deal was lost, when it was
-- won, and the one deal rule an account can set
--
-- The Deals board copied from OpenKuasa (pilot, ADR-003) records a tag on
-- a deal, when it was won or lost and why it was lost, a win chance per
-- stage, and which pipeline is the default. CRM's deals table has none of
-- those, so the board shows them empty. This migration adds them with
-- OpenKuasa's own meanings (src/lib/crm/deals.ts, pipelines.ts and the
-- kasturi_settings migration at 316dd98):
--
--   deals.tag                         short free label, or NULL
--   deals.won_at / lost_at            when the status became won / lost
--   deals.lost_reason                 why it was lost, or NULL
--   pipeline_stages.probability_percent  0–100, NULL = derive from name
--   pipelines.is_default              at most one per account
--   crm_settings                      one row per account:
--                                     require_lost_reason (default false)
--
-- With require_lost_reason on, a deal cannot become lost without a
-- reason (error code KR001, the same code the copied screen expects).
--
-- WHAT THIS MIGRATION MAY NOT TOUCH
-- ---------------------------------
-- Nothing here references 042, 043, 044 or 048 (never applied in
-- production). is_account_member() is 017's version. Verified on
-- the isolated local stack, which leaves those four out.
--
-- Depends on: accounts, deals, pipelines, pipeline_stages (001, 002, 017),
-- is_account_member (017). All live.
--
-- Additive only: nullable columns or defaults, one new table, one trigger
-- that only fires when an account turns the rule on. No existing row is
-- changed. Idempotent. Reversible — see the block at the bottom.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Deal fields
-- ------------------------------------------------------------
ALTER TABLE deals ADD COLUMN IF NOT EXISTS tag TEXT;
ALTER TABLE deals ADD COLUMN IF NOT EXISTS won_at TIMESTAMPTZ;
ALTER TABLE deals ADD COLUMN IF NOT EXISTS lost_at TIMESTAMPTZ;
ALTER TABLE deals ADD COLUMN IF NOT EXISTS lost_reason TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_tag_length_check') THEN
    ALTER TABLE deals ADD CONSTRAINT deals_tag_length_check CHECK (tag IS NULL OR char_length(tag) <= 30);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_lost_reason_length_check') THEN
    ALTER TABLE deals ADD CONSTRAINT deals_lost_reason_length_check CHECK (lost_reason IS NULL OR char_length(lost_reason) <= 200);
  END IF;
END $$;

-- ------------------------------------------------------------
-- 2. Stage win chance and default pipeline
-- ------------------------------------------------------------
ALTER TABLE pipeline_stages ADD COLUMN IF NOT EXISTS probability_percent INTEGER;
ALTER TABLE pipelines ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pipeline_stages_probability_check') THEN
    ALTER TABLE pipeline_stages ADD CONSTRAINT pipeline_stages_probability_check
      CHECK (probability_percent IS NULL OR probability_percent BETWEEN 0 AND 100);
  END IF;
END $$;

-- One default per account at most.
CREATE UNIQUE INDEX IF NOT EXISTS idx_pipelines_one_default
  ON pipelines(account_id) WHERE is_default;

-- ------------------------------------------------------------
-- 3. Account deal rule
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm_settings (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  require_lost_reason BOOLEAN NOT NULL DEFAULT false,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE crm_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_settings_select ON crm_settings;
DROP POLICY IF EXISTS crm_settings_insert ON crm_settings;
DROP POLICY IF EXISTS crm_settings_update ON crm_settings;
CREATE POLICY crm_settings_select ON crm_settings FOR SELECT USING (is_account_member(account_id));
CREATE POLICY crm_settings_insert ON crm_settings FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));
CREATE POLICY crm_settings_update ON crm_settings FOR UPDATE
  USING (is_account_member(account_id, 'admin')) WITH CHECK (is_account_member(account_id, 'admin'));

-- A deal may not become lost without a reason while the rule is on.
CREATE OR REPLACE FUNCTION public.deals_require_lost_reason()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'lost'
     AND coalesce(NEW.lost_reason, '') !~ '\S'
     AND (TG_OP = 'INSERT'
          OR OLD.status IS DISTINCT FROM 'lost'
          OR coalesce(OLD.lost_reason, '') ~ '\S')
     AND EXISTS (SELECT 1 FROM crm_settings s WHERE s.account_id = NEW.account_id AND s.require_lost_reason) THEN
    RAISE EXCEPTION 'this account requires a reason to mark a deal lost' USING ERRCODE = 'KR001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.deals_require_lost_reason() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS deals_require_lost_reason ON deals;
CREATE TRIGGER deals_require_lost_reason
  BEFORE INSERT OR UPDATE OF status, lost_reason ON deals
  FOR EACH ROW EXECUTE FUNCTION public.deals_require_lost_reason();

-- ------------------------------------------------------------
-- Reverse (run by hand only, in a transaction):
--   DROP TRIGGER IF EXISTS deals_require_lost_reason ON deals;
--   DROP FUNCTION IF EXISTS public.deals_require_lost_reason();
--   DROP TABLE IF EXISTS crm_settings;
--   DROP INDEX IF EXISTS idx_pipelines_one_default;
--   ALTER TABLE pipelines DROP COLUMN IF EXISTS is_default;
--   ALTER TABLE pipeline_stages DROP CONSTRAINT IF EXISTS pipeline_stages_probability_check;
--   ALTER TABLE pipeline_stages DROP COLUMN IF EXISTS probability_percent;
--   ALTER TABLE deals DROP CONSTRAINT IF EXISTS deals_lost_reason_length_check;
--   ALTER TABLE deals DROP CONSTRAINT IF EXISTS deals_tag_length_check;
--   ALTER TABLE deals DROP COLUMN IF EXISTS lost_reason, DROP COLUMN IF EXISTS lost_at,
--                     DROP COLUMN IF EXISTS won_at, DROP COLUMN IF EXISTS tag;
-- Dropping the columns loses any tag, lost reason or dates staff entered.
-- ------------------------------------------------------------
