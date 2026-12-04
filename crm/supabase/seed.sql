-- ============================================================
-- Data ujian untuk stack Supabase TEMPATAN sahaja.
--
-- Semua orang, nombor telefon, emel dan cawangan di bawah adalah
-- REKAAN. Tiada satu pun data sebenar pelajar, ibu bapa, staf atau
-- cawangan. Jangan guna fail ini pada projek Supabase remote.
--
-- Kata laluan akaun demo dijana secara rawak setiap kali seed dijalankan
-- dan dicetak sebagai NOTICE di terminal komputer anda sendiri. Ia tidak
-- disimpan dalam repo dan berbeza untuk setiap pemasangan.
--
--   admin@contoh.test  (owner)
--   agen@contoh.test   (agent)
--
-- Dijalankan automatik oleh `supabase db reset`; lihat baris
-- "NOTICE:  Akaun demo tempatan" dalam output.
-- ============================================================

DO $$
DECLARE
  v_owner      uuid := '00000000-0000-4000-8000-000000000001';
  v_agent      uuid := '00000000-0000-4000-8000-000000000002';
  v_account    uuid;
  v_agent_acct uuid;
  v_centre_a   uuid;
  v_centre_b   uuid;
  v_c1         uuid;  -- conversations
  v_c2         uuid;
  v_c3         uuid;
  v_c4         uuid;
  v_c5         uuid;
  v_c6         uuid;
  v_contact1   uuid;
  v_contact2   uuid;
  v_contact3   uuid;
  v_contact4   uuid;
  v_contact5   uuid;
  v_contact6   uuid;
  v_demo_pass  text;
  v_new_users  integer;
