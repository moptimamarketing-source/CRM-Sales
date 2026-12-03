-- ============================================================
-- 054_openkuasa_broadcasts_and_automations — email broadcasts and
-- "when this happens, do that" automations, copied from OpenKuasa
--
-- Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa) at
-- 316dd985fb6f4c0f377722c09985c3df4ff35434, licensed under AGPL-3.0-only
-- (see LICENSE and NOTICE):
--   supabase/migrations/20261105090000_kasturi_broadcasts.sql
--   supabase/migrations/20261106093000_kasturi_broadcast_email.sql
--   supabase/migrations/20261109090000_kasturi_broadcast_resume.sql
--   supabase/migrations/20261110090000_kasturi_automations.sql
-- The comments of those files explain each rule and are kept below in
-- short. Modified for PTMO CRM on 2026-11-16 (plan:
-- the original pilot plan (not included in this copy)):
--   * Every table is prefixed `ok_`. CRM already has `broadcasts`,
--     `broadcast_recipients` and `automations` (WhatsApp, CRM's own
--     engine); none of them is touched.
--   * org_id -> account_id; orgs -> accounts; private.is_org_member ->
--     is_account_member (017); writer -> 'agent'; admin -> 'admin'.
--     private.current_org(uid) -> the caller's profiles.account_id.
--   * CRM has no second-factor flag (private.mfa_ok) and no activity_log;
--     those checks and log lines are left out.
--   * Contacts: crm_contacts -> contacts, status -> lead_status (052),
--     tags -> contact_tags/tags (CRM keeps tags in a join, not an array).
--     Follow-ups go to contact_follow_ups (052) instead of crm_activities.
--   * Deals: crm_deals -> deals; a stage is the account's through its
--     pipeline (pipeline_stages has no account_id).
--   * form_submitted: CRM has no lead forms yet. The trigger type and
--     ok_automations.trigger_form_id are kept so the copied screen and
--     data work unchanged; the submission trigger is added with Lead
--     Forms (Batch 2). Until then it matches nothing.
--   * Helpers OpenKuasa keeps in schema `private` live in `public` with
--     an `ok_` prefix and no grants to anon/authenticated.
--
-- WHAT THIS MIGRATION MAY NOT TOUCH: nothing references 042, 043, 044 or
-- 048. Depends on accounts, profiles, contacts, tags, contact_tags,
-- deals, pipelines, pipeline_stages (001, 002, 017), lead_status and
-- contact_follow_ups (052). Additive; reversible (bottom).
-- ============================================================

-- ------------------------------------------------------------
-- 0. Helpers
-- ------------------------------------------------------------

-- The account the caller works in (one account per user in CRM).
CREATE OR REPLACE FUNCTION public.ok_current_account(p_uid UUID)
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.account_id FROM public.profiles p WHERE p.user_id = p_uid;
$$;
REVOKE ALL ON FUNCTION public.ok_current_account(UUID) FROM PUBLIC, anon, authenticated;

-- One spelling of an address (OpenKuasa private.crm_email_key).
CREATE OR REPLACE FUNCTION public.ok_email_key(p_email TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT lower(regexp_replace(coalesce(p_email, ''), '^\s+|\s+$', '', 'g'));
$$;
REVOKE ALL ON FUNCTION public.ok_email_key(TEXT) FROM PUBLIC, anon, authenticated;

-- A contact's tag names (CRM keeps them in contact_tags).
CREATE OR REPLACE FUNCTION public.ok_contact_tags(p_contact UUID)
RETURNS TEXT[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(array_agg(t.name ORDER BY t.name), '{}')
    FROM public.contact_tags ct JOIN public.tags t ON t.id = ct.tag_id
   WHERE ct.contact_id = p_contact;
$$;
REVOKE ALL ON FUNCTION public.ok_contact_tags(UUID) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 1. Broadcasts: the message and who it is for
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ok_broadcasts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  subject TEXT NOT NULL CHECK (char_length(btrim(subject)) BETWEEN 1 AND 200),
  body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 10000),
  audience_statuses TEXT[] NOT NULL DEFAULT '{}'
    CHECK (audience_statuses <@ ARRAY['lead','contacted','qualified','customer']::TEXT[]),
  audience_tags TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(audience_tags) <= 20),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sending', 'sent')),
  revision INT NOT NULL DEFAULT 1,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  sent_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  sending_started_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  sent_count INT NOT NULL DEFAULT 0 CHECK (sent_count >= 0),
  failed_count INT NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  sent_origin TEXT,
  sent_from_email TEXT,
  sent_from_name TEXT,
  sent_org_name TEXT,
  sent_key_stamp TIMESTAMPTZ,
  resumed_at TIMESTAMPTZ,
  resumed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.ok_broadcasts ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS ok_broadcasts_account_created_idx ON public.ok_broadcasts (account_id, created_at DESC);

DROP POLICY IF EXISTS ok_broadcasts_select ON public.ok_broadcasts;
DROP POLICY IF EXISTS ok_broadcasts_insert ON public.ok_broadcasts;
DROP POLICY IF EXISTS ok_broadcasts_update ON public.ok_broadcasts;
DROP POLICY IF EXISTS ok_broadcasts_delete ON public.ok_broadcasts;
CREATE POLICY ok_broadcasts_select ON public.ok_broadcasts
  FOR SELECT TO authenticated USING (is_account_member(account_id));
