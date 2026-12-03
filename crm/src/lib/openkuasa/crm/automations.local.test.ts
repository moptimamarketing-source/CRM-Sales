// Integration check for OpenKuasa automations (migration 054) against the
// isolated pilot stack: rules are saved through the copied data layer and
// the database runs them when a deal or contact changes. Skipped unless
// OKPILOT_SUPABASE_URL and OKPILOT_SUPABASE_ANON_KEY are set.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";

import {
  createAutomation,
  deleteAutomation,
  listAutomations,
  listRecentRuns,
  parseAutomationForm,
  setAutomationEnabled,
} from "./automations";
import { ContactFormError } from "./contact-writes";
import { listCrmPipelines } from "./deals";

const URL = process.env.OKPILOT_SUPABASE_URL;
const ANON = process.env.OKPILOT_SUPABASE_ANON_KEY;
const PREFIX = `Ujian auto ${Date.now()}`;

async function signedIn(email: string) {
  const client = createClient(URL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password: process.env.OKPILOT_PASSWORD! });
  if (error || !data.user) throw new Error(`sign-in failed for ${email}`);
  const { data: profile } = await client.from("profiles").select("account_id").eq("user_id", data.user.id).single();
  return { client, accountId: profile!.account_id as string, userId: data.user.id };
}

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}

let admin: { client: SupabaseClient; accountId: string; userId: string } | undefined;
const made: { contacts: string[] } = { contacts: [] };

afterAll(async () => {
  if (!admin) return;
  for (const a of await listAutomations(admin.client, admin.accountId)) {
    if (a.name.startsWith(PREFIX)) await deleteAutomation(admin.client, admin.accountId, a.id);
  }
  if (made.contacts.length) await admin.client.from("contacts").delete().in("id", made.contacts);
});

describe.skipIf(!URL || !ANON || !process.env.OKPILOT_PASSWORD)("OpenKuasa automations against the local pilot stack", () => {
  it("runs a contact_created rule and a deal_stage rule, and stops when switched off", async () => {
    admin = await signedIn("admin@okpilot.test");
    const { client, accountId, userId } = admin;
    const [pipeline] = await listCrmPipelines(client, accountId);
    const qualified = pipeline.stages[1];

    await createAutomation(client, accountId, parseAutomationForm(form({ name: `${PREFIX} tag`, trigger: "contact_created", action: "add_tag", tag: "Auto Pilot" })), userId);
    await createAutomation(
      client,
      accountId,
      parseAutomationForm(form({ name: `${PREFIX} follow`, trigger: "deal_stage", stageId: qualified.id, action: "add_follow_up", title: "Hubungi semula", dueDays: "3" })),
      userId,
    );

    const { data: contact } = await client
      .from("contacts")
      .insert({ user_id: userId, account_id: accountId, phone: `+6019888${String(Date.now()).slice(-5)}`, name: "Auto Pilot Ujian" })
      .select("id")
      .single();
    made.contacts.push(contact!.id);
    const { data: tagged } = await client.from("contact_tags").select("tags(name)").eq("contact_id", contact!.id);
    expect(JSON.stringify(tagged)).toContain("Auto Pilot");

    const { data: deal } = await client
      .from("deals")
      .insert({ user_id: userId, account_id: accountId, pipeline_id: pipeline.id, stage_id: pipeline.stages[0].id, contact_id: contact!.id, title: PREFIX, value: 100 })
      .select("id")
      .single();
    await client.from("deals").update({ stage_id: qualified.id }).eq("id", deal!.id);
    const { data: follow } = await client.from("contact_follow_ups").select("title").eq("contact_id", contact!.id);
    expect(follow!.map((f) => f.title)).toContain("Hubungi semula");

    const autos = (await listAutomations(client, accountId)).filter((a) => a.name.startsWith(PREFIX));
    expect(autos.every((a) => a.runs >= 1)).toBe(true);
    const runs = await listRecentRuns(client, accountId, autos);
    expect(runs.some((r) => r.contactName === "Auto Pilot Ujian" && r.status === "done")).toBe(true);

    const tagRule = autos.find((a) => a.name.endsWith("tag"))!;
    await setAutomationEnabled(client, accountId, tagRule.id, false);
    const { data: second } = await client
      .from("contacts")
      .insert({ user_id: userId, account_id: accountId, phone: `+6019887${String(Date.now()).slice(-5)}`, name: "Tanpa Auto" })
      .select("id")
      .single();
    made.contacts.push(second!.id);
    const { data: none } = await client.from("contact_tags").select("tag_id").eq("contact_id", second!.id);
    expect(none).toEqual([]);

    await client.from("deals").delete().eq("id", deal!.id);
  });

  it("refuses a stage of another account and shows another account nothing", async () => {
    const other = await signedIn("other@okpilot.test");
    const [pipeline] = await listCrmPipelines(admin!.client, admin!.accountId);
    await expect(
      createAutomation(
        other.client,
        other.accountId,
        parseAutomationForm(form({ name: `${PREFIX} asing`, trigger: "deal_stage", stageId: pipeline.stages[0].id, action: "set_status", status: "qualified" })),
        other.userId,
      ),
    ).rejects.toBeInstanceOf(ContactFormError);
    expect((await listAutomations(other.client, admin!.accountId)).length).toBe(0);
  });
});
