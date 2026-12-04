-- ============================================================
-- 060 — Sejarah stage lead (Fasa 3: laporan funnel, respond.io parity)
--
-- The funnel report needs to know which stages a lead PASSED through,
-- not only where it sits now. A lead that reached "Intro / TCE
-- ditempah" and then went cold still counts as having reached TCE;
-- deals.stage_id alone would lose that.
--
-- deal_stage_events: one row each time a deal gets a stage — when it is
-- created and every time stage_id changes, from any source (the page,
-- the inbox, the phase 2 triggers, automations, the API). A trigger on
-- deals writes it, so nothing that moves a stage can forget to.
--
-- Existing deals get one backfilled row at their current stage, dated
-- when the deal was created. History before this migration is unknown;
-- the report treats a lead's furthest stage as max(history, current).
--
-- Additive only: one new table, one trigger. Nothing else changes.
-- ============================================================

CREATE TABLE IF NOT EXISTS deal_stage_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  deal_id UUID NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  pipeline_id UUID NOT NULL REFERENCES pipelines(id) ON DELETE CASCADE,
  -- SET NULL: a stage deleted later must not erase the fact that the
  -- lead moved; the report skips events whose stage no longer exists.
  from_stage_id UUID REFERENCES pipeline_stages(id) ON DELETE SET NULL,
  to_stage_id UUID REFERENCES pipeline_stages(id) ON DELETE SET NULL,
  -- auth.uid() of whoever made the change; NULL for triggers, the
  -- scheduler and service-role calls.
  changed_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_deal_stage_events_deal
  ON deal_stage_events(deal_id, created_at);
CREATE INDEX IF NOT EXISTS idx_deal_stage_events_pipeline
  ON deal_stage_events(pipeline_id, created_at);

ALTER TABLE deal_stage_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS deal_stage_events_select ON deal_stage_events;
DROP POLICY IF EXISTS deal_stage_events_delete ON deal_stage_events;
-- Read by any member. No INSERT/UPDATE policy: only the trigger below
-- (SECURITY DEFINER) writes, so the history cannot be edited from the
-- app. Admins may delete (e.g. clearing test data).
CREATE POLICY deal_stage_events_select ON deal_stage_events
  FOR SELECT USING (is_account_member(account_id));
CREATE POLICY deal_stage_events_delete ON deal_stage_events
  FOR DELETE USING (is_account_member(account_id, 'admin'));

CREATE OR REPLACE FUNCTION log_deal_stage_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.stage_id IS NOT DISTINCT FROM OLD.stage_id THEN
    RETURN NEW;
  END IF;

  INSERT INTO deal_stage_events
    (account_id, deal_id, pipeline_id, from_stage_id, to_stage_id, changed_by, created_at)
  VALUES (
    NEW.account_id,
    NEW.id,
    NEW.pipeline_id,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.stage_id END,
    NEW.stage_id,
    auth.uid(),
    -- A new deal's first stage is dated when the deal was created (so
    -- an import or seed with a past created_at lands on the right day).
    CASE WHEN TG_OP = 'INSERT' THEN COALESCE(NEW.created_at, NOW()) ELSE NOW() END
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- History is a report aid; never block the stage change itself.
  RAISE WARNING 'Stage history failed for deal %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_deal_stage_log ON deals;
CREATE TRIGGER on_deal_stage_log
  AFTER INSERT OR UPDATE OF stage_id ON deals
  FOR EACH ROW EXECUTE FUNCTION log_deal_stage_event();

-- Backfill: one row per existing deal at its current stage.
INSERT INTO deal_stage_events
  (account_id, deal_id, pipeline_id, from_stage_id, to_stage_id, changed_by, created_at)
SELECT d.account_id, d.id, d.pipeline_id, NULL, d.stage_id, NULL, COALESCE(d.created_at, NOW())
  FROM deals d
 WHERE NOT EXISTS (SELECT 1 FROM deal_stage_events e WHERE e.deal_id = d.id);

-- Rollback:
--   DROP TRIGGER IF EXISTS on_deal_stage_log ON deals;
--   DROP FUNCTION IF EXISTS log_deal_stage_event();
--   DROP TABLE IF EXISTS deal_stage_events;
