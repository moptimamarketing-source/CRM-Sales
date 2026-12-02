# CRM Sales & Operation — salinan untuk intern

Salinan bersih kod CRM (Sales + Operation) untuk intern sambung tambah baik.
Semua data dalam repo ini **rekaan**. Tiada data sebenar ibu bapa, pelajar,
staf, cawangan, nombor telefon atau angka jualan.

Asalnya templat [wacrm](https://github.com/ArnasDon/wacrm) (MIT) dan
mengandungi kod daripada [OpenKuasa](https://github.com/OpenKuasa/OpenKuasa)
(AGPL-3.0). Lesen dan atribusi penuh: `LICENSE`, `NOTICE`, `LICENSES/`.
Kerja ini AGPL-3.0-only — sesiapa yang menjalankan aplikasi berhak dapat kod
sumber versi tersebut (laluan `/kod-sumber`).

---

## Mula di sini (Windows, dari kosong)

Sasaran: dari folder repo kosong → aplikasi berjalan dengan data rekaan, dalam
lebih kurang **20–30 minit** (kebanyakannya muat turun).

### 1. Pasang melalui pemasang (klik)

| Perkara | Saiz muat turun | Nota |
| --- | --- | --- |
| **Node.js 22 LTS** — https://nodejs.org | ~30 MB | Pilih `.msi` Windows, klik Next sampai siap |
| **Docker Desktop** — https://www.docker.com/products/docker-desktop/ | ~600 MB | Perlu WSL2. Selepas pasang, **restart**, buka Docker Desktop dan tunggu sehingga "Engine running" |
| **Git for Windows** — https://git-scm.com/download/win | ~60 MB | Pemasang biasa, klik Next |
| **Claude Code** (tab Code dalam app Claude) | — | Pastikan terminal dalam app dibenarkan menjalankan arahan |

**Supabase CLI tidak perlu dipasang berasingan.** Ia sudah ada dalam
`devDependencies` projek, jadi `npm ci` memasangnya dan anda jalankan melalui
`npx supabase ...`. Tiada pemasang global, tiada skrip `irm ... | iex`, dan
tiada `npm install -g`.

```powershell
npx supabase --version
```

> **Apa yang diuji:** salinan ini diuji di macOS dengan `npx supabase` 2.122.0
> daripada `devDependencies` (`start`, `db reset`, `status`, `test db`).
> Langkah yang sama **belum diuji pada Windows**. Versi 3.x CLI menolak
> `[inbucket]` dalam `supabase/config.toml`; itu sebab versi dipin pada
> 2.122.0.

### 2. Sebelum pasang Docker (Windows)

- **Hak admin:** pemasangan Docker Desktop dan `wsl --install` memerlukan akaun
  Windows dengan hak administrator. Jika laptop intern tidak ada hak admin,
  minta IT/Boss pasangkan lebih awal — ini bukan sesuatu yang boleh
  diselesaikan dari dalam Claude Code. *(Andaian: belum diuji di sini.)*
- **Lesen Docker Desktop:** percuma untuk kegunaan peribadi, pendidikan dan
  syarikat kecil. Langganan berbayar diperlukan untuk syarikat besar
  (lebih 250 pekerja **atau** hasil tahunan lebih USD 10 juta). *(Andaian:
  Minda Optima dalam kategori percuma — sahkan dengan Boss/IT.)*
- **Port dikhaskan Hyper-V/WSL2:** Windows kadang-kadang menyimpan julat port
  dinamik untuk Hyper-V, dan `npx supabase start` akan gagal dengan ralat
  "access a socket in a way forbidden". Semak dahulu dalam PowerShell:

  ```powershell
  netsh interface ipv4 show excludedportrange protocol=tcp
  ```

  Jika 56321–56329 termasuk dalam julat yang disenaraikan, restart WinNAT
  (PowerShell sebagai admin) dan semak semula:

  ```powershell
  net stop winnat
  net start winnat
  ```

Ruang cakera diperlukan: lebih kurang **8 GB** (imej Docker Supabase ~3–4 GB,
`node_modules` ~1 GB, baki untuk build).

### 3. Satu arahan untuk Claude (tab Code)

Buka folder repo ini dalam Claude Code, kemudian tampal arahan ini:

```text
Kamu bekerja dalam repo CRM ini pada Windows. Baca README.md dan CLAUDE.md
dahulu, dan patuhi kedua-duanya.

Tugas: sediakan projek ini dari kosong sampai aplikasi berjalan dengan data
rekaan. Jalankan langkah satu per satu; jika satu langkah gagal, berhenti,
tunjukkan ralat penuh dan jangan teruskan.

1. Semak prasyarat: `node -v` (>= 20), `docker info` (Docker Desktop mesti
   "Engine running"), `git --version`.
2. `npm ci --ignore-scripts`  (ini juga memasang Supabase CLI tempatan)
3. `npx supabase start`  (jangan ubah port dalam supabase/config.toml)
4. `npm run demo:mula`  — ini reset pangkalan data TEMPATAN dan mencetak
   akaun demo. Ambil kata laluan daripada output itu.
5. Cipta `.env.local` daripada nilai `npx supabase status`:
   NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
   SUPABASE_SERVICE_ROLE_KEY, ENCRYPTION_KEY (64 hex rawak, jana dengan
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`),
   dan META_APP_SECRET=placeholder-lokal.
   Jangan masukkan .env.local ke git.
6. `npm run build`
7. `npm run dev`
8. Buka http://localhost:3000, log masuk dengan akaun demo tadi, dan sahkan:
   - /issues memaparkan 4 isu contoh
   - /ops/unanswered memaparkan 4 perbualan belum dibalas
9. Laporkan hasil setiap langkah, termasuk ralat dan fail yang diubah.

JANGAN jalankan `supabase link`, `supabase db push` atau apa-apa arahan
terhadap projek Supabase remote. JANGAN guna data sebenar. JANGAN commit
.env.local atau rahsia. JANGAN push ke mana-mana remote.
```

Jika mahu buat sendiri tanpa Claude, langkah 2–8 di atas ialah arahan terminal
yang sama.

### 4. Akaun demo

`npm run demo:mula` menjana kata laluan **rawak** pada komputer anda dan
mencetaknya:

```text
  owner : admin@contoh.test  /  demo-xxxxxxxxxxxx
  agent : agen@contoh.test   /  demo-xxxxxxxxxxxx
```

Kata laluan itu tidak ada dalam repo dan berbeza untuk setiap pemasangan.
Jalankan `npm run demo:akaun` bila-bila masa untuk kata laluan baharu.

### 5. Bila berjaya

- **Isu & Tindakan** — http://localhost:3000/issues
- **Belum Dibalas** — http://localhost:3000/ops/unanswered
- **Inbox** — http://localhost:3000/inbox

---

## Jika Docker terlalu berat

Ini satu-satunya bahagian berat: Supabase tempatan memerlukan Docker Desktop
(~600 MB pemasang, ~3–4 GB imej, dan WSL2). Tiada jalan tempatan yang lebih
ringan dalam repo ini — pangkalan data mesti Postgres dengan sambungan yang
sama.

Pilihan, dari paling mudah:

1. **Pasang Docker Desktop juga** (disyorkan). Ia satu pemasang + satu
   restart; selepas itu semua langkah lain automatik.
2. Guna komputer syarikat lain (Mac/Windows) yang sudah ada Docker.
3. Cipta projek Supabase **peribadi dan percuma** untuk diri sendiri, kemudian
   point `.env.local` ke projek itu. Ini keluar dari komputer anda dan perlu
   **kelulusan Boss** dahulu; data mesti kekal rekaan dan `db push` ke projek
   syarikat tetap dilarang.

---

## Apa yang ada di sini

| Bahagian | Isi |
| --- | --- |
| `src/app/(dashboard)/issues` | **Isu & Tindakan** — aduan/masalah tentang ibu bapa, cawangan atau thread |
| `src/app/(dashboard)/ops/unanswered` | **Belum Dibalas** — worklist perbualan yang pelanggan tunggu jawapan |
| `src/app/(dashboard)/inbox` | Inbox WhatsApp |
| `src/app/(dashboard)/contacts`, `pipelines` | Kenalan dan pipeline jualan |
| `src/app/(dashboard)/preview/openkuasa` | Modul OpenKuasa (broadcast emel, borang lead, sebut harga/invois) — status **preview** |
| `supabase/migrations` | Skema pangkalan data (001 → 057, ikut turutan) |
| `supabase/seed.sql` | Data ujian rekaan: 6 kenalan, 6 perbualan (termasuk belum dibalas), 4 isu |
| `docs/` | Nota pembangun: Docker, API awam, MCP, reka bentuk zon |
| `mcp-server/` | Server MCP (pilihan) |

Status setiap modul, masalah diketahui dan cadangan penambahbaikan:
**`KEADAAN-SEMASA.md`**.

## Ujian dan semakan

```bash
npm test            # vitest — unit + komponen
npm run lint        # eslint (32 warning, 0 error)
npm run typecheck   # tsc --noEmit
npm run build       # next build
```

Ujian SQL RLS (pilihan, perlu stack Supabase tempatan hidup):

```bash
npx supabase db query --local --file supabase/ci/grant-platform-privileges.sql
npx supabase test db --local supabase/tests
```

Beberapa ujian integrasi (`*.local.test.ts`) hanya berjalan jika
`OKPILOT_SUPABASE_URL`, `OKPILOT_SUPABASE_ANON_KEY` dan `OKPILOT_PASSWORD`
ditetapkan; secara lalai ia **dilangkau**.

## Integrasi luar: mati secara lalai

Tiada satu pun di bawah aktif sehingga dikonfigurasi sendiri:

- **WhatsApp / Meta** — perlu `whatsapp_config` dengan token sebenar dan
  `META_APP_SECRET` betul.
- **Emel / broadcast** — perlu penyedia emel dan kunci dalam Settings.
- **AI berbayar** — bring-your-own-key; tiada kunci global.
- **Webhook keluar** — hanya jika endpoint dicipta.

Jangan masukkan kunci sebenar, nombor WhatsApp sebenar atau token Meta ke
dalam repo, seed atau PR.

## Peraturan kerja

Baca **`CLAUDE.md`**. Ringkasnya: kerja pada branch + PR (jangan commit ke
`main`), tiada data sebenar, **jangan** `supabase link` / `db push` ke projek
remote, jangan tambah rahsia, kekalkan lesen AGPL.

## Belum diuji di Windows

Salinan ini disediakan dan diuji penuh di macOS (lihat `KEADAAN-SEMASA.md`).
Langkah Windows dijangka sama, tetapi yang berikut **belum disahkan**:

- `npm ci` dan `next build` pada Windows (path panjang, antivirus yang
  mengunci fail).
- Docker Desktop + WSL2 pada mesin intern (perlu virtualization dalam BIOS,
  hak admin, dan port 56321–56329 tidak dikhaskan Hyper-V).
- Nota hak admin, lesen Docker Desktop dan semakan port di atas ialah
  **andaian** berdasarkan dokumentasi, bukan ujian pada mesin Windows.
- Skrip `scripts/demo-akaun.mjs` memanggil `docker exec` — dijangka sama pada
  Windows, belum dijalankan di sana.
- Port 56321–56329 mesti kosong.

Jika ada yang gagal di Windows, catat dalam PR; jangan ubah skrip hanya untuk
"menyesuaikan" Windows tanpa sebab yang jelas.

## Struktur ringkas

```text
src/app/            laluan Next.js (App Router)
src/components/     komponen UI
src/lib/            logik: ops/, issues/, whatsapp/, openkuasa/, supabase/
supabase/migrations skema SQL
supabase/seed.sql   data ujian rekaan
scripts/            skrip setup demo
docs/               nota pembangun
mcp-server/         server MCP pilihan
```
