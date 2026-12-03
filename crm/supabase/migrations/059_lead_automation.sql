-- ============================================================
-- 059 — Lead masuk dan follow-up automatik (Fasa 2, respond.io parity)
--
-- What respond.io does for a sales team, without any outside system:
--
--   1. A new chat or a lead-form submission becomes a lead at once
--      (a deal in the account's "Lead Sales" pipeline, first stage).
--      Never a second lead for the same contact.
--   2. The lead's owner follows whoever holds the chat.
--   3. The stage moves on by itself: the first staff reply moves a lead
--      from the first stage to the second ("Lead baru" → "Dah berbual").
--   4. A follow-up that falls due notifies its owner (once).
--   5. A silent lead (parent has not written for X days) gets a
--      follow-up task for its owner; after Y days it moves to the cold
--      stage ("Sejuk / tutup").
--
-- 1–3 are triggers. 4–5 are one sweep function,
-- run_lead_automation_sweep(), called by GET /api/leads/cron on a
-- schedule (service role) or by an admin from the Lead Sales page.
--
-- Per-account switches and day counts live on crm_settings; an account
-- with no row gets the defaults below. The Lead Sales pipeline is found
-- by name, the same rule as src/lib/leads/stages.ts (findLeadPipeline).
--
-- ANDAIAN (belum muktamad): X = 3 days, Y = 14 days, and which stages
-- the silence rule skips. All three are editable and will change once
-- the sales team confirms its flow.
--
-- Additive only: new columns, new functions and triggers.
-- ============================================================

-- ---------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------
ALTER TABLE crm_settings ADD COLUMN IF NOT EXISTS auto_create_leads BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE crm_settings ADD COLUMN IF NOT EXISTS silent_follow_up_days INTEGER NOT NULL DEFAULT 3;
ALTER TABLE crm_settings ADD COLUMN IF NOT EXISTS silent_cold_days INTEGER NOT NULL DEFAULT 14;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_settings_silent_days_check') THEN
    -- 0 turns a rule off. The cold rule must come after the follow-up
    -- rule, or a lead would go cold before anyone was asked to chase it.
    ALTER TABLE crm_settings ADD CONSTRAINT crm_settings_silent_days_check
      CHECK (
        silent_follow_up_days BETWEEN 0 AND 90
        AND silent_cold_days BETWEEN 0 AND 365
        AND (silent_cold_days = 0 OR silent_follow_up_days = 0
             OR silent_cold_days > silent_follow_up_days)
      );
  END IF;
END $$;

-- Stages the silence rule leaves alone: a parent who has paid or
-- registered is not a silent lead, and a cold lead is already cold.
ALTER TABLE pipeline_stages ADD COLUMN IF NOT EXISTS skip_silent_rule BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE pipeline_stages ADD COLUMN IF NOT EXISTS is_cold_stage BOOLEAN NOT NULL DEFAULT false;

UPDATE pipeline_stages s
   SET skip_silent_rule = true
  FROM pipelines p
 WHERE p.id = s.pipeline_id
   AND lower(btrim(p.name)) = 'lead sales'
   AND (s.name ~* '^(bayaran|daftar)' OR s.name ~* 'sejuk');

UPDATE pipeline_stages s
   SET is_cold_stage = true
  FROM pipelines p
 WHERE p.id = s.pipeline_id
   AND lower(btrim(p.name)) = 'lead sales'
   AND s.name ~* 'sejuk';

-- Follow-ups: where an automatic one came from, and whether its owner
-- has been told it is due.
ALTER TABLE contact_follow_ups ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE contact_follow_ups ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contact_follow_ups_source_check') THEN
    ALTER TABLE contact_follow_ups ADD CONSTRAINT contact_follow_ups_source_check
      CHECK (source IN ('manual', 'silent_lead'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_contact_follow_ups_due_unnotified
  ON contact_follow_ups(due_at)
  WHERE completed_at IS NULL AND notified_at IS NULL;

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'note_mention', 'follow_up_due'));

-- ---------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------

-- The account's Lead Sales pipeline (oldest if several share the name).
CREATE OR REPLACE FUNCTION lead_pipeline_id(p_account_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM pipelines
   WHERE account_id = p_account_id
     AND lower(btrim(name)) = 'lead sales'
   ORDER BY created_at
   LIMIT 1;
$$;

-- Make the contact a lead unless it already is one. Returns the lead's
-- deal id, or NULL when nothing was done (no pipeline, no stages,
-- auto-create switched off).
CREATE OR REPLACE FUNCTION ensure_lead_for_contact(
  p_account_id UUID,
  p_contact_id UUID,
  p_conversation_id UUID,
  p_owner_user_id UUID
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pipeline_id UUID;
  v_pipeline_user UUID;
  v_stage_id UUID;
  v_deal_id UUID;
  v_title TEXT;
  v_owner_profile UUID;
BEGIN
  IF p_account_id IS NULL OR p_contact_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF EXISTS (SELECT 1 FROM crm_settings
              WHERE account_id = p_account_id AND NOT auto_create_leads) THEN
    RETURN NULL;
  END IF;

  v_pipeline_id := lead_pipeline_id(p_account_id);
  IF v_pipeline_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- One lead per contact. The advisory lock closes the gap between the
  -- check and the insert when a chat and a form arrive together.
  PERFORM pg_advisory_xact_lock(hashtext('lead:' || p_contact_id::text));
  SELECT id INTO v_deal_id FROM deals
   WHERE pipeline_id = v_pipeline_id AND contact_id = p_contact_id
   LIMIT 1;
  IF v_deal_id IS NOT NULL THEN
    RETURN v_deal_id;
  END IF;

  SELECT id INTO v_stage_id FROM pipeline_stages
   WHERE pipeline_id = v_pipeline_id
   ORDER BY position, created_at
   LIMIT 1;
  IF v_stage_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT user_id INTO v_pipeline_user FROM pipelines WHERE id = v_pipeline_id;
  SELECT COALESCE(NULLIF(btrim(name), ''), phone) INTO v_title
    FROM contacts WHERE id = p_contact_id;

  IF p_owner_user_id IS NOT NULL THEN
    SELECT id INTO v_owner_profile FROM profiles
     WHERE user_id = p_owner_user_id AND account_id = p_account_id
     LIMIT 1;
  END IF;

  INSERT INTO deals (
    user_id, account_id, pipeline_id, stage_id, contact_id,
    conversation_id, title, value, currency, assigned_to
  ) VALUES (
    v_pipeline_user, p_account_id, v_pipeline_id, v_stage_id, p_contact_id,
    p_conversation_id, COALESCE(v_title, 'Lead'), 0, 'MYR',  -- same as the Lead Sales page
    v_owner_profile
  )
  RETURNING id INTO v_deal_id;

  RETURN v_deal_id;
END;
$$;

-- ---------------------------------------------------------------
-- 1. New chat / new form submission → lead
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION lead_on_new_conversation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM ensure_lead_for_contact(
    NEW.account_id, NEW.contact_id, NEW.id, NEW.assigned_agent_id);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- A lead that fails to appear must never lose the parent's message.
  RAISE WARNING 'Auto lead failed for conversation %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_conversation_create_lead ON conversations;
CREATE TRIGGER on_conversation_create_lead
  AFTER INSERT ON conversations
  FOR EACH ROW EXECUTE FUNCTION lead_on_new_conversation();

CREATE OR REPLACE FUNCTION lead_on_form_submission()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.contact_id IS NOT NULL THEN
    PERFORM ensure_lead_for_contact(NEW.account_id, NEW.contact_id, NULL, NULL);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Auto lead failed for form submission %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.ok_form_submissions') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS on_form_submission_create_lead ON public.ok_form_submissions';
    EXECUTE 'CREATE TRIGGER on_form_submission_create_lead
               AFTER INSERT OR UPDATE OF contact_id ON public.ok_form_submissions
               FOR EACH ROW EXECUTE FUNCTION lead_on_form_submission()';
  END IF;
END $$;

-- ---------------------------------------------------------------
-- 2. Lead owner follows the chat's assignee
-- ---------------------------------------------------------------
-- Only a lead with no owner, or owned by the previous assignee, is
-- moved: an owner someone set by hand on the Lead Sales page stays.
CREATE OR REPLACE FUNCTION lead_owner_follows_chat()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pipeline_id UUID;
  v_new_profile UUID;
  v_old_profile UUID;
BEGIN
  IF NEW.assigned_agent_id IS NOT DISTINCT FROM OLD.assigned_agent_id
     OR NEW.assigned_agent_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_pipeline_id := lead_pipeline_id(NEW.account_id);
  IF v_pipeline_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT id INTO v_new_profile FROM profiles
   WHERE user_id = NEW.assigned_agent_id AND account_id = NEW.account_id LIMIT 1;
  IF v_new_profile IS NULL THEN
    RETURN NEW;
  END IF;
  IF OLD.assigned_agent_id IS NOT NULL THEN
    SELECT id INTO v_old_profile FROM profiles
     WHERE user_id = OLD.assigned_agent_id AND account_id = NEW.account_id LIMIT 1;
  END IF;

  UPDATE deals
     SET assigned_to = v_new_profile, updated_at = NOW()
   WHERE pipeline_id = v_pipeline_id
     AND contact_id = NEW.contact_id
     AND (assigned_to IS NULL
          OR (v_old_profile IS NOT NULL AND assigned_to = v_old_profile));

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Lead owner sync failed for conversation %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_conversation_assign_lead_owner ON conversations;
CREATE TRIGGER on_conversation_assign_lead_owner
  AFTER UPDATE OF assigned_agent_id ON conversations
  FOR EACH ROW EXECUTE FUNCTION lead_owner_follows_chat();

-- ---------------------------------------------------------------
-- 3. First staff reply: first stage → second stage
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION lead_stage_on_staff_reply()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account_id UUID;
  v_contact_id UUID;
  v_pipeline_id UUID;
  v_first UUID;
  v_second UUID;
BEGIN
  IF NEW.sender_type <> 'agent' THEN
    RETURN NEW;
  END IF;

  SELECT account_id, contact_id INTO v_account_id, v_contact_id
    FROM conversations WHERE id = NEW.conversation_id;
  v_pipeline_id := lead_pipeline_id(v_account_id);
  IF v_pipeline_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT id INTO v_first FROM pipeline_stages
   WHERE pipeline_id = v_pipeline_id ORDER BY position, created_at LIMIT 1;
  SELECT id INTO v_second FROM pipeline_stages
   WHERE pipeline_id = v_pipeline_id ORDER BY position, created_at OFFSET 1 LIMIT 1;
  IF v_first IS NULL OR v_second IS NULL THEN
    RETURN NEW;
  END IF;

  -- Only a lead still at the first stage moves; one already further on
  -- is never pulled back.
  UPDATE deals
     SET stage_id = v_second, updated_at = NOW()
   WHERE pipeline_id = v_pipeline_id
     AND contact_id = v_contact_id
     AND stage_id = v_first;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Lead stage move failed for message %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_staff_reply_move_lead ON messages;
CREATE TRIGGER on_staff_reply_move_lead
  AFTER INSERT ON messages
  FOR EACH ROW EXECUTE FUNCTION lead_stage_on_staff_reply();

-- ---------------------------------------------------------------
-- 4 + 5. The sweep: due follow-ups and silent leads
-- ---------------------------------------------------------------
-- p_account_id NULL = every account (the scheduler); set = one account
-- (an admin pressing "Semak sekarang"). Safe to run as often as you
-- like: every action is guarded so a second run does nothing new.
CREATE OR REPLACE FUNCTION run_lead_automation_sweep(
  p_account_id UUID DEFAULT NULL,
  p_now TIMESTAMPTZ DEFAULT NOW()
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_due INTEGER := 0;
  v_follow INTEGER := 0;
  v_cold INTEGER := 0;
  r RECORD;
BEGIN
  -- 4. Follow-ups that have fallen due → tell the owner, once.
  WITH due AS (
    UPDATE contact_follow_ups f
       SET notified_at = p_now
     WHERE f.completed_at IS NULL
       AND f.notified_at IS NULL
       AND f.due_at IS NOT NULL
       AND f.due_at <= p_now
       AND f.owner_user_id IS NOT NULL
       AND (p_account_id IS NULL OR f.account_id = p_account_id)
    RETURNING f.*
  ), ins AS (
    INSERT INTO notifications (
      account_id, user_id, type, conversation_id, contact_id, title, body
    )
    SELECT
      d.account_id,
      d.owner_user_id,
      'follow_up_due',
      (SELECT c.id FROM conversations c
        WHERE c.contact_id = d.contact_id AND c.account_id = d.account_id
        ORDER BY c.last_message_at DESC NULLS LAST LIMIT 1),
      d.contact_id,
      'Follow-up due',
      d.title || ' — ' || COALESCE(
        (SELECT COALESCE(NULLIF(btrim(ct.name), ''), ct.phone)
           FROM contacts ct WHERE ct.id = d.contact_id), 'a contact')
    FROM due d
    RETURNING 1
  )
  SELECT count(*) INTO v_due FROM ins;

  -- 5. Silent leads. "Silent" = days since the parent last wrote in any
  -- chat, or since the lead was made if they never wrote.
  FOR r IN
    SELECT
      d.id AS deal_id,
      d.account_id,
      d.contact_id,
      d.pipeline_id,
      d.stage_id,
      COALESCE(s.silent_follow_up_days, 3) AS follow_days,
      COALESCE(s.silent_cold_days, 14) AS cold_days,
      COALESCE(
        (SELECT max(m.created_at)
           FROM messages m
           JOIN conversations c ON c.id = m.conversation_id
          WHERE c.contact_id = d.contact_id
            AND c.account_id = d.account_id
            AND m.sender_type = 'customer'),
        d.created_at
      ) AS last_heard,
      (SELECT pr.user_id FROM profiles pr WHERE pr.id = d.assigned_to) AS owner_user_id
    FROM deals d
    JOIN pipelines p ON p.id = d.pipeline_id
    JOIN pipeline_stages st ON st.id = d.stage_id
    LEFT JOIN crm_settings s ON s.account_id = d.account_id
    WHERE lower(btrim(p.name)) = 'lead sales'
      AND p.id = lead_pipeline_id(d.account_id)
      AND COALESCE(d.status, 'active') = 'active'
      AND NOT st.skip_silent_rule
      AND NOT st.is_cold_stage
      AND d.contact_id IS NOT NULL
      AND (p_account_id IS NULL OR d.account_id = p_account_id)
  LOOP
    -- Y days → cold stage (when the pipeline has one).
    IF r.cold_days > 0 AND r.last_heard <= p_now - make_interval(days => r.cold_days) THEN
      UPDATE deals
         SET stage_id = cs.id, updated_at = p_now
        FROM (SELECT id FROM pipeline_stages
               WHERE pipeline_id = r.pipeline_id AND is_cold_stage
               ORDER BY position LIMIT 1) cs
       WHERE deals.id = r.deal_id;
      IF FOUND THEN
        v_cold := v_cold + 1;
        CONTINUE;
      END IF;
    END IF;

    -- X days → one follow-up task for the owner per silent spell.
    IF r.follow_days > 0
       AND r.last_heard <= p_now - make_interval(days => r.follow_days)
       AND NOT EXISTS (
         SELECT 1 FROM contact_follow_ups f
          WHERE f.contact_id = r.contact_id
            AND f.account_id = r.account_id
            AND (f.completed_at IS NULL
                 OR (f.source = 'silent_lead' AND f.created_at > r.last_heard))
       ) THEN
      INSERT INTO contact_follow_ups (
        account_id, contact_id, title, due_at, owner_user_id, source
      ) VALUES (
        r.account_id, r.contact_id,
        'Lead senyap ' || r.follow_days || ' hari: follow up',
        p_now, r.owner_user_id, 'silent_lead'
      );
      v_follow := v_follow + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'follow_ups_notified', v_due,
    'silent_follow_ups_created', v_follow,
    'leads_moved_cold', v_cold
  );
END;
$$;

-- Lock everything down. Triggers run as their owner; the sweep is for
-- the service role (scheduler) and for the admin API route, which calls
-- it with the service role after checking the caller is an admin.
ALTER FUNCTION lead_pipeline_id(UUID) OWNER TO postgres;
ALTER FUNCTION ensure_lead_for_contact(UUID, UUID, UUID, UUID) OWNER TO postgres;
ALTER FUNCTION lead_on_new_conversation() OWNER TO postgres;
ALTER FUNCTION lead_on_form_submission() OWNER TO postgres;
ALTER FUNCTION lead_owner_follows_chat() OWNER TO postgres;
ALTER FUNCTION lead_stage_on_staff_reply() OWNER TO postgres;
ALTER FUNCTION run_lead_automation_sweep(UUID, TIMESTAMPTZ) OWNER TO postgres;

REVOKE ALL ON FUNCTION lead_pipeline_id(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION ensure_lead_for_contact(UUID, UUID, UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION lead_on_new_conversation() FROM PUBLIC;
REVOKE ALL ON FUNCTION lead_on_form_submission() FROM PUBLIC;
REVOKE ALL ON FUNCTION lead_owner_follows_chat() FROM PUBLIC;
REVOKE ALL ON FUNCTION lead_stage_on_staff_reply() FROM PUBLIC;
REVOKE ALL ON FUNCTION run_lead_automation_sweep(UUID, TIMESTAMPTZ) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION run_lead_automation_sweep(UUID, TIMESTAMPTZ) TO service_role';
  END IF;
END $$;