CREATE POLICY ok_broadcasts_insert ON public.ok_broadcasts
  FOR INSERT TO authenticated
  WITH CHECK (is_account_member(account_id, 'agent') AND (created_by IS NULL OR created_by = (SELECT auth.uid())));
-- Only a draft can be edited or deleted.
CREATE POLICY ok_broadcasts_update ON public.ok_broadcasts
  FOR UPDATE TO authenticated
  USING (is_account_member(account_id, 'agent') AND status = 'draft')
  WITH CHECK (is_account_member(account_id, 'agent') AND status = 'draft');
CREATE POLICY ok_broadcasts_delete ON public.ok_broadcasts
  FOR DELETE TO authenticated USING (is_account_member(account_id, 'agent') AND status = 'draft');

REVOKE ALL ON public.ok_broadcasts FROM anon, authenticated;
GRANT SELECT, DELETE ON public.ok_broadcasts TO authenticated;
GRANT INSERT (account_id, name, subject, body, audience_statuses, audience_tags, created_by)
  ON public.ok_broadcasts TO authenticated;
GRANT UPDATE (name, subject, body, audience_statuses, audience_tags, updated_at)
  ON public.ok_broadcasts TO authenticated;
GRANT SELECT ON public.ok_broadcasts TO service_role;

CREATE OR REPLACE FUNCTION public.ok_broadcasts_bump_revision()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF (NEW.subject, NEW.body, NEW.audience_statuses, NEW.audience_tags)
     IS DISTINCT FROM (OLD.subject, OLD.body, OLD.audience_statuses, OLD.audience_tags) THEN
    NEW.revision := OLD.revision + 1;
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.ok_broadcasts_bump_revision() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS ok_broadcasts_bump_revision ON public.ok_broadcasts;
CREATE TRIGGER ok_broadcasts_bump_revision
  BEFORE UPDATE ON public.ok_broadcasts
  FOR EACH ROW EXECUTE FUNCTION public.ok_broadcasts_bump_revision();

