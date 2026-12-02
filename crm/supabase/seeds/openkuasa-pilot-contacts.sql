-- ============================================================
-- Synthetic data for the OpenKuasa Contacts pilot. LOCAL STACK ONLY.
--
-- Every person, phone number and email below is invented. Emails use
-- the reserved example.test domain and every contact carries the
-- `contoh-ujian` tag so nobody mistakes them for real PTMO records.
--
-- Prerequisite: two users created through the local auth admin API, so
-- that handle_new_user() gives each an account and profile:
--   admin@okpilot.test   becomes owner of the pilot account
--   agent@okpilot.test   is moved into that account as an agent
--   other@okpilot.test   stays in its own account (cross-account checks
--                        in src/lib/openkuasa/crm/contacts.local.test.ts)
-- Choose their password yourself when creating the users (the local auth
-- admin API). Do not hardcode it here or in the tests: the *.local.test.ts
-- files read it from the OKPILOT_PASSWORD environment variable, and skip
-- when it is unset. These logins exist only on the isolated local stack
-- and never on a hosted project.
--
-- Safety: the block refuses to run if the database holds any profile
-- outside @okpilot.test, i.e. if this is not a throwaway local stack.
-- Re-running is safe: inserts skip rows that already exist.
-- ============================================================

DO $$
DECLARE
  v_admin   uuid;
  v_agent   uuid;
  v_account uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles WHERE email NOT LIKE '%@okpilot.test') THEN
    RAISE EXCEPTION 'Refusing to seed: this database has users outside @okpilot.test. Use the isolated local pilot stack only.';
  END IF;

  SELECT user_id, account_id INTO v_admin, v_account
  FROM public.profiles WHERE email = 'admin@okpilot.test';
  SELECT user_id INTO v_agent
  FROM public.profiles WHERE email = 'agent@okpilot.test';

  IF v_admin IS NULL OR v_agent IS NULL OR v_account IS NULL THEN
    RAISE EXCEPTION 'Create admin@okpilot.test and agent@okpilot.test through the auth admin API first.';
  END IF;

  -- Agent joins the admin's account with the agent role. Production runs
  -- 017's membership model (profiles.account_id/account_role); 044's
  -- account_members only exists on stacks that replayed every migration.
  UPDATE public.profiles SET account_id = v_account, account_role = 'agent' WHERE user_id = v_agent;
  IF to_regclass('public.account_members') IS NOT NULL THEN
    EXECUTE 'INSERT INTO public.account_members (user_id, account_id, role) VALUES ($1, $2, ''agent'')
             ON CONFLICT (user_id, account_id) DO UPDATE SET role = ''agent'''
      USING v_agent, v_account;
  END IF;

  -- Tags
  INSERT INTO public.tags (user_id, account_id, name, color)
  SELECT v_admin, v_account, t.name, t.color
  FROM (VALUES
    ('contoh-ujian', '#64748b'),
    ('ibu-bapa',     '#0ea5e9'),
    ('trial',        '#22c55e'),
    ('lead-iklan',   '#f59e0b'),
    ('susulan',      '#ef4444')
  ) AS t(name, color)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.tags x WHERE x.account_id = v_account AND x.name = t.name
  );

  -- Contacts (name is one field in CRM; some are one word on purpose so
  -- the first/last-name split is exercised).
  INSERT INTO public.contacts (user_id, account_id, phone, name, email, company)
  SELECT v_admin, v_account, c.phone, c.name, c.email, NULLIF(c.company, '')
  FROM (VALUES
    ('+60120000101', 'Aminah Contoh',        'aminah@example.test',  'Tadika Contoh Seri'),
    ('+60120000102', 'Farid Ujian',          'farid@example.test',   ''),
    ('+60120000103', 'Siti Nur Contoh',      'siti@example.test',    'Contoh Sdn Bhd'),
    ('+60120000104', 'Kumar Ujian',          'kumar@example.test',   ''),
    ('+60120000105', 'Mei Ling Contoh',      'meiling@example.test', 'Pusat Contoh'),
    ('+60120000106', 'Hafiz',                'hafiz@example.test',   ''),
    ('+60120000107', 'Nurul Ain Ujian',      'nurul@example.test',   'Contoh Enterprise'),
    ('+60120000108', 'Rajesh Contoh',        'rajesh@example.test',  ''),
    ('+60120000109', 'Zulaikha Ujian',       'zulaikha@example.test','Tadika Contoh Seri'),
    ('+60120000110', 'Daniel Contoh',        'daniel@example.test',  ''),
    ('+60120000111', 'Aisyah',               'aisyah@example.test',  ''),
    ('+60120000112', 'Wei Jie Ujian',        'weijie@example.test',  'Contoh Trading'),
    ('+60120000113', 'Syafiq Contoh',        'syafiq@example.test',  ''),
    ('+60120000114', 'Priya Ujian',          'priya@example.test',   'Pusat Contoh'),
    ('+60120000115', 'Haziq Contoh',         'haziq@example.test',   ''),
    ('+60120000116', 'Liyana Ujian',         'liyana@example.test',  ''),
    ('+60120000117', 'Arif Contoh',          'arif@example.test',    'Contoh Sdn Bhd'),
    ('+60120000118', 'Shalini',              'shalini@example.test', ''),
    ('+60120000119', 'Irfan Ujian',          'irfan@example.test',   ''),
    ('+60120000120', 'Balqis Contoh',        'balqis@example.test',  'Tadika Contoh Seri'),
    ('+60120000121', 'Jason Ujian',          'jason@example.test',   ''),
    ('+60120000122', 'Fatimah Contoh',       'fatimah@example.test', ''),
    ('+65800000123', 'Ahmad Ujian',          'ahmad@example.test',   'Contoh Pte Ltd'),
    ('+65800000124', 'Grace Contoh',         'grace@example.test',   ''),
    ('+62810000125', 'Putri Ujian',          'putri@example.test',   ''),
    ('+60120000126', 'Iman Contoh',          '',                     '')
  ) AS c(phone, name, email, company)
  ON CONFLICT DO NOTHING;

  -- Every seeded contact gets contoh-ujian; a few get a second tag.
  INSERT INTO public.contact_tags (contact_id, tag_id)
  SELECT ct.id, tg.id
  FROM public.contacts ct
  JOIN public.tags tg ON tg.account_id = v_account AND tg.name = 'contoh-ujian'
  WHERE ct.account_id = v_account AND ct.phone LIKE ANY (ARRAY['+6012000%', '+658000%', '+628100%'])
  ON CONFLICT (contact_id, tag_id) DO NOTHING;

  INSERT INTO public.contact_tags (contact_id, tag_id)
  SELECT ct.id, tg.id
  FROM public.contacts ct
  JOIN (VALUES
    ('+60120000101', 'ibu-bapa'), ('+60120000101', 'trial'),
    ('+60120000103', 'ibu-bapa'), ('+60120000105', 'lead-iklan'),
    ('+60120000107', 'trial'),    ('+60120000109', 'ibu-bapa'),
    ('+60120000112', 'lead-iklan'), ('+60120000114', 'susulan'),
    ('+60120000117', 'trial'),    ('+60120000120', 'ibu-bapa'),
    ('+65800000123', 'lead-iklan'), ('+62810000125', 'susulan')
  ) AS m(phone, tag) ON m.phone = ct.phone
  JOIN public.tags tg ON tg.account_id = v_account AND tg.name = m.tag
  WHERE ct.account_id = v_account
  ON CONFLICT (contact_id, tag_id) DO NOTHING;
END $$;

-- ------------------------------------------------------------
-- Deals (Deals pilot). Uses the pipeline CRM creates for every new
-- account ("Sales Pipeline": New Lead, Qualified, Proposal Sent,
-- Negotiation, Won) and puts twelve invented deals on the seeded
-- contacts, matched to stages by position. Re-runnable: skips when the
-- account already has deals.
-- ------------------------------------------------------------
DO $$
DECLARE
  v_admin   uuid;
  v_profile uuid;
  v_account uuid;
  v_pipe    uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles WHERE email NOT LIKE '%@okpilot.test') THEN
    RAISE EXCEPTION 'Refusing to seed: this database has users outside @okpilot.test.';
  END IF;
  SELECT user_id, id, account_id INTO v_admin, v_profile, v_account FROM public.profiles WHERE email = 'admin@okpilot.test';
  SELECT id INTO v_pipe FROM public.pipelines WHERE account_id = v_account ORDER BY created_at LIMIT 1;
  IF v_pipe IS NULL THEN
    RAISE EXCEPTION 'The admin account has no pipeline; CRM normally creates one with the account.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.deals WHERE account_id = v_account) THEN
    INSERT INTO public.deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, currency, status, expected_close_date, assigned_to)
    SELECT v_admin, v_account, v_pipe, st.id, ct.id, d.title, d.value, 'MYR', d.status, d.close_date::date,
           CASE WHEN d.owned THEN v_profile END
    FROM (VALUES
      ('+60120000101', 0, 'Kelas membaca 4 tahun',        1200, 'open', '2026-12-01', true),
      ('+60120000102', 0, 'Pakej cuti sekolah',            850, 'open', '2026-12-10', false),
      ('+60120000103', 1, 'Kelas membaca adik-beradik',   2400, 'open', '2026-11-28', true),
      ('+60120000104', 1, 'Trial 2 minggu',                300, 'open', NULL,         false),
      ('+60120000105', 2, 'Pakej setahun',                3600, 'open', '2026-11-30', true),
      ('+60120000107', 2, 'Kelas fonik',                  1500, 'open', '2026-12-15', true),
      ('+60120000109', 3, 'Pakej tadika rakan kongsi',    9800, 'open', '2026-12-05', true),
      ('+60120000112', 3, 'Kelas tambahan petang',        1100, 'open', NULL,         false),
      ('+60120000114', 4, 'Pakej 6 bulan',                1800, 'won',  '2026-11-10', true),
      ('+60120000117', 4, 'Kelas membaca 5 tahun',        1200, 'won',  '2026-11-05', true),
      ('+65800000123', 0, 'Kelas dalam talian',            900, 'lost', '2026-11-01', false),
      ('+60120000120', 1, 'Pakej keluarga',               4200, 'lost', '2026-11-12', true)
    ) AS d(phone, stage_pos, title, value, status, close_date, owned)
    JOIN public.contacts ct ON ct.account_id = v_account AND ct.phone = d.phone
    JOIN public.pipeline_stages st ON st.pipeline_id = v_pipe AND st.position = d.stage_pos;
  END IF;
END $$;