BEGIN
  -- Jangan sekali-kali menulis ke pangkalan data yang ada pengguna
  -- sebenar. Semua pengguna mesti berdomain contoh.test.
  IF EXISTS (
    SELECT 1 FROM auth.users WHERE email NOT LIKE '%@contoh.test'
  ) THEN
    RAISE NOTICE 'Seed dilangkau: pangkalan data ini ada pengguna bukan @contoh.test.';
    RETURN;
  END IF;

  -- ----------------------------------------------------------
  -- 1. Pengguna (trigger handle_new_user membuat account + profile)
  -- ----------------------------------------------------------
  -- Kata laluan rawak, 12 aksara hex, dijana pada komputer ini sahaja.
  v_demo_pass := 'demo-' || encode(extensions.gen_random_bytes(6), 'hex');

  SELECT count(*) INTO v_new_users FROM auth.users WHERE id IN (v_owner, v_agent);

  INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at,
    raw_app_meta_data, raw_user_meta_data,
    confirmation_token, recovery_token, email_change_token_new, email_change
  ) VALUES
    (v_owner, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
     'admin@contoh.test', extensions.crypt(v_demo_pass, extensions.gen_salt('bf')),
     now(), now(), now(),
     '{"provider":"email","providers":["email"]}'::jsonb,
     '{"full_name":"Admin Contoh"}'::jsonb,
     '', '', '', ''),
    (v_agent, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
     'agen@contoh.test', extensions.crypt(v_demo_pass, extensions.gen_salt('bf')),
     now(), now(), now(),
     '{"provider":"email","providers":["email"]}'::jsonb,
     '{"full_name":"Agen Contoh"}'::jsonb,
     '', '', '', '')
  ON CONFLICT (id) DO NOTHING;

  IF v_new_users = 0 THEN
    RAISE NOTICE 'Akaun demo tempatan: admin@contoh.test / %  (owner), agen@contoh.test / %  (agent). Kata laluan ini dijana pada komputer ini sahaja.',
      v_demo_pass, v_demo_pass;
  END IF;

  SELECT account_id INTO v_account FROM public.profiles WHERE user_id = v_owner;
  SELECT account_id INTO v_agent_acct FROM public.profiles WHERE user_id = v_agent;

  -- Agen: pindahkan ke account admin, buang account kosongnya sendiri.
  IF v_agent_acct IS NOT NULL AND v_agent_acct <> v_account THEN
    UPDATE public.profiles
       SET account_id = v_account, account_role = 'agent'
     WHERE user_id = v_agent;
    INSERT INTO public.account_members (user_id, account_id, role)
    VALUES (v_agent, v_account, 'agent')
    ON CONFLICT (user_id, account_id) DO NOTHING;
    DELETE FROM public.accounts WHERE id = v_agent_acct AND owner_user_id = v_agent;
  END IF;

  UPDATE public.accounts SET name = 'Pusat Belajar Contoh', default_currency = 'MYR'
   WHERE id = v_account;

  -- ----------------------------------------------------------
  -- 2. Cawangan contoh
  -- ----------------------------------------------------------
  INSERT INTO public.centres (account_id, name, code, address, phone, operating_hours)
  VALUES
    (v_account, 'Cawangan A', 'cawangana', '1, Jalan Contoh 1, Taman Contoh', '+60100000001', '9:00-18:00'),
    (v_account, 'Cawangan B', 'cawanganb', '2, Jalan Contoh 2, Taman Contoh', '+60100000002', '9:00-18:00')
  ON CONFLICT (account_id, (lower(name))) DO NOTHING;

  SELECT id INTO v_centre_a FROM public.centres WHERE account_id = v_account AND lower(name) = 'cawangan a';
  SELECT id INTO v_centre_b FROM public.centres WHERE account_id = v_account AND lower(name) = 'cawangan b';

  -- ----------------------------------------------------------
  -- 3. Ibu bapa contoh
  -- ----------------------------------------------------------
  INSERT INTO public.contacts (id, user_id, account_id, phone, name, email, centre_id, lead_status, lead_score)
  VALUES
    ('10000000-0000-4000-8000-000000000001', v_owner, v_account, '+60100000101', 'Nur Aina Contoh',   'aina@contoh.test',   v_centre_a, 'lead',      40),
    ('10000000-0000-4000-8000-000000000002', v_owner, v_account, '+60100000102', 'Ahmad Faiz Contoh', 'faiz@contoh.test',   v_centre_a, 'contacted', 60),
    ('10000000-0000-4000-8000-000000000003', v_owner, v_account, '+60100000103', 'Siti Mariam Contoh','mariam@contoh.test', v_centre_b, 'qualified', 75),
    ('10000000-0000-4000-8000-000000000004', v_owner, v_account, '+60100000104', 'Lim Wei Contoh',    'wei@contoh.test',    v_centre_b, 'customer',  90),
    ('10000000-0000-4000-8000-000000000005', v_owner, v_account, '+60100000105', 'Kavitha Contoh',    'kavitha@contoh.test',v_centre_a, 'lead',      20),
    ('10000000-0000-4000-8000-000000000006', v_owner, v_account, '+60100000106', 'Farid Contoh',      'farid@contoh.test',  v_centre_b, 'archived',  10)
  ON CONFLICT (id) DO NOTHING;

  v_contact1 := '10000000-0000-4000-8000-000000000001';
  v_contact2 := '10000000-0000-4000-8000-000000000002';
  v_contact3 := '10000000-0000-4000-8000-000000000003';
  v_contact4 := '10000000-0000-4000-8000-000000000004';
  v_contact5 := '10000000-0000-4000-8000-000000000005';
  v_contact6 := '10000000-0000-4000-8000-000000000006';

  -- ----------------------------------------------------------
  -- 4. Perbualan
  --    c1: belum dibalas 2 hari   -> SLA breached
  --    c2: belum dibalas 8 jam    -> SLA warning
  --    c3: belum dibalas 10 minit -> ok
  --    c4: sudah dibalas          -> tiada pada board
  --    c5: belum dibalas, tiada tugasan
  --    c6: ditutup
  -- ----------------------------------------------------------
  INSERT INTO public.conversations
    (id, user_id, account_id, contact_id, status, assigned_agent_id,
     last_message_text, last_message_at, unread_count, created_at, updated_at)
  VALUES
    ('20000000-0000-4000-8000-000000000001', v_owner, v_account, v_contact1, 'open',  NULL,
     'Anak saya kata cikgu tak datang minggu lepas. Boleh jelaskan?', now() - interval '2 days', 2, now() - interval '2 days', now() - interval '2 days'),
    ('20000000-0000-4000-8000-000000000002', v_owner, v_account, v_contact2, 'open',  v_agent,
     'Nak tanya yuran bulan depan masih sama ke?', now() - interval '8 hours', 1, now() - interval '9 hours', now() - interval '8 hours'),
    ('20000000-0000-4000-8000-000000000003', v_owner, v_account, v_contact3, 'pending', NULL,
     'Boleh tukar jadual ke Sabtu?', now() - interval '10 minutes', 1, now() - interval '1 hour', now() - interval '10 minutes'),
    ('20000000-0000-4000-8000-000000000004', v_owner, v_account, v_contact4, 'open',  v_agent,
     'Terima kasih, jumpa Sabtu.', now() - interval '3 hours', 0, now() - interval '1 day', now() - interval '3 hours'),
    ('20000000-0000-4000-8000-000000000005', v_owner, v_account, v_contact5, 'open',  NULL,
     'Masih ada tempat untuk kelas pukul 4?', now() - interval '26 hours', 1, now() - interval '26 hours', now() - interval '26 hours'),
    ('20000000-0000-4000-8000-000000000006', v_owner, v_account, v_contact6, 'closed', v_agent,
     'Baik, terima kasih.', now() - interval '5 days', 0, now() - interval '6 days', now() - interval '5 days')
  ON CONFLICT (id) DO NOTHING;

  v_c1 := '20000000-0000-4000-8000-000000000001';
  v_c2 := '20000000-0000-4000-8000-000000000002';
  v_c3 := '20000000-0000-4000-8000-000000000003';
  v_c4 := '20000000-0000-4000-8000-000000000004';
  v_c5 := '20000000-0000-4000-8000-000000000005';
  v_c6 := '20000000-0000-4000-8000-000000000006';

  -- ----------------------------------------------------------
  -- 5. Mesej
  -- ----------------------------------------------------------
  INSERT INTO public.messages
    (id, conversation_id, sender_type, sender_id, content_type, content_text, status, created_at)
  VALUES
    -- c1: pelanggan mula, dua mesej, tiada balasan
    ('30000000-0000-4000-8000-000000000001', v_c1, 'customer', NULL, 'text',
     'Hai, saya ibu kepada pelajar kelas 4 petang.', 'read', now() - interval '2 days'),
    ('30000000-0000-4000-8000-000000000002', v_c1, 'customer', NULL, 'text',
     'Anak saya kata cikgu tak datang minggu lepas. Boleh jelaskan?', 'delivered', now() - interval '2 days' + interval '5 minutes'),

    -- c2: pelanggan tanya, agen belum balas
    ('30000000-0000-4000-8000-000000000003', v_c2, 'agent', v_agent, 'text',
     'Selamat pagi, ada apa boleh saya bantu?', 'read', now() - interval '9 hours'),
    ('30000000-0000-4000-8000-000000000004', v_c2, 'customer', NULL, 'text',
     'Nak tanya yuran bulan depan masih sama ke?', 'delivered', now() - interval '8 hours'),

    -- c3: soalan jadual, belum dibalas
    ('30000000-0000-4000-8000-000000000005', v_c3, 'customer', NULL, 'text',
     'Boleh tukar jadual ke Sabtu?', 'delivered', now() - interval '10 minutes'),

    -- c4: sudah dibalas
    ('30000000-0000-4000-8000-000000000006', v_c4, 'customer', NULL, 'text',
     'Esok kelas pukul berapa?', 'read', now() - interval '4 hours'),
    ('30000000-0000-4000-8000-000000000007', v_c4, 'agent', v_agent, 'text',
     'Pukul 9 pagi ya. Terima kasih, jumpa esok.', 'read', now() - interval '3 hours'),
    ('30000000-0000-4000-8000-000000000008', v_c4, 'customer', NULL, 'text',
     'Terima kasih, jumpa Sabtu.', 'delivered', now() - interval '3 hours' + interval '2 minutes'),

    -- c5: bertanya tempat, belum dibalas lebih sehari
    ('30000000-0000-4000-8000-000000000009', v_c5, 'customer', NULL, 'text',
     'Masih ada tempat untuk kelas pukul 4?', 'delivered', now() - interval '26 hours'),

    -- c6: ditutup
    ('30000000-0000-4000-8000-000000000010', v_c6, 'customer', NULL, 'text',
     'Terima kasih banyak.', 'read', now() - interval '5 days'),
    ('30000000-0000-4000-8000-000000000011', v_c6, 'agent', v_agent, 'text',
     'Baik, terima kasih.', 'read', now() - interval '5 days' + interval '1 minute')
  ON CONFLICT (id) DO NOTHING;

  -- ----------------------------------------------------------
  -- 6. Isu & Tindakan
  -- ----------------------------------------------------------
  INSERT INTO public.issues
    (id, account_id, centre_id, contact_id, conversation_id, category, severity, status,
     assigned_to, opened_by, summary, resolution, opened_at, due_at, resolved_at, created_at, updated_at)
  VALUES
    ('40000000-0000-4000-8000-000000000001', v_account, v_centre_a, v_contact1, v_c1,
     'jadual', 'penting', 'investigating', v_agent, v_owner,
     'Ibu bapa melaporkan cikgu tidak hadir tanpa notis pada kelas minggu lepas.',
     NULL, now() - interval '2 days', now() + interval '1 day', NULL, now() - interval '2 days', now() - interval '1 day'),

    ('40000000-0000-4000-8000-000000000002', v_account, v_centre_b, v_contact3, NULL,
     'yuran', 'biasa', 'acknowledged', v_agent, v_agent,
     'Pertanyaan tentang perubahan yuran bulan depan.',
     NULL, now() - interval '8 hours', now() + interval '2 days', NULL, now() - interval '8 hours', now() - interval '7 hours'),

    ('40000000-0000-4000-8000-000000000003', v_account, v_centre_a, NULL, NULL,
     'fasiliti', 'kritikal', 'new', NULL, v_owner,
     'Penghawa dingin bilik bacaan rosak; kelas petang terganggu.',
     NULL, now() - interval '3 hours', now() + interval '4 hours', NULL, now() - interval '3 hours', now() - interval '3 hours'),

    ('40000000-0000-4000-8000-000000000004', v_account, v_centre_b, v_contact2, NULL,
     'servis', 'biasa', 'resolved', v_agent, v_owner,
     'Maklum balas bahawa bahan bacaan tidak sampai dalam masa.',
     'Bahan bacaan diserahkan semula dan ibu bapa dimaklumkan.', now() - interval '10 days', NULL, now() - interval '6 days', now() - interval '10 days', now() - interval '6 days')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.issue_events
    (issue_id, account_id, actor_user_id, from_status, to_status, note, created_at)
  SELECT * FROM (VALUES
    ('40000000-0000-4000-8000-000000000001'::uuid, v_account, v_owner,  NULL,           'new'::text,           'Isu dibuka daripada perbualan WhatsApp.', now() - interval '2 days'),
    ('40000000-0000-4000-8000-000000000001'::uuid, v_account, v_agent,  'new',          'acknowledged',        'Diterima oleh agen.',                     now() - interval '1 day' + interval '2 hours'),
    ('40000000-0000-4000-8000-000000000001'::uuid, v_account, v_agent,  'acknowledged', 'investigating',       'Menyemak rekod kehadiran cikgu.',         now() - interval '20 hours'),
    ('40000000-0000-4000-8000-000000000002'::uuid, v_account, v_agent,  NULL,           'new',                 'Isu dibuka.',                             now() - interval '8 hours'),
    ('40000000-0000-4000-8000-000000000002'::uuid, v_account, v_agent,  'new',          'acknowledged',        'Akan disemak dengan bahagian kewangan.',  now() - interval '7 hours'),
    ('40000000-0000-4000-8000-000000000004'::uuid, v_account, v_owner,  NULL,           'new',                 'Isu dibuka.',                             now() - interval '10 days'),
    ('40000000-0000-4000-8000-000000000004'::uuid, v_account, v_agent,  'new',          'resolved',            'Bahan diserahkan dan ibu bapa dimaklumkan.', now() - interval '6 days')
  ) AS t(issue_id, account_id, actor_user_id, from_status, to_status, note, created_at)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.issue_events e WHERE e.issue_id = t.issue_id
  );

  -- ----------------------------------------------------------
  -- 7. Lead Sales (pipeline + stage + lead + follow-up)
  --    Senarai stage ialah ANDAIAN (draf Task 3), belum disahkan
  --    team sales. Admin boleh ubah di Pipeline -> Tetapan.
  -- ----------------------------------------------------------
  IF NOT EXISTS (
    SELECT 1 FROM public.pipelines WHERE account_id = v_account AND lower(name) = 'lead sales'
  ) THEN
    INSERT INTO public.pipelines (id, user_id, account_id, name)
    VALUES ('50000000-0000-4000-8000-000000000001', v_owner, v_account, 'Lead Sales');

    INSERT INTO public.pipeline_stages (id, pipeline_id, name, color, position)
    VALUES
      ('51000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 'Lead baru',            '#3b82f6', 0),
      ('51000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000001', 'Dah berbual',          '#06b6d4', 1),
      ('51000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000001', 'Info anak lengkap',    '#eab308', 2),
      ('51000000-0000-4000-8000-000000000004', '50000000-0000-4000-8000-000000000001', 'Pakej diterangkan',    '#f97316', 3),
      ('51000000-0000-4000-8000-000000000005', '50000000-0000-4000-8000-000000000001', 'Intro / TCE ditempah', '#8b5cf6', 4),
      ('51000000-0000-4000-8000-000000000006', '50000000-0000-4000-8000-000000000001', 'Bayaran disahkan',     '#14b8a6', 5),
      ('51000000-0000-4000-8000-000000000007', '50000000-0000-4000-8000-000000000001', 'Daftar',               '#22c55e', 6),
      ('51000000-0000-4000-8000-000000000008', '50000000-0000-4000-8000-000000000001', 'Sejuk / tutup',        '#6b7280', 7);

    -- deals.assigned_to merujuk profiles.id (002), bukan user_id.
    INSERT INTO public.deals
      (id, user_id, account_id, pipeline_id, stage_id, contact_id, conversation_id,
       title, value, currency, assigned_to, created_at, updated_at)
    VALUES
      ('52000000-0000-4000-8000-000000000001', v_owner, v_account, '50000000-0000-4000-8000-000000000001',
       '51000000-0000-4000-8000-000000000001', v_contact5, v_c5, 'Kavitha Contoh', 0, 'MYR',
       NULL, now() - interval '26 hours', now() - interval '26 hours'),
      ('52000000-0000-4000-8000-000000000002', v_owner, v_account, '50000000-0000-4000-8000-000000000001',
       '51000000-0000-4000-8000-000000000002', v_contact1, v_c1, 'Nur Aina Contoh', 0, 'MYR',
       NULL, now() - interval '2 days', now() - interval '2 days'),
      ('52000000-0000-4000-8000-000000000003', v_owner, v_account, '50000000-0000-4000-8000-000000000001',
       '51000000-0000-4000-8000-000000000003', v_contact2, v_c2, 'Ahmad Faiz Contoh', 0, 'MYR',
       (SELECT id FROM public.profiles WHERE user_id = v_agent), now() - interval '3 days', now() - interval '8 hours'),
      ('52000000-0000-4000-8000-000000000004', v_owner, v_account, '50000000-0000-4000-8000-000000000001',
       '51000000-0000-4000-8000-000000000005', v_contact3, v_c3, 'Siti Mariam Contoh', 0, 'MYR',
       (SELECT id FROM public.profiles WHERE user_id = v_agent), now() - interval '5 days', now() - interval '1 hour'),
      ('52000000-0000-4000-8000-000000000005', v_owner, v_account, '50000000-0000-4000-8000-000000000001',
       '51000000-0000-4000-8000-000000000007', v_contact4, v_c4, 'Lim Wei Contoh', 0, 'MYR',
       (SELECT id FROM public.profiles WHERE user_id = v_owner), now() - interval '12 days', now() - interval '1 day'),
      ('52000000-0000-4000-8000-000000000006', v_owner, v_account, '50000000-0000-4000-8000-000000000001',
       '51000000-0000-4000-8000-000000000008', v_contact6, v_c6, 'Farid Contoh', 0, 'MYR',
       NULL, now() - interval '20 days', now() - interval '5 days')
    ON CONFLICT (id) DO NOTHING;

    -- Sejarah stage (migrasi 060) untuk Laporan Lead. Trigger sudah
    -- rekod satu baris semasa deal dicipta; ganti dengan perjalanan
    -- rekaan supaya funnel dan "median hari ke TCE" ada nilai.
    IF to_regclass('public.deal_stage_events') IS NOT NULL THEN
      DELETE FROM public.deal_stage_events
       WHERE deal_id IN (
         '52000000-0000-4000-8000-000000000001', '52000000-0000-4000-8000-000000000002',
         '52000000-0000-4000-8000-000000000003', '52000000-0000-4000-8000-000000000004',
         '52000000-0000-4000-8000-000000000005', '52000000-0000-4000-8000-000000000006');

      INSERT INTO public.deal_stage_events
        (account_id, deal_id, pipeline_id, from_stage_id, to_stage_id, created_at)
      SELECT v_account, t.deal_id::uuid, '50000000-0000-4000-8000-000000000001'::uuid,
             t.from_stage::uuid, t.to_stage::uuid, t.at
      FROM (VALUES
        -- Kavitha: baru masuk
        ('52000000-0000-4000-8000-000000000001', NULL, '51000000-0000-4000-8000-000000000001', now() - interval '26 hours'),
        -- Nur Aina: dah berbual
        ('52000000-0000-4000-8000-000000000002', NULL, '51000000-0000-4000-8000-000000000001', now() - interval '2 days'),
        ('52000000-0000-4000-8000-000000000002', '51000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000002', now() - interval '2 days' + interval '20 minutes'),
        -- Ahmad Faiz: info anak lengkap
        ('52000000-0000-4000-8000-000000000003', NULL, '51000000-0000-4000-8000-000000000001', now() - interval '3 days'),
        ('52000000-0000-4000-8000-000000000003', '51000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000002', now() - interval '3 days' + interval '1 hour'),
        ('52000000-0000-4000-8000-000000000003', '51000000-0000-4000-8000-000000000002', '51000000-0000-4000-8000-000000000003', now() - interval '8 hours'),
        -- Siti Mariam: sampai TCE
        ('52000000-0000-4000-8000-000000000004', NULL, '51000000-0000-4000-8000-000000000001', now() - interval '5 days'),
        ('52000000-0000-4000-8000-000000000004', '51000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000002', now() - interval '5 days' + interval '10 minutes'),
        ('52000000-0000-4000-8000-000000000004', '51000000-0000-4000-8000-000000000002', '51000000-0000-4000-8000-000000000003', now() - interval '4 days'),
        ('52000000-0000-4000-8000-000000000004', '51000000-0000-4000-8000-000000000003', '51000000-0000-4000-8000-000000000004', now() - interval '3 days'),
        ('52000000-0000-4000-8000-000000000004', '51000000-0000-4000-8000-000000000004', '51000000-0000-4000-8000-000000000005', now() - interval '1 hour'),
        -- Lim Wei: sampai Daftar
        ('52000000-0000-4000-8000-000000000005', NULL, '51000000-0000-4000-8000-000000000001', now() - interval '12 days'),
        ('52000000-0000-4000-8000-000000000005', '51000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000002', now() - interval '12 days' + interval '5 minutes'),
        ('52000000-0000-4000-8000-000000000005', '51000000-0000-4000-8000-000000000002', '51000000-0000-4000-8000-000000000003', now() - interval '11 days'),
        ('52000000-0000-4000-8000-000000000005', '51000000-0000-4000-8000-000000000003', '51000000-0000-4000-8000-000000000004', now() - interval '10 days'),
        ('52000000-0000-4000-8000-000000000005', '51000000-0000-4000-8000-000000000004', '51000000-0000-4000-8000-000000000005', now() - interval '8 days'),
        ('52000000-0000-4000-8000-000000000005', '51000000-0000-4000-8000-000000000005', '51000000-0000-4000-8000-000000000006', now() - interval '3 days'),
        ('52000000-0000-4000-8000-000000000005', '51000000-0000-4000-8000-000000000006', '51000000-0000-4000-8000-000000000007', now() - interval '1 day'),
        -- Farid: pakej diterangkan, kemudian senyap -> sejuk
        ('52000000-0000-4000-8000-000000000006', NULL, '51000000-0000-4000-8000-000000000001', now() - interval '20 days'),
        ('52000000-0000-4000-8000-000000000006', '51000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000002', now() - interval '20 days' + interval '2 hours'),
        ('52000000-0000-4000-8000-000000000006', '51000000-0000-4000-8000-000000000002', '51000000-0000-4000-8000-000000000004', now() - interval '19 days'),
        ('52000000-0000-4000-8000-000000000006', '51000000-0000-4000-8000-000000000004', '51000000-0000-4000-8000-000000000008', now() - interval '5 days')
      ) AS t(deal_id, from_stage, to_stage, at);
    END IF;

    -- Follow-up: satu lewat, satu hari ini, satu akan datang.
    INSERT INTO public.contact_follow_ups
      (account_id, contact_id, title, due_at, owner_user_id, created_by)
    VALUES
      (v_account, v_contact1, 'Follow-up lead', now() - interval '3 hours', v_agent, v_owner),
      (v_account, v_contact2, 'Follow-up lead', date_trunc('day', now()) + interval '20 hours', v_agent, v_agent),
      (v_account, v_contact3, 'Follow-up lead', now() + interval '3 days', v_agent, v_agent);
  END IF;

  RAISE NOTICE 'Seed selesai: % kenalan, % perbualan, % isu.',
    (SELECT count(*) FROM public.contacts WHERE account_id = v_account),
    (SELECT count(*) FROM public.conversations WHERE account_id = v_account),
    (SELECT count(*) FROM public.issues WHERE account_id = v_account);
END $$;
