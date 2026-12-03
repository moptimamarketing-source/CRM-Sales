-- ============================================================
-- 055_openkuasa_lead_forms_and_appointments — public lead forms, their
-- submissions, and appointments, copied from OpenKuasa (CRM pilot Batch 2)
--
-- Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa) at
-- 316dd985fb6f4c0f377722c09985c3df4ff35434, licensed under AGPL-3.0-only
-- (see LICENSE and NOTICE):
--   supabase/migrations/20261011090000_reach_foundation.sql (appointments)
--   supabase/migrations/20261011120000_reach_forms.sql
--   supabase/migrations/20261012110000_reach_form_submissions.sql
--   supabase/migrations/20261012150000_reach_appointments_writes.sql
--   supabase/migrations/20261124130000_kasturi_form_consent.sql
--   supabase/migrations/20261110090000_kasturi_automations.sql (the
--     form_submissions trigger, held back in 054)
-- Modified for PTMO CRM on 2026-11-16:
--   * Tables are prefixed `ok_` (CRM has its own unrelated tables).
--   * org_id -> account_id, is_account_member (017), writer -> 'agent'.
--     No second-factor flag, no demo-workspace exception, no seed.
--   * A submission makes or finds a CRM contact. CRM contacts need a phone
--     (contacts.phone NOT NULL, unique per account by phone_normalized), so
--     a phone is required here ('invalid_phone') — the one rule OpenKuasa
--     does not have. An existing contact is matched by email, then by
--     phone, and left exactly as it is. A new one gets tag 'lead-form'
--     through tags/contact_tags and is owned by the form's maker (else the
--     account's owner).
--   * OpenKuasa's per-workspace daily allowance (private.rate_limit_consume,
--     1,000 a day) is a count of the account's submissions in the last 24
--     hours; CRM has no shared rate-limit table.
--   * ok_automations.trigger_form_id now references ok_forms, and a form
--     named by an automation must be the account's own.
-- Depends on 001, 017, 052 (lead_status) and 054. Additive; reversible.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Lead forms
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ok_forms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT,
  slug TEXT NOT NULL CHECK (slug ~ '^[a-z0-9-]{2,60}$'),
  channel TEXT CHECK (channel IN ('whatsapp','facebook','instagram','tiktok')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused')),
  views_count INT NOT NULL DEFAULT 0,
  submissions_count INT NOT NULL DEFAULT 0,
  consent_text TEXT NOT NULL
    DEFAULT 'I agree that {workspace} may keep these details and contact me about my enquiry.'
    CHECK (char_length(regexp_replace(consent_text, '^\s+|\s+$', '', 'g')) BETWEEN 1 AND 300),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ok_forms_account_slug_key UNIQUE (account_id, slug)
);
ALTER TABLE public.ok_forms ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS ok_forms_account_created_idx ON public.ok_forms (account_id, created_at DESC);
DROP POLICY IF EXISTS ok_forms_select ON public.ok_forms;
DROP POLICY IF EXISTS ok_forms_write ON public.ok_forms;
CREATE POLICY ok_forms_select ON public.ok_forms FOR SELECT TO authenticated USING (is_account_member(account_id));
CREATE POLICY ok_forms_write ON public.ok_forms FOR ALL TO authenticated
  USING (is_account_member(account_id, 'agent')) WITH CHECK (is_account_member(account_id, 'agent'));
REVOKE ALL ON public.ok_forms FROM anon, authenticated;
GRANT SELECT ON public.ok_forms TO authenticated;
GRANT INSERT (account_id, name, category, slug, channel, status, consent_text) ON public.ok_forms TO authenticated;
GRANT UPDATE (name, category, slug, channel, status, consent_text, updated_at) ON public.ok_forms TO authenticated;
GRANT DELETE ON public.ok_forms TO authenticated;

