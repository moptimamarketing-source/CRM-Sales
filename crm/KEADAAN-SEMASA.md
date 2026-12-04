# KEADAAN SEMASA — salinan bersih CRM (intern)

Commit: lihat `git log --oneline` (satu commit awal).
Tarikh semakan: 1 Disember 2026.
Asas: eksport fail dijejak pada `6b5afd9` (16 Nov), bukan folder kerja lama.

Semua status di bawah ialah hasil **ujian sebenar** pada salinan ini:
`npm test`, `npm run lint`, `npm run typecheck`, `npm run build`, dan semakan
halaman dalam pelayar pada stack Supabase tempatan berisi data rekaan.
Tiada data sebenar digunakan.

## Ringkasan ujian

| Semakan | Hasil |
| --- | --- |
| `npm test` | **2337 lulus**, 27 dilangkau, 0 gagal (193 fail ujian) |
| `npm run lint` | 0 error, **32 warning** (react-hooks/exhaustive-deps, unused var) |
| `npm run typecheck` | lulus, 0 error |
| `npm run build` | lulus (Next.js 16.4.6, 60 halaman) — perlu `.env.local` (nilai contoh pun cukup; halaman `/forgot-password` mencipta klien Supabase semasa prerender) |
| `npm audit` | **0 kerentanan** selepas naik taraf `next` dan `npm audit fix` (sebelum: 34, termasuk 3 critical) |
| `supabase db reset` | 57 migrasi + `supabase/seed.sql` lulus pada Postgres 17 kosong |
| Halaman `/issues` | 4 isu dipaparkan, pelbagai status/severity/kategori |
| Halaman `/ops/unanswered` | 4 perbualan lewat + kad masa respons |
| Log masuk | owner dan agent berjaya |

## Status modul

