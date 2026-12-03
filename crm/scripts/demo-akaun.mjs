#!/usr/bin/env node
/**
 * Cipta kata laluan rawak untuk akaun demo TEMPATAN dan paparkannya di
 * terminal anda sendiri.
 *
 * Kenapa skrip ini wujud: kata laluan tidak boleh disimpan dalam repo,
 * dan `supabase db reset` tidak memaparkan NOTICE daripada seed. Jadi
 * selepas seed dijalankan, skrip ini menetapkan kata laluan rawak baharu
 * pada dua akaun demo dan mencetaknya. Kata laluan hanya wujud dalam
 * pangkalan data Docker tempatan anda.
 *
 * Guna: npm run demo:akaun
 *       (atau npm run demo:mula — reset + akaun sekali gus)
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";

const PROJECT = "crm-intern-contoh";
const CONTAINER = `supabase_db_${PROJECT}`;
const OWNER = "admin@contoh.test";
const AGENT = "agen@contoh.test";

const password = `demo-${randomBytes(6).toString("hex")}`;

// Kata laluan dihantar melalui stdin, bukan argumen proses, supaya ia
// tidak muncul dalam senarai proses (`ps`) komputer ini.
const sql = `
UPDATE auth.users
   SET encrypted_password = extensions.crypt('${password}', extensions.gen_salt('bf')),
       updated_at = now()
 WHERE email IN ('${OWNER}', '${AGENT}');
`;

try {
  execFileSync(
    "docker",
    ["exec", "-i", CONTAINER, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-q"],
    { input: sql, stdio: ["pipe", "inherit", "inherit"] },
  );
} catch {
  console.error(`
Gagal menetapkan kata laluan demo.

Pastikan:
  1. Docker Desktop sedang berjalan.
  2. Stack Supabase tempatan sudah dihidupkan dan di-seed:
       supabase start
       supabase db reset
  3. Kontena ${CONTAINER} wujud (semak: docker ps).

Jika projek ini menggunakan nama lain, lihat project_id dalam
supabase/config.toml dan kemas kini CONTAINER dalam skrip ini.
`);
  process.exit(1);
}

console.log(`
Akaun demo tempatan (data rekaan, bukan sistem sebenar):

  owner : ${OWNER}  /  ${password}
  agent : ${AGENT}   /  ${password}

Kata laluan ini dijana pada komputer ini sahaja. Ia tidak disimpan
dalam repo. Jalankan semula skrip ini bila-bila masa untuk kata laluan
baharu.
`);