-- ------------------------------------------------------------
-- 2. Submissions
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ok_form_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  form_id UUID NOT NULL REFERENCES public.ok_forms(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  consent_text TEXT,
  consented_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ok_form_submissions_consent_pair CHECK ((consent_text IS NULL) = (consented_at IS NULL))
);
ALTER TABLE public.ok_form_submissions ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS ok_form_submissions_account_created_idx ON public.ok_form_submissions (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ok_form_submissions_form_created_idx ON public.ok_form_submissions (form_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ok_form_submissions_contact_idx ON public.ok_form_submissions (contact_id);
DROP POLICY IF EXISTS ok_form_submissions_select ON public.ok_form_submissions;
DROP POLICY IF EXISTS ok_form_submissions_delete ON public.ok_form_submissions;
CREATE POLICY ok_form_submissions_select ON public.ok_form_submissions FOR SELECT TO authenticated
  USING (is_account_member(account_id));
CREATE POLICY ok_form_submissions_delete ON public.ok_form_submissions FOR DELETE TO authenticated
  USING (is_account_member(account_id, 'agent'));
REVOKE ALL ON public.ok_form_submissions FROM anon, authenticated;
GRANT SELECT, DELETE ON public.ok_form_submissions TO authenticated;

CREATE INDEX IF NOT EXISTS idx_contacts_account_lower_email ON public.contacts (account_id, lower(email));

-- What the public page may know about a form (no row for an unknown id).
CREATE OR REPLACE FUNCTION public.ok_get_public_form(p_form_id UUID)
RETURNS TABLE (form_name TEXT, org_name TEXT, accepting BOOLEAN, consent_text TEXT)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = '' AS $$
  SELECT
    CASE WHEN f.status = 'active' THEN f.name END,
    CASE WHEN f.status = 'active' THEN a.name END,
    f.status = 'active',
    CASE WHEN f.status = 'active' THEN replace(f.consent_text, '{workspace}', a.name) END
  FROM public.ok_forms f JOIN public.accounts a ON a.id = f.account_id
  WHERE f.id = p_form_id;
$$;

-- Counts one view of an active form; a member of its own account previewing it is not counted.
CREATE OR REPLACE FUNCTION public.ok_record_form_view(p_form_id UUID)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.ok_forms f
     SET views_count = f.views_count + 1
   WHERE f.id = p_form_id
     AND f.status = 'active'
     AND NOT EXISTS (
       SELECT 1 FROM public.profiles p
        WHERE p.account_id = f.account_id AND p.user_id = (SELECT auth.uid())
     );
$$;

-- Takes one submission. Answers: ok, not_found, closed, consent_required,
-- throttled, invalid_name, name_too_long, invalid_email, email_too_long,
-- invalid_phone, phone_too_long, message_too_long.
CREATE OR REPLACE FUNCTION public.ok_submit_public_form(
  p_form_id UUID,
  p_name TEXT,
  p_email TEXT,
  p_phone TEXT DEFAULT NULL,
  p_message TEXT DEFAULT NULL,
  p_honeypot TEXT DEFAULT NULL,
  p_consent BOOLEAN DEFAULT NULL
)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_name TEXT := btrim(coalesce(p_name, ''));
  v_email TEXT := lower(btrim(coalesce(p_email, '')));
  v_phone TEXT := btrim(coalesce(p_phone, ''));
  v_message TEXT := btrim(coalesce(p_message, ''));
  v_digits TEXT;
  v_form_id UUID;
  v_account UUID;
  v_status TEXT;
  v_maker UUID;
  v_consent_text TEXT;
  v_contact_id UUID;
  v_tag UUID;
BEGIN
  IF btrim(coalesce(p_honeypot, '')) <> '' THEN RETURN 'ok'; END IF;

  IF char_length(v_name) > 120 THEN RETURN 'name_too_long'; END IF;
  IF char_length(v_email) > 254 THEN RETURN 'email_too_long'; END IF;
  IF char_length(v_phone) > 40 THEN RETURN 'phone_too_long'; END IF;
  IF char_length(v_message) > 2000 THEN RETURN 'message_too_long'; END IF;

  v_name := btrim(regexp_replace(v_name, '\s+', ' ', 'g'));
  v_phone := btrim(regexp_replace(v_phone, '\s+', ' ', 'g'));
  v_digits := regexp_replace(v_phone, '\D', '', 'g');
  IF v_name = '' THEN RETURN 'invalid_name'; END IF;
  IF v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN RETURN 'invalid_email'; END IF;
  IF char_length(v_digits) < 7 THEN RETURN 'invalid_phone'; END IF;

  SELECT f.id, f.account_id, f.status, f.created_by, replace(f.consent_text, '{workspace}', a.name)
    INTO v_form_id, v_account, v_status, v_maker, v_consent_text
    FROM public.ok_forms f JOIN public.accounts a ON a.id = f.account_id
   WHERE f.id = p_form_id
     FOR UPDATE OF f;
  IF v_form_id IS NULL THEN RETURN 'not_found'; END IF;
  IF v_status <> 'active' THEN RETURN 'closed'; END IF;
  IF p_consent IS NOT TRUE THEN RETURN 'consent_required'; END IF;

  IF (SELECT count(*) FROM public.ok_form_submissions s
       WHERE s.form_id = v_form_id AND s.created_at > now() - interval '1 minute') >= 30 THEN
    RETURN 'throttled';
  END IF;
  IF (SELECT count(*) FROM public.ok_form_submissions s
       WHERE s.account_id = v_account AND s.created_at > now() - interval '1 day') >= 1000 THEN
    RETURN 'throttled';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_account::TEXT || ':' || v_email, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended(v_account::TEXT || ':' || v_digits, 0));

  SELECT c.id INTO v_contact_id FROM public.contacts c
   WHERE c.account_id = v_account AND lower(c.email) = v_email
   ORDER BY c.created_at ASC, c.id ASC LIMIT 1;
  IF v_contact_id IS NULL THEN
    SELECT c.id INTO v_contact_id FROM public.contacts c
     WHERE c.account_id = v_account AND c.phone_normalized = v_digits LIMIT 1;
  END IF;

  IF v_contact_id IS NULL THEN
    v_maker := coalesce(v_maker, (
      SELECT p.user_id FROM public.profiles p
       WHERE p.account_id = v_account AND p.account_role = 'owner'
       ORDER BY p.created_at LIMIT 1));
    INSERT INTO public.contacts (user_id, account_id, name, email, phone, lead_status)
    VALUES (v_maker, v_account, v_name, v_email, v_phone, 'lead')
    RETURNING id INTO v_contact_id;

    SELECT t.id INTO v_tag FROM public.tags t
     WHERE t.account_id = v_account AND lower(t.name) = 'lead-form' ORDER BY t.created_at LIMIT 1;
    IF v_tag IS NULL THEN
      INSERT INTO public.tags (user_id, account_id, name) VALUES (v_maker, v_account, 'lead-form') RETURNING id INTO v_tag;
    END IF;
    INSERT INTO public.contact_tags (contact_id, tag_id) VALUES (v_contact_id, v_tag) ON CONFLICT DO NOTHING;
  END IF;

  INSERT INTO public.ok_form_submissions (account_id, form_id, contact_id, payload, consent_text, consented_at)
  VALUES (
    v_account, v_form_id, v_contact_id,
    jsonb_build_object('name', v_name, 'email', v_email, 'phone', nullif(v_phone, ''), 'message', nullif(v_message, '')),
    v_consent_text, now()
  );
  UPDATE public.ok_forms SET submissions_count = submissions_count + 1 WHERE id = v_form_id;
  RETURN 'ok';
END $$;

REVOKE EXECUTE ON FUNCTION public.ok_get_public_form(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.ok_record_form_view(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.ok_submit_public_form(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ok_get_public_form(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ok_record_form_view(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ok_submit_public_form(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO service_role;

-- ------------------------------------------------------------
-- 3. Automations: forms (held back in 054)
-- ------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ok_automations_trigger_form_id_fkey') THEN
    ALTER TABLE public.ok_automations
      ADD CONSTRAINT ok_automations_trigger_form_id_fkey
      FOREIGN KEY (trigger_form_id) REFERENCES public.ok_forms(id) ON DELETE SET NULL;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS ok_automations_form_idx ON public.ok_automations (trigger_form_id);

CREATE OR REPLACE FUNCTION public.ok_form_of_account(p_form UUID, p_account UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.ok_forms f WHERE f.id = p_form AND f.account_id = p_account);
$$;
REVOKE ALL ON FUNCTION public.ok_form_of_account(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ok_form_of_account(UUID, UUID) TO authenticated;

DROP POLICY IF EXISTS ok_automations_insert ON public.ok_automations;
DROP POLICY IF EXISTS ok_automations_update ON public.ok_automations;
CREATE POLICY ok_automations_insert ON public.ok_automations
  FOR INSERT TO authenticated
  WITH CHECK (
    is_account_member(account_id, 'agent')
    AND (created_by IS NULL OR created_by = (SELECT auth.uid()))
    AND (trigger_stage_id IS NULL OR public.ok_stage_of_account(trigger_stage_id, account_id))
    AND (trigger_form_id IS NULL OR public.ok_form_of_account(trigger_form_id, account_id))
  );
CREATE POLICY ok_automations_update ON public.ok_automations
  FOR UPDATE TO authenticated
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (
    is_account_member(account_id, 'agent')
    AND (trigger_stage_id IS NULL OR public.ok_stage_of_account(trigger_stage_id, account_id))
    AND (trigger_form_id IS NULL OR public.ok_form_of_account(trigger_form_id, account_id))
  );

CREATE OR REPLACE FUNCTION public.ok_automations_on_submission()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  BEGIN
    PERFORM public.ok_run_automations(NEW.account_id, 'form_submitted', NEW.contact_id, NULL, NULL, NEW.form_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE LOG 'ok automations: the engine failed on a form submission (%)', SQLSTATE;
  END;
  RETURN NULL;
END; $$;
REVOKE ALL ON FUNCTION public.ok_automations_on_submission() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS ok_automations_on_submission ON public.ok_form_submissions;
CREATE TRIGGER ok_automations_on_submission
  AFTER INSERT ON public.ok_form_submissions
  FOR EACH ROW WHEN (NEW.contact_id IS NOT NULL)
  EXECUTE FUNCTION public.ok_automations_on_submission();

-- ------------------------------------------------------------
-- 4. Appointments
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ok_appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  contact_name TEXT NOT NULL,
  kind TEXT NOT NULL,
  scheduled_at TIMESTAMPTZ NOT NULL,
  via TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled', 'no_show')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.ok_appointments ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS ok_appointments_account_sched_idx ON public.ok_appointments (account_id, scheduled_at);
DROP POLICY IF EXISTS ok_appointments_select ON public.ok_appointments;
DROP POLICY IF EXISTS ok_appointments_write ON public.ok_appointments;
CREATE POLICY ok_appointments_select ON public.ok_appointments FOR SELECT TO authenticated USING (is_account_member(account_id));
CREATE POLICY ok_appointments_write ON public.ok_appointments FOR ALL TO authenticated
  USING (is_account_member(account_id, 'agent')) WITH CHECK (is_account_member(account_id, 'agent'));
REVOKE ALL ON public.ok_appointments FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.ok_appointments TO authenticated;
GRANT UPDATE (contact_name, kind, scheduled_at, via, status) ON public.ok_appointments TO authenticated;

-- ------------------------------------------------------------
-- Reverse (run by hand only, in a transaction):
--   DROP TRIGGER IF EXISTS ok_automations_on_submission ON public.ok_form_submissions;
--   DROP FUNCTION IF EXISTS public.ok_automations_on_submission();
--   (re-create 054's ok_automations_insert / _update policies without the form check)
--   DROP FUNCTION IF EXISTS public.ok_form_of_account(UUID, UUID);
--   ALTER TABLE public.ok_automations DROP CONSTRAINT IF EXISTS ok_automations_trigger_form_id_fkey;
--   DROP TABLE IF EXISTS public.ok_appointments, public.ok_form_submissions, public.ok_forms;
--   DROP FUNCTION IF EXISTS public.ok_submit_public_form(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN),
--     public.ok_record_form_view(UUID), public.ok_get_public_form(UUID);
--   DROP INDEX IF EXISTS idx_contacts_account_lower_email;
-- Dropping the tables loses every form, submission and appointment.
-- ------------------------------------------------------------