| Modul | Laluan | Status | Fail pintu masuk |
| --- | --- | --- | --- |
| Log masuk / auth | `/login`, `/signup`, `/forgot-password` | BERFUNGSI | `src/app/(auth)/`, `src/middleware.ts` |
| Dashboard | `/dashboard` | BERFUNGSI | `src/app/(dashboard)/dashboard/`, `src/lib/dashboard/` |
| Inbox | `/inbox` | BERFUNGSI (baca/tulis DB). **TIADA**: hantar/terima WhatsApp sebenar | `src/app/(dashboard)/inbox/`, `src/lib/whatsapp/` |
| Belum Dibalas | `/ops/unanswered` | BERFUNGSI | `src/app/(dashboard)/ops/unanswered/`, `src/components/ops/unanswered-board.tsx`, `src/lib/ops/` |
| Lead Sales (baru, 2 Dis) | `/leads` | BERFUNGSI tempatan: stage (pipeline "Lead Sales", boleh diubah), owner, follow-up | `src/app/(dashboard)/leads/`, `src/lib/leads/` |
| Fungsi inbox ala respond.io (baru, 3 Dis) | `/inbox` | Stage lead dalam senarai + panel kenalan (tukar / jadikan lead), tapis ikut stage, tapis AI sedang balas / diserah AI, @mention dalam nota (notifikasi), sebab tutup chat. Perlu migrasi 058 | `src/lib/inbox/sales-inbox.ts`, `src/hooks/use-lead-stages.ts`, `src/components/inbox/close-reason-dialog.tsx` |
| Automasi lead ala respond.io (baru, 3 Dis) | `/leads` → Automasi lead | Chat / borang baharu jadi lead (tiada pendua), owner ikut staf yang pegang chat, balasan pertama staf gerak stage, notifikasi follow-up due, lead senyap X hari dapat tugasan follow-up, Y hari pindah ke "Sejuk / tutup" (X=3, Y=14 lalai, boleh ubah). Sweep berjalan bila scheduler panggil `GET /api/leads/cron`, atau admin tekan "Semak sekarang". Perlu migrasi 059 | `supabase/migrations/059_lead_automation.sql`, `src/lib/leads/automation.ts`, `src/components/leads/lead-automation-dialog.tsx`, `src/app/api/leads/` |
| Laporan Lead ala respond.io (baru, 3 Dis) | `/reports` | Funnel lead (berapa lead sampai setiap stage, % dari stage sebelum, median hari), Lead → TCE (Trial Class Exclusive) → Daftar, masa respons (jam SLA sama seperti Belum Dibalas), prestasi setiap staf (lead, TCE, daftar, kadar tukar, sejuk, balasan, median respons), sebab chat ditutup. Tempoh 7 / 30 / 90 hari / semua. Sejarah stage direkod oleh trigger. Perlu migrasi 060 | `supabase/migrations/060_lead_stage_history.sql`, `src/lib/leads/report.ts`, `src/app/(dashboard)/reports/page.tsx` |
| Isu & Tindakan (senarai) | `/issues` | BERFUNGSI | `src/app/(dashboard)/issues/page.tsx` |
| Isu & Tindakan (butiran) | `/issues/[id]` | BERFUNGSI | `src/app/(dashboard)/issues/[id]/`, `src/lib/issues/` |
| Kenalan | `/contacts` | BERFUNGSI | `src/app/(dashboard)/contacts/`, `src/lib/contacts*` |
| Pipeline / deal | `/pipelines` | BERFUNGSI (seed tiada deal — papan kosong) | `src/app/(dashboard)/pipelines/` |
| Panggilan | `/calls` | BERFUNGSI (seed tiada rekod) | `src/app/(dashboard)/calls/`, `src/app/api/calls/` |
| Notifikasi | `/notifications` | BERFUNGSI | `src/app/(dashboard)/notifications/` |
| Broadcast (WhatsApp) | `/broadcasts` | SEPARUH — UI dan DB berfungsi; penghantaran perlu Meta | `src/app/(dashboard)/broadcasts/`, `src/app/api/whatsapp/` |
| Broadcast (emel) | `/preview/openkuasa/broadcasts` | PREVIEW — perlu penyedia emel | `src/app/(dashboard)/preview/openkuasa/broadcasts/` |
| Automasi | `/automations` | BERFUNGSI tempatan; tindakan luar (emel/WhatsApp) perlu konfigurasi | `src/app/(dashboard)/automations/`, `src/app/api/automations/` |
| Flows (beta) | `/flows` | BERFUNGSI tempatan | `src/app/(dashboard)/flows/`, `src/app/api/flows/` |
| AI Agents | `/agents` | TIADA sehingga kunci AI dimasukkan (BYOK) | `src/app/(dashboard)/agents/`, `src/app/api/ai/` |
| Tetapan / akaun / API key | `/settings` | BERFUNGSI | `src/app/(dashboard)/settings/`, `src/app/api/account/` |
| Modul OpenKuasa (kenalan, deal, sebut harga, invois, borang lead, temujanji) | `/preview/openkuasa/*` | PREVIEW — jadual DB wujud, sebahagian aliran lengkap | `src/app/(dashboard)/preview/openkuasa/`, `src/lib/openkuasa/` |
| Borang lead awam | `/f/[formId]` | BERFUNGSI (perlu borang dicipta) | `src/app/f/[formId]/` |
| API awam `/api/v1` | — | BERFUNGSI dengan API key | `src/app/api/v1/`, `docs/public-api.md` |
| Server MCP | — | BERFUNGSI (pilihan, read-only secara lalai) | `mcp-server/`, `docs/mcp.md` |
| Kod sumber (AGPL) | `/kod-sumber` | BERFUNGSI | `scripts/build-source-archive.mjs` |

## Masalah diketahui

1. ~~**Nama owner isu tidak terpapar.**~~ **Sudah dibaiki (2 Dis 2026)**: peta nama kini dikunci dengan `user_id` (`src/lib/issues/people.ts` + ujian). Baris isu yang ada `assigned_to` masih
   menunjukkan "Unassigned". Punca: `issues.assigned_to` menyimpan
   `profiles.user_id` (ikut foreign key dalam `050_issues.sql`), tetapi
   `src/app/(dashboard)/issues/page.tsx` mencari nama dalam peta yang
   dikunci dengan `profiles.id`. Bukan disebabkan data seed; ia ada dalam kod
   asal.
