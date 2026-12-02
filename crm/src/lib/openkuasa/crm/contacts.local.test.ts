// Integration check against the isolated local stack
// with real RLS. Skipped unless all three variables are set, so `npm test`
// and CI never need a database:
//
//   OKPILOT_SUPABASE_URL=http://127.0.0.1:56321 \
//   OKPILOT_SUPABASE_ANON_KEY=<anon key from `supabase status`> \
//   OKPILOT_PASSWORD=<password you chose for the @okpilot.test users> \
//   npx vitest run src/lib/openkuasa/crm/contacts.local.test.ts
//
// Needs the users from supabase/seeds/openkuasa-pilot-contacts.sql plus
// other@okpilot.test (a user in a different account, created the same way).
// Read-only: it signs in and lists, nothing else.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { listCrmContacts } from "./contacts";

const URL = process.env.OKPILOT_SUPABASE_URL;
const ANON = process.env.OKPILOT_SUPABASE_ANON_KEY;
const PASSWORD = process.env.OKPILOT_PASSWORD!;

/** The seed's contacts; the write test's temporary rows use +6019999… */
function seededOnly<T extends { phone: string }>(contacts: T[]): T[] {
  return contacts.filter((c) => !c.phone.startsWith("+6019999"));
}

async function signedIn(email: string): Promise<{ client: SupabaseClient; accountId: string }> {
  const client = createClient(URL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (error || !data.user) throw new Error(`sign-in failed for ${email}`);
  const { data: profile, error: profileError } = await client
    .from("profiles")
    .select("account_id")
    .eq("user_id", data.user.id)
    .single();
  if (profileError || !profile?.account_id) throw new Error(`no account for ${email}`);
  return { client, accountId: profile.account_id as string };
}

describe.skipIf(!URL || !ANON || !process.env.OKPILOT_PASSWORD)("listCrmContacts against the local pilot stack", () => {
  it("gives the admin all 26 seeded contacts, mapped", async () => {
    const { client, accountId } = await signedIn("admin@okpilot.test");
    const listed = await listCrmContacts(client, accountId, 500);
    // contact-writes.local.test.ts may add +60199990… rows while this runs.
    const contacts = seededOnly(listed.contacts);

    expect(listed.total).toBeGreaterThanOrEqual(26);
    expect(contacts).toHaveLength(26);
    expect(contacts.every((c) => c.tags?.includes("contoh-ujian"))).toBe(true);
    expect(contacts.filter((c) => c.country === "MY")).toHaveLength(23);
    expect(new Set(contacts.map((c) => c.country))).toEqual(new Set(["MY", "SG", "ID"]));
    expect(contacts.find((c) => c.email === "aminah@example.test")).toMatchObject({
      first: "Aminah",
      last: "Contoh",
      company: "Tadika Contoh Seri",
      pic: "Admin Pilot",
      tags: ["contoh-ujian", "ibu-bapa", "trial"],
    });
    expect(contacts.find((c) => c.first === "Hafiz")?.last).toBe("");
  });

  it("gives the agent the same account's contacts (the preview guard, not RLS, keeps agents out of the page)", async () => {
    const admin = await signedIn("admin@okpilot.test");
    const agent = await signedIn("agent@okpilot.test");
    expect(agent.accountId).toBe(admin.accountId);
    expect(seededOnly((await listCrmContacts(agent.client, agent.accountId, 500)).contacts)).toHaveLength(26);
  });

  it("shows nothing across accounts, even when asked for the other account by id", async () => {
    const admin = await signedIn("admin@okpilot.test");
    const other = await signedIn("other@okpilot.test");
    expect(other.accountId).not.toBe(admin.accountId);

    expect((await listCrmContacts(other.client, other.accountId, 500)).total).toBe(0);
    const peek = await listCrmContacts(other.client, admin.accountId, 500);
    expect(peek.total).toBe(0);
    expect(peek.contacts).toEqual([]);
  });

  it("shows nothing to a signed-out caller", async () => {
    const admin = await signedIn("admin@okpilot.test");
    const anon = createClient(URL!, ANON!, { auth: { persistSession: false } });
    expect((await listCrmContacts(anon, admin.accountId, 500)).total).toBe(0);
  });
});
