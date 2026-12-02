// Integration check for the Deals adapter against the isolated local stack
// (the isolated local stack, production-shaped). Skipped unless
// OKPILOT_SUPABASE_URL and OKPILOT_SUPABASE_ANON_KEY are set. Read-only.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { listCrmDealContacts, listCrmDeals, listCrmPipelines } from "./deals";

const URL = process.env.OKPILOT_SUPABASE_URL;
const ANON = process.env.OKPILOT_SUPABASE_ANON_KEY;

async function signedIn(email: string): Promise<{ client: SupabaseClient; accountId: string }> {
  const client = createClient(URL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password: process.env.OKPILOT_PASSWORD! });
  if (error || !data.user) throw new Error(`sign-in failed for ${email}`);
  const { data: profile } = await client.from("profiles").select("account_id").eq("user_id", data.user.id).single();
  return { client, accountId: profile!.account_id as string };
}

describe.skipIf(!URL || !ANON || !process.env.OKPILOT_PASSWORD)("Deals adapter against the local pilot stack", () => {
  it("lists the account's pipeline with OpenKuasa chances", async () => {
    const { client, accountId } = await signedIn("admin@okpilot.test");
    const [pipeline] = await listCrmPipelines(client, accountId);
    expect(pipeline).toMatchObject({ name: "Sales Pipeline", isDefault: true });
    expect(pipeline.stages.map((s) => s.probability)).toEqual([10, 30, 50, 70, 100]);
  });

  it("lists the 12 seeded deals with contacts, owners and values", async () => {
    const { client, accountId } = await signedIn("admin@okpilot.test");
    const { deals, total } = await listCrmDeals(client, accountId);
    expect(total).toBe(12);
    expect(deals.filter((d) => d.status === "won")).toHaveLength(2);
    expect(deals.filter((d) => d.status === "lost")).toHaveLength(2);
    expect(deals.find((d) => d.title === "Pakej tadika rakan kongsi")).toMatchObject({
      company: "Tadika Contoh Seri",
      contactName: "Zulaikha Ujian",
      value: 9800,
      owner: "Admin Pilot",
    });
    expect(deals.find((d) => d.title === "Trial 2 minggu")?.owner).toBe("Unassigned");
  });

  it("offers the account's contacts for the deal form", async () => {
    const { client, accountId } = await signedIn("admin@okpilot.test");
    const choices = await listCrmDealContacts(client, accountId);
    expect(choices.length).toBeGreaterThanOrEqual(26);
    expect(choices.some((c) => c.label === "Tadika Contoh Seri — Aminah Contoh")).toBe(true);
  });

  it("shows another account no deals or pipelines of this one", async () => {
    const admin = await signedIn("admin@okpilot.test");
    const other = await signedIn("other@okpilot.test");
    expect((await listCrmDeals(other.client, admin.accountId)).total).toBe(0);
    expect(await listCrmPipelines(other.client, admin.accountId)).toEqual([]);
  });
});