2. **32 warning lint** (0 error). Kebanyakannya `react-hooks/exhaustive-deps`
   dan satu pemboleh ubah tidak digunakan dalam `src/middleware.ts`.
3. **`npm audit`**: sudah diselesaikan. `next` dinaikkan 16.2.12 → 16.4.6
   (RCE Windows + image optimizer) dan `npm audit fix` (tanpa `--force`)
   menutup kerentanan transitif: 34 → **0**. `eslint-plugin-react-hooks`
   dipin pada 7.0.1 kerana 7.1.1 menukar 34 penemuan sedia ada menjadi error
   lint; audit kekal 0.
4. **CSP report-only** membenarkan `connect-src` hanya `*.supabase.co`, jadi
   penggunaan `http://127.0.0.1:56321` mencatat pelanggaran dalam konsol.
   Ia report-only (tidak menyekat) dan tidak muncul apabila menggunakan projek
   Supabase sebenar.
5. **`next start` tidak berfungsi** kerana `output: standalone`. Guna
   `npm run dev`, atau `node .next/standalone/server.js` selepas menyalin
   `public/` dan `.next/static/`.
6. **Ujian integrasi `*.local.test.ts` dilangkau** secara lalai; ia ditulis
   untuk stack pilot lama (pengguna `@okpilot.test`) dan membaca kata laluan
   daripada `OKPILOT_PASSWORD` (tiada kata laluan dalam repo). Ia tidak
   dijalankan dalam semakan ini.
7. **Seed tiada deal, panggilan atau notifikasi** — halaman berkenaan kosong
   sehingga data dicipta sendiri.
8. Amaran Next.js: konvensyen `middleware` sudah deprecated (guna `proxy`);
   masih berfungsi.
9. `npm run dev` terikat pada `127.0.0.1` sahaja (tidak boleh dicapai dari
   peranti lain dalam Wi-Fi yang sama). Jika perlu diuji dari telefon,
   jalankan `npx next dev -H 0.0.0.0` secara sedar dan tutup selepas itu.

## Calon penambahbaikan kecil (cadangan, belum diluluskan)

1. Betulkan paparan owner isu: kunci peta `people` dengan `user_id` (satu
   baris dalam `issues/page.tsx`) + ujian.
2. Tambah 2–3 deal dan 1 panggilan dalam `supabase/seed.sql` supaya
   `/pipelines` dan `/calls` tidak kosong semasa demo.
3. Tambah ujian asap (smoke) yang log masuk dan membuka `/issues` serta
   `/ops/unanswered`.
4. Kemas 32 warning lint.
5. ~~Naik taraf pakej untuk menutup 3 kerentanan critical~~ — sudah dibuat
   (lihat masalah diketahui #3).
6. Tambah penapis "hanya belum dibalas" pada `/issues` jika berguna.

## Aliran kerja branch + PR

1. `git switch -c feat/<topik>` daripada `main`.
2. Commit kecil, mesej jelas (conventional commit, English).
3. `npm test && npm run lint && npm run typecheck` sebelum push.
4. Push branch ke remote **selepas** remote disediakan dan diluluskan Boss
   (salinan ini belum ada remote).
5. Buka Pull Request; `ci.yml` menjalankan lint, typecheck, test dan build.
6. **Boss sahkan sebelum merge.** Tiada deploy production daripada salinan
   ini.

## Apa yang belum diuji

- Windows: `npm ci`, `next build`, Docker Desktop/WSL2 dan
  `scripts/demo-akaun.mjs` (yang memanggil `docker exec`).
- Penggunaan sebenar WhatsApp/Meta, penyedia emel dan AI berbayar (semua
  dimatikan secara lalai).
- Ujian SQL RLS `npx supabase test db` tidak dijalankan dalam semakan ini.