-- ------------------------------------------------------------
-- 2. The account's email key (sealed by the server) and opt-outs
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ok_email_keys (
  account_id UUID PRIMARY KEY REFERENCES public.accounts(id) ON DELETE CASCADE,
  ciphertext TEXT NOT NULL CHECK (ciphertext LIKE 'v2.%'),
  key_hint TEXT NOT NULL,
  sender_email TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.ok_email_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ok_email_keys FROM anon, authenticated;
GRANT SELECT ON public.ok_email_keys TO service_role;

CREATE OR REPLACE FUNCTION public.ok_set_email_key(
  p_account UUID, p_actor UUID, p_ciphertext TEXT, p_hint TEXT, p_sender_email TEXT, p_sender_name TEXT
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF coalesce((SELECT auth.role()), '') <> 'service_role' THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  IF p_account IS NULL OR p_actor IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE p.account_id = p_account AND p.user_id = p_actor AND p.account_role IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  IF (p_ciphertext ~ '^v2\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]+$') IS NOT TRUE
     OR length(p_ciphertext) > 2000
     OR (p_hint ~ '^re_…[A-Za-z0-9_-]{4}$') IS NOT TRUE THEN
    RAISE EXCEPTION 'invalid key';
  END IF;
  IF (p_sender_email ~ '^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$') IS NOT TRUE
     OR length(p_sender_email) > 254
     OR p_sender_name IS NULL
     OR length(btrim(p_sender_name)) NOT BETWEEN 1 AND 80
     OR p_sender_name ~ '[<>"\r\n]' THEN
    RAISE EXCEPTION 'invalid sender';
  END IF;
  INSERT INTO public.ok_email_keys (account_id, ciphertext, key_hint, sender_email, sender_name, updated_by, updated_at)
  VALUES (p_account, p_ciphertext, p_hint, lower(p_sender_email), btrim(p_sender_name), p_actor, now())
  ON CONFLICT (account_id) DO UPDATE
    SET ciphertext = excluded.ciphertext, key_hint = excluded.key_hint,
        sender_email = excluded.sender_email, sender_name = excluded.sender_name,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at;
END; $$;

CREATE OR REPLACE FUNCTION public.ok_clear_email_key()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  acc UUID := public.ok_current_account((SELECT auth.uid()));
BEGIN
  IF acc IS NULL OR NOT public.is_account_member(acc, 'admin') THEN RAISE EXCEPTION 'not allowed'; END IF;
  DELETE FROM public.ok_email_keys WHERE account_id = acc;
END; $$;

CREATE OR REPLACE FUNCTION public.ok_email_key_status()
RETURNS TABLE (key_hint TEXT, sender_email TEXT, sender_name TEXT, updated_at TIMESTAMPTZ)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = '' AS $$
  SELECT k.key_hint, k.sender_email, k.sender_name, k.updated_at
    FROM public.ok_email_keys k
   WHERE k.account_id = public.ok_current_account((SELECT auth.uid()));
$$;

REVOKE ALL ON FUNCTION public.ok_set_email_key(UUID, UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ok_clear_email_key() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ok_email_key_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ok_set_email_key(UUID, UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.ok_clear_email_key() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ok_email_key_status() TO authenticated;

CREATE TABLE IF NOT EXISTS public.ok_email_opt_outs (
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  email TEXT NOT NULL CHECK (email = lower(email) AND email !~ '\s' AND char_length(email) BETWEEN 3 AND 254),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, email)
);
ALTER TABLE public.ok_email_opt_outs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ok_email_opt_outs_select ON public.ok_email_opt_outs;
CREATE POLICY ok_email_opt_outs_select ON public.ok_email_opt_outs
  FOR SELECT TO authenticated USING (is_account_member(account_id));
REVOKE ALL ON public.ok_email_opt_outs FROM anon, authenticated;
GRANT SELECT ON public.ok_email_opt_outs TO authenticated;

-- ------------------------------------------------------------
-- 3. Who a send went to
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ok_broadcast_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  broadcast_id UUID NOT NULL REFERENCES public.ok_broadcasts(id) ON DELETE CASCADE,
  -- Kept when the contact is later deleted: the send still happened.
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  provider_id TEXT,
  error TEXT CHECK (error IS NULL OR char_length(error) <= 200),
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (broadcast_id, email)
);
ALTER TABLE public.ok_broadcast_recipients ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS ok_broadcast_recipients_account_idx ON public.ok_broadcast_recipients (account_id);
CREATE INDEX IF NOT EXISTS ok_broadcast_recipients_contact_idx ON public.ok_broadcast_recipients (contact_id);
DROP POLICY IF EXISTS ok_broadcast_recipients_select ON public.ok_broadcast_recipients;
CREATE POLICY ok_broadcast_recipients_select ON public.ok_broadcast_recipients
  FOR SELECT TO authenticated USING (is_account_member(account_id));
REVOKE ALL ON public.ok_broadcast_recipients FROM anon, authenticated;
GRANT SELECT ON public.ok_broadcast_recipients TO authenticated;
GRANT SELECT ON public.ok_broadcast_recipients TO service_role;
GRANT UPDATE (status, provider_id, error, sent_at) ON public.ok_broadcast_recipients TO service_role;

-- A recipient the provider took stays taken.
CREATE OR REPLACE FUNCTION public.ok_broadcast_recipients_keep_sent()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.status = 'sent' AND NEW.status <> 'sent' THEN RETURN OLD; END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.ok_broadcast_recipients_keep_sent() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS ok_broadcast_recipients_keep_sent ON public.ok_broadcast_recipients;
CREATE TRIGGER ok_broadcast_recipients_keep_sent
  BEFORE UPDATE ON public.ok_broadcast_recipients
  FOR EACH ROW EXECUTE FUNCTION public.ok_broadcast_recipients_keep_sent();

-- Starts a send once and decides who it goes to (see OpenKuasa for the
-- full reasoning). Outcomes: claimed, bad_origin, not_found, not_allowed,
-- not_draft, changed, settings_changed, nobody, too_many.
CREATE OR REPLACE FUNCTION public.ok_begin_broadcast_send(
  p_broadcast UUID, p_revision INT, p_account UUID, p_origin TEXT, p_key_stamp TIMESTAMPTZ
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  uid UUID := (SELECT auth.uid());
  b public.ok_broadcasts%ROWTYPE;
  k public.ok_email_keys%ROWTYPE;
  v_org_name TEXT;
  v_contacts UUID[];
  v_emails TEXT[];
  v_count INT;
  v_recipients JSONB;
BEGIN
  IF uid IS NULL THEN RETURN jsonb_build_object('outcome', 'not_allowed'); END IF;
  IF p_origin IS NULL OR char_length(p_origin) > 200
     OR (p_origin ~ '^https?://[A-Za-z0-9.-]+(:[0-9]+)?$') IS NOT TRUE THEN
    RETURN jsonb_build_object('outcome', 'bad_origin');
  END IF;

  SELECT * INTO b FROM public.ok_broadcasts WHERE id = p_broadcast FOR UPDATE;
  IF NOT FOUND OR b.account_id IS DISTINCT FROM p_account OR NOT public.is_account_member(b.account_id) THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;
  IF NOT public.is_account_member(b.account_id, 'admin') THEN RETURN jsonb_build_object('outcome', 'not_allowed'); END IF;
  IF b.status <> 'draft' THEN RETURN jsonb_build_object('outcome', 'not_draft'); END IF;
  IF b.revision IS DISTINCT FROM p_revision THEN RETURN jsonb_build_object('outcome', 'changed'); END IF;

  SELECT * INTO k FROM public.ok_email_keys WHERE account_id = b.account_id;
  IF NOT FOUND OR p_key_stamp IS NULL OR k.updated_at IS DISTINCT FROM p_key_stamp THEN
    RETURN jsonb_build_object('outcome', 'settings_changed');
  END IF;
  SELECT a.name INTO v_org_name FROM public.accounts a WHERE a.id = b.account_id;

  SELECT coalesce(array_agg(x.contact_id ORDER BY x.email), '{}'),
         coalesce(array_agg(x.email ORDER BY x.email), '{}')
    INTO v_contacts, v_emails
    FROM (
      SELECT DISTINCT ON (c.email_key) c.id AS contact_id, c.email_key AS email
        FROM (
          SELECT ct.id, ct.lead_status AS status, ct.created_at, public.ok_email_key(ct.email) AS email_key
            FROM public.contacts ct
           WHERE ct.account_id = b.account_id
        ) c
       WHERE c.status <> 'archived'
         AND c.email_key ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
         AND char_length(c.email_key) <= 254
         AND (cardinality(b.audience_statuses) = 0 OR c.status = ANY (b.audience_statuses))
         AND (cardinality(b.audience_tags) = 0 OR EXISTS (
               SELECT 1 FROM public.contact_tags l JOIN public.tags t ON t.id = l.tag_id
                WHERE l.contact_id = c.id
                  AND lower(t.name) IN (SELECT lower(y) FROM unnest(b.audience_tags) y)
             ))
         AND NOT EXISTS (
               SELECT 1 FROM public.ok_email_opt_outs o
                WHERE o.account_id = b.account_id AND o.email = c.email_key
             )
       ORDER BY c.email_key, c.created_at, c.id
    ) x;

  v_count := cardinality(v_emails);
  IF v_count = 0 THEN RETURN jsonb_build_object('outcome', 'nobody'); END IF;
  IF v_count > 500 THEN RETURN jsonb_build_object('outcome', 'too_many', 'count', v_count); END IF;

  UPDATE public.ok_broadcasts
     SET status = 'sending', sent_by = uid, sending_started_at = now(),
         sent_origin = p_origin, sent_from_email = k.sender_email, sent_from_name = k.sender_name,
         sent_org_name = v_org_name, sent_key_stamp = k.updated_at
   WHERE id = b.id;

  WITH ins AS (
    INSERT INTO public.ok_broadcast_recipients (account_id, broadcast_id, contact_id, email)
    SELECT b.account_id, b.id, a.contact_id, a.email
      FROM unnest(v_contacts, v_emails) AS a(contact_id, email)
    RETURNING id, email
  )
  SELECT jsonb_agg(jsonb_build_object('id', ins.id, 'email', ins.email) ORDER BY ins.email)
    INTO v_recipients FROM ins;

  RETURN jsonb_build_object(
    'outcome', 'claimed', 'subject', b.subject, 'body', b.body, 'origin', p_origin,
    'sender_email', k.sender_email, 'sender_name', k.sender_name, 'org_name', v_org_name,
    'recipients', v_recipients
  );
END $$;

CREATE OR REPLACE FUNCTION public.ok_finish_broadcast_send(p_broadcast UUID)
RETURNS TABLE (sent INT, failed INT)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.ok_broadcasts b
     SET status = 'sent',
         sent_at = coalesce(b.sent_at, now()),
         sent_count = (SELECT count(*) FROM public.ok_broadcast_recipients r
                        WHERE r.broadcast_id = b.id AND r.status = 'sent'),
         failed_count = (SELECT count(*) FROM public.ok_broadcast_recipients r
                          WHERE r.broadcast_id = b.id AND r.status <> 'sent')
   WHERE b.id = p_broadcast AND b.status IN ('sending', 'sent')
  RETURNING b.sent_count, b.failed_count;
$$;

-- A second attempt (outcomes: resumed, closed, not_found, not_allowed,
-- not_started, nothing_to_retry, in_progress, settings_changed, too_old).
CREATE OR REPLACE FUNCTION public.ok_resume_broadcast_send(p_broadcast UUID, p_account UUID, p_key_stamp TIMESTAMPTZ)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  uid UUID := (SELECT auth.uid());
  b public.ok_broadcasts%ROWTYPE;
  v_key_stamp TIMESTAMPTZ;
  v_unsent INT;
  v_recipients JSONB;
  v_sent INT;
  v_failed INT;
BEGIN
  IF uid IS NULL THEN RETURN jsonb_build_object('outcome', 'not_allowed'); END IF;
  SELECT * INTO b FROM public.ok_broadcasts WHERE id = p_broadcast FOR UPDATE;
  IF NOT FOUND OR b.account_id IS DISTINCT FROM p_account OR NOT public.is_account_member(b.account_id) THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;
  IF NOT public.is_account_member(b.account_id, 'admin') THEN RETURN jsonb_build_object('outcome', 'not_allowed'); END IF;
  IF b.status = 'draft' OR b.sending_started_at IS NULL THEN RETURN jsonb_build_object('outcome', 'not_started'); END IF;

  SELECT count(*) INTO v_unsent FROM public.ok_broadcast_recipients r
   WHERE r.broadcast_id = b.id AND r.status <> 'sent';
  IF b.status = 'sent' AND v_unsent = 0 THEN RETURN jsonb_build_object('outcome', 'nothing_to_retry'); END IF;

  IF b.status = 'sending'
     AND greatest(b.sending_started_at, coalesce(b.resumed_at, b.sending_started_at)) > now() - interval '5 minutes' THEN
    RETURN jsonb_build_object('outcome', 'in_progress');
  END IF;

  IF v_unsent = 0 OR b.sending_started_at < now() - interval '23 hours' THEN
    IF b.status = 'sending' THEN
      SELECT f.sent, f.failed INTO v_sent, v_failed FROM public.ok_finish_broadcast_send(b.id) f;
    END IF;
    RETURN jsonb_build_object('outcome', CASE WHEN v_unsent = 0 THEN 'closed' ELSE 'too_old' END,
                              'sent', v_sent, 'failed', v_failed);
  END IF;

  SELECT k.updated_at INTO v_key_stamp FROM public.ok_email_keys k WHERE k.account_id = b.account_id;
  IF b.sent_key_stamp IS NULL OR b.sent_origin IS NULL OR b.sent_from_email IS NULL
     OR b.sent_from_name IS NULL OR b.sent_org_name IS NULL
     OR v_key_stamp IS NULL OR p_key_stamp IS NULL
     OR v_key_stamp IS DISTINCT FROM b.sent_key_stamp
     OR p_key_stamp IS DISTINCT FROM b.sent_key_stamp THEN
    RETURN jsonb_build_object('outcome', 'settings_changed');
  END IF;

  UPDATE public.ok_broadcasts SET status = 'sending', resumed_at = now(), resumed_by = uid WHERE id = b.id;

  SELECT jsonb_agg(jsonb_build_object(
           'id', r.id, 'email', r.email, 'status', r.status,
           'opted_out', EXISTS (SELECT 1 FROM public.ok_email_opt_outs o
                                 WHERE o.account_id = r.account_id AND o.email = r.email)
         ) ORDER BY r.email)
    INTO v_recipients
    FROM public.ok_broadcast_recipients r WHERE r.broadcast_id = b.id;

  RETURN jsonb_build_object(
    'outcome', 'resumed', 'subject', b.subject, 'body', b.body, 'origin', b.sent_origin,
    'sender_email', b.sent_from_email, 'sender_name', b.sent_from_name, 'org_name', b.sent_org_name,
    'recipients', coalesce(v_recipients, '[]'::jsonb)
  );
END $$;

REVOKE ALL ON FUNCTION public.ok_begin_broadcast_send(UUID, INT, UUID, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ok_finish_broadcast_send(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ok_resume_broadcast_send(UUID, UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ok_begin_broadcast_send(UUID, INT, UUID, TEXT, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ok_resume_broadcast_send(UUID, UUID, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ok_finish_broadcast_send(UUID) TO service_role;

-- Unsubscribing: the link names the recipient row it came from; the
-- server checks the link's signature before calling these.
CREATE OR REPLACE FUNCTION public.ok_email_unsubscribe_target(p_recipient_id UUID)
RETURNS TABLE (org_name TEXT, already BOOLEAN)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = '' AS $$
  SELECT a.name,
         EXISTS (SELECT 1 FROM public.ok_email_opt_outs x WHERE x.account_id = r.account_id AND x.email = r.email)
    FROM public.ok_broadcast_recipients r
    JOIN public.accounts a ON a.id = r.account_id
   WHERE r.id = p_recipient_id;
$$;

CREATE OR REPLACE FUNCTION public.ok_email_unsubscribe(p_recipient_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_account UUID;
  v_email TEXT;
BEGIN
  SELECT r.account_id, r.email INTO v_account, v_email FROM public.ok_broadcast_recipients r WHERE r.id = p_recipient_id;
  IF v_account IS NULL THEN RETURN FALSE; END IF;
  INSERT INTO public.ok_email_opt_outs (account_id, email) VALUES (v_account, v_email)
  ON CONFLICT (account_id, email) DO NOTHING;
  RETURN TRUE;
END $$;

REVOKE ALL ON FUNCTION public.ok_email_unsubscribe_target(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ok_email_unsubscribe(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ok_email_unsubscribe_target(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.ok_email_unsubscribe(UUID) TO service_role;

-- ------------------------------------------------------------
-- 4. Automations: one trigger, one action
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ok_automations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('contact_created', 'form_submitted', 'deal_stage', 'deal_won', 'deal_lost')),
  trigger_stage_id UUID REFERENCES public.pipeline_stages(id) ON DELETE SET NULL,
  -- No forms table yet (Lead Forms, Batch 2 adds the reference).
  trigger_form_id UUID,
  trigger_any_form BOOLEAN NOT NULL DEFAULT false,
  action_type TEXT NOT NULL CHECK (action_type IN ('add_follow_up', 'add_tag', 'set_status')),
  action_title TEXT CHECK (action_title IS NULL OR char_length(btrim(action_title)) BETWEEN 1 AND 200),
  action_due_days INT CHECK (action_due_days IS NULL OR action_due_days BETWEEN 0 AND 365),
  action_tag TEXT CHECK (
    action_tag IS NULL
    OR (char_length(action_tag) BETWEEN 1 AND 30 AND action_tag = btrim(action_tag)
        AND action_tag !~ ',' AND action_tag !~ '\s\s')
  ),
  action_status TEXT CHECK (action_status IS NULL OR action_status IN ('lead', 'contacted', 'qualified', 'customer')),
  enabled BOOLEAN NOT NULL DEFAULT true,
  paused_reason TEXT,
  resumed_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (action_type <> 'add_follow_up' OR action_title IS NOT NULL),
  CHECK (action_type <> 'add_tag' OR action_tag IS NOT NULL),
  CHECK (action_type <> 'set_status' OR action_status IS NOT NULL)
);
ALTER TABLE public.ok_automations ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS ok_automations_account_created_idx ON public.ok_automations (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ok_automations_account_trigger_idx ON public.ok_automations (account_id, trigger_type) WHERE enabled;
CREATE INDEX IF NOT EXISTS ok_automations_stage_idx ON public.ok_automations (trigger_stage_id);

-- A stage named by an automation must be the account's own (through its pipeline).
CREATE OR REPLACE FUNCTION public.ok_stage_of_account(p_stage UUID, p_account UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.pipeline_stages s JOIN public.pipelines p ON p.id = s.pipeline_id
     WHERE s.id = p_stage AND p.account_id = p_account
  );
$$;
REVOKE ALL ON FUNCTION public.ok_stage_of_account(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ok_stage_of_account(UUID, UUID) TO authenticated;

DROP POLICY IF EXISTS ok_automations_select ON public.ok_automations;
DROP POLICY IF EXISTS ok_automations_insert ON public.ok_automations;
DROP POLICY IF EXISTS ok_automations_update ON public.ok_automations;
DROP POLICY IF EXISTS ok_automations_delete ON public.ok_automations;
CREATE POLICY ok_automations_select ON public.ok_automations
  FOR SELECT TO authenticated USING (is_account_member(account_id));
CREATE POLICY ok_automations_insert ON public.ok_automations
  FOR INSERT TO authenticated
  WITH CHECK (
    is_account_member(account_id, 'agent')
    AND (created_by IS NULL OR created_by = (SELECT auth.uid()))
    AND (trigger_stage_id IS NULL OR public.ok_stage_of_account(trigger_stage_id, account_id))
  );
CREATE POLICY ok_automations_update ON public.ok_automations
  FOR UPDATE TO authenticated
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (
    is_account_member(account_id, 'agent')
    AND (trigger_stage_id IS NULL OR public.ok_stage_of_account(trigger_stage_id, account_id))
  );
CREATE POLICY ok_automations_delete ON public.ok_automations
  FOR DELETE TO authenticated USING (is_account_member(account_id, 'agent'));

REVOKE ALL ON public.ok_automations FROM anon, authenticated;
GRANT SELECT, DELETE ON public.ok_automations TO authenticated;
GRANT INSERT (account_id, name, trigger_type, trigger_stage_id, trigger_form_id, trigger_any_form,
              action_type, action_title, action_due_days, action_tag, action_status, enabled, created_by)
  ON public.ok_automations TO authenticated;
GRANT UPDATE (name, trigger_type, trigger_stage_id, trigger_form_id, trigger_any_form,
              action_type, action_title, action_due_days, action_tag, action_status, enabled, updated_at)
  ON public.ok_automations TO authenticated;

CREATE OR REPLACE FUNCTION public.ok_automations_guard()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.enabled AND (TG_OP = 'INSERT' OR NOT OLD.enabled) THEN
    IF (SELECT count(*) FROM public.ok_automations x
         WHERE x.account_id = NEW.account_id AND x.enabled AND x.id <> NEW.id) >= 50 THEN
      RAISE EXCEPTION 'a workspace can have at most 50 automations switched on' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'UPDATE' THEN
      NEW.paused_reason := NULL;
      NEW.resumed_at := now();
    END IF;
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.ok_automations_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS ok_automations_guard ON public.ok_automations;
CREATE TRIGGER ok_automations_guard
  BEFORE INSERT OR UPDATE ON public.ok_automations
  FOR EACH ROW EXECUTE FUNCTION public.ok_automations_guard();

CREATE TABLE IF NOT EXISTS public.ok_automation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  automation_id UUID NOT NULL REFERENCES public.ok_automations(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  deal_id UUID REFERENCES public.deals(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('done', 'skipped', 'failed')),
  detail TEXT CHECK (detail IS NULL OR char_length(detail) <= 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.ok_automation_runs ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS ok_automation_runs_account_created_idx ON public.ok_automation_runs (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ok_automation_runs_automation_created_idx ON public.ok_automation_runs (automation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ok_automation_runs_contact_idx ON public.ok_automation_runs (contact_id);
CREATE INDEX IF NOT EXISTS ok_automation_runs_deal_idx ON public.ok_automation_runs (deal_id);
DROP POLICY IF EXISTS ok_automation_runs_select ON public.ok_automation_runs;
CREATE POLICY ok_automation_runs_select ON public.ok_automation_runs
  FOR SELECT TO authenticated USING (is_account_member(account_id));
REVOKE ALL ON public.ok_automation_runs FROM anon, authenticated;
GRANT SELECT ON public.ok_automation_runs TO authenticated;

CREATE OR REPLACE VIEW public.ok_automation_totals WITH (security_invoker = true) AS
SELECT a.*, coalesce(t.runs_count, 0)::INT AS runs_count, t.last_run_at
  FROM public.ok_automations a
  LEFT JOIN LATERAL (
    SELECT count(*) AS runs_count, max(r.created_at) AS last_run_at
      FROM public.ok_automation_runs r WHERE r.automation_id = a.id
  ) t ON TRUE;
REVOKE ALL ON public.ok_automation_totals FROM anon, authenticated;
GRANT SELECT ON public.ok_automation_totals TO authenticated;

-- The engine (OpenKuasa private.crm_run_automations). Never blocks the
-- event, cannot loop (no action is a trigger), switches itself off after
-- 1,000 runs a day, waits at most a second for a lock.
CREATE OR REPLACE FUNCTION public.ok_run_automations(
  p_account UUID, p_trigger TEXT, p_contact UUID, p_deal UUID, p_stage UUID, p_form UUID
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '1s' AS $$
DECLARE
  a public.ok_automations%ROWTYPE;
  v_today INT;
  v_status TEXT;
  v_detail TEXT;
  v_current TEXT;
  v_created TIMESTAMPTZ;
  v_existing BOOLEAN;
  v_tag UUID;
  v_tag_user UUID;
BEGIN
  IF p_account IS NULL OR p_contact IS NULL THEN RETURN; END IF;

  FOR a IN
    SELECT * FROM public.ok_automations x
     WHERE x.account_id = p_account AND x.enabled AND x.trigger_type = p_trigger
       AND (p_trigger <> 'deal_stage' OR x.trigger_stage_id = p_stage)
       AND (p_trigger <> 'form_submitted' OR x.trigger_any_form OR x.trigger_form_id = p_form)
     ORDER BY x.created_at, x.id
  LOOP
    SELECT count(*) INTO v_today FROM public.ok_automation_runs r
     WHERE r.automation_id = a.id
       AND r.created_at >= greatest(
             date_trunc('day', now() AT TIME ZONE 'Asia/Kuala_Lumpur') AT TIME ZONE 'Asia/Kuala_Lumpur',
             coalesce(a.resumed_at, '-infinity'::TIMESTAMPTZ));
    IF v_today >= 1000 THEN
      UPDATE public.ok_automations
         SET enabled = false,
             paused_reason = 'Switched off after 1,000 runs in one day. Switch it on again when you are ready.'
       WHERE id = a.id;
      CONTINUE;
    END IF;

    v_status := 'done';
    v_detail := NULL;
    BEGIN
      SELECT c.lead_status, c.created_at INTO v_current, v_created
        FROM public.contacts c
       WHERE c.id = p_contact AND c.account_id = p_account
         FOR NO KEY UPDATE;

      v_existing := p_trigger = 'form_submitted' AND v_created IS DISTINCT FROM now();

      IF v_current IS NULL THEN
        v_status := 'skipped';
        v_detail := 'The contact no longer exists.';
      ELSIF v_current = 'archived' THEN
        v_status := 'skipped';
        v_detail := 'The contact is archived, so it was left alone.';
      ELSIF a.action_type = 'add_follow_up' THEN
        INSERT INTO public.contact_follow_ups (account_id, contact_id, title, due_at, created_by)
        VALUES (
          p_account, p_contact, btrim(a.action_title),
          CASE WHEN a.action_due_days IS NULL THEN NULL
               ELSE (((now() AT TIME ZONE 'Asia/Kuala_Lumpur')::DATE + a.action_due_days)::TIMESTAMP AT TIME ZONE 'UTC')
          END,
          a.created_by
        );
      ELSIF v_existing THEN
        v_status := 'skipped';
        v_detail := 'This address was already a contact. A public form may not change an existing contact.';
      ELSIF a.action_type = 'add_tag' THEN
        SELECT t.id INTO v_tag FROM public.tags t
         WHERE t.account_id = p_account AND lower(t.name) = lower(a.action_tag)
         ORDER BY t.created_at LIMIT 1;
        IF v_tag IS NOT NULL AND EXISTS (
             SELECT 1 FROM public.contact_tags l WHERE l.contact_id = p_contact AND l.tag_id = v_tag) THEN
          v_status := 'skipped';
          v_detail := 'The contact already has this tag.';
        ELSIF cardinality(public.ok_contact_tags(p_contact)) >= 10 THEN
          v_status := 'failed';
          v_detail := 'The contact already has 10 tags, which is the most a contact can have.';
        ELSE
          IF v_tag IS NULL THEN
            -- CRM tags record who made them: the automation's maker, else the account's owner.
            v_tag_user := coalesce(a.created_by, (
              SELECT p.user_id FROM public.profiles p
               WHERE p.account_id = p_account AND p.account_role = 'owner'
               ORDER BY p.created_at LIMIT 1));
            INSERT INTO public.tags (user_id, account_id, name) VALUES (v_tag_user, p_account, a.action_tag)
            RETURNING id INTO v_tag;
          END IF;
          INSERT INTO public.contact_tags (contact_id, tag_id) VALUES (p_contact, v_tag)
          ON CONFLICT (contact_id, tag_id) DO NOTHING;
        END IF;
      ELSIF a.action_type = 'set_status' THEN
        IF v_current = a.action_status THEN
          v_status := 'skipped';
          v_detail := 'The contact already has this status.';
        ELSE
          UPDATE public.contacts SET lead_status = a.action_status, updated_at = now()
           WHERE id = p_contact AND account_id = p_account;
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE LOG 'ok automations: an action failed (%)', SQLSTATE;
      v_status := 'failed';
      v_detail := CASE WHEN SQLSTATE = '55P03'
                       THEN 'The contact was being changed by something else at that moment.'
                       ELSE 'The action could not be carried out.' END;
    END;

    INSERT INTO public.ok_automation_runs (account_id, automation_id, contact_id, deal_id, status, detail)
    VALUES (p_account, a.id, p_contact, p_deal, v_status, v_detail);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.ok_run_automations(UUID, TEXT, UUID, UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ok_automations_on_contact()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  BEGIN
    PERFORM public.ok_run_automations(NEW.account_id, 'contact_created', NEW.id, NULL, NULL, NULL);
  EXCEPTION WHEN OTHERS THEN
    RAISE LOG 'ok automations: the engine failed on a new contact (%)', SQLSTATE;
  END;
  RETURN NULL;
END; $$;

CREATE OR REPLACE FUNCTION public.ok_automations_on_deal()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_arrived BOOLEAN;
  v_won BOOLEAN;
  v_lost BOOLEAN;
BEGIN
  BEGIN
    IF TG_OP = 'INSERT' THEN
      v_arrived := TRUE;
      v_won := NEW.status = 'won';
      v_lost := NEW.status = 'lost';
    ELSE
      v_arrived := NEW.stage_id IS DISTINCT FROM OLD.stage_id;
      v_won := NEW.status = 'won' AND OLD.status IS DISTINCT FROM 'won';
      v_lost := NEW.status = 'lost' AND OLD.status IS DISTINCT FROM 'lost';
    END IF;
    IF v_arrived THEN
      PERFORM public.ok_run_automations(NEW.account_id, 'deal_stage', NEW.contact_id, NEW.id, NEW.stage_id, NULL);
    END IF;
    IF v_won THEN
      PERFORM public.ok_run_automations(NEW.account_id, 'deal_won', NEW.contact_id, NEW.id, NULL, NULL);
    END IF;
    IF v_lost THEN
      PERFORM public.ok_run_automations(NEW.account_id, 'deal_lost', NEW.contact_id, NEW.id, NULL, NULL);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE LOG 'ok automations: the engine failed on a deal (%)', SQLSTATE;
  END;
  RETURN NULL;
END; $$;

REVOKE ALL ON FUNCTION public.ok_automations_on_contact() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ok_automations_on_deal() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS ok_automations_on_contact ON public.contacts;
CREATE TRIGGER ok_automations_on_contact
  AFTER INSERT ON public.contacts
  FOR EACH ROW EXECUTE FUNCTION public.ok_automations_on_contact();

DROP TRIGGER IF EXISTS ok_automations_on_deal ON public.deals;
CREATE TRIGGER ok_automations_on_deal
  AFTER INSERT OR UPDATE OF stage_id, status ON public.deals
  FOR EACH ROW EXECUTE FUNCTION public.ok_automations_on_deal();

-- ------------------------------------------------------------
-- Reverse (run by hand only, in a transaction):
--   DROP TRIGGER IF EXISTS ok_automations_on_deal ON public.deals;
--   DROP TRIGGER IF EXISTS ok_automations_on_contact ON public.contacts;
--   DROP VIEW IF EXISTS public.ok_automation_totals;
--   DROP TABLE IF EXISTS public.ok_automation_runs, public.ok_automations,
--     public.ok_broadcast_recipients, public.ok_email_opt_outs,
--     public.ok_email_keys, public.ok_broadcasts;
--   DROP FUNCTION IF EXISTS public.ok_automations_on_deal(), public.ok_automations_on_contact(),
--     public.ok_run_automations(UUID, TEXT, UUID, UUID, UUID, UUID), public.ok_automations_guard(),
--     public.ok_stage_of_account(UUID, UUID), public.ok_email_unsubscribe(UUID),
--     public.ok_email_unsubscribe_target(UUID), public.ok_resume_broadcast_send(UUID, UUID, TIMESTAMPTZ),
--     public.ok_finish_broadcast_send(UUID), public.ok_begin_broadcast_send(UUID, INT, UUID, TEXT, TIMESTAMPTZ),
--     public.ok_broadcast_recipients_keep_sent(), public.ok_email_key_status(), public.ok_clear_email_key(),
--     public.ok_set_email_key(UUID, UUID, TEXT, TEXT, TEXT, TEXT), public.ok_broadcasts_bump_revision(),
--     public.ok_contact_tags(UUID), public.ok_email_key(TEXT), public.ok_current_account(UUID);
-- Dropping the tables loses every broadcast, opt-out and automation.
-- ------------------------------------------------------------
