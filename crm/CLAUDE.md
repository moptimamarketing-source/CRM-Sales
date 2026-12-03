@AGENTS.md

# Peraturan untuk sesi Claude Code (intern)

Repo ini ialah **salinan bersih** CRM untuk belajar dan menambah baik. Baca
`README.md` dahulu untuk cara jalankan projek.

## Mesti

- Kerja pada branch sendiri (`feat/<topik>` atau `fix/<topik>`), kemudian buka
  Pull Request. Jangan commit terus ke `main`.
- Guna data rekaan sahaja. Data sebenar ibu bapa, pelajar, staf, cawangan,
  nombor telefon, emel dan angka jualan **tidak boleh** masuk ke kod, ujian,
  seed, commit atau PR.
- Jalankan `npm test`, `npm run lint`, `npm run typecheck` sebelum hantar PR.
  Jika ada yang gagal, nyatakan dalam PR — jangan sembunyikan atau langkau.
- Kekalkan `LICENSE`, `NOTICE` dan `LICENSES/`. Kerja ini AGPL-3.0-only.

## Jangan

- **JANGAN** `supabase link`, `supabase db push`, `supabase db pull` atau apa-apa
  arahan Supabase terhadap projek remote/hosted. Repo ini untuk stack
  **tempatan** sahaja. `db push` pada projek sebenar boleh memadam perbualan
  pelanggan.
- Jangan tambah fail `.env`, token, kunci API atau kredensial ke git. Guna
  `.env.local` (sudah di-`.gitignore`).
- Jangan hidupkan integrasi luar (WhatsApp, emel, AI berbayar, webhook) secara
  lalai. Ia mesti kekal mati sehingga seseorang mengkonfigurasinya.
- Jangan simpan kata laluan dalam repo. Akaun demo tempatan
  (`admin@contoh.test`, `agen@contoh.test`) dapat kata laluan rawak daripada
  `npm run demo:akaun`; ia dicetak di terminal, bukan dikomit.

## Peta cepat

- Isu & Tindakan: `src/app/(dashboard)/issues`, `src/lib/issues`,
  `supabase/migrations/050_issues.sql`
- Belum Dibalas: `src/app/(dashboard)/ops/unanswered`,
  `src/components/ops/unanswered-board.tsx`, `src/lib/ops/`
- Skema: `supabase/migrations/` (001 → 058, ikut turutan; jangan ubah migrasi
  lama yang sudah ada — tambah fail baharu bernombor seterusnya)
- Data ujian: `supabase/seed.sql`
