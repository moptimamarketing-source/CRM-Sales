// Integration check for the Deals writes against the isolated local stack
// (the isolated local stack, with 053) and real RLS. Skipped unless
// OKPILOT_SUPABASE_URL and OKPILOT_SUPABASE_ANON_KEY are set. It creates a
// pipeline called "Ujian tulis …" and deals in it, and deletes them after.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";

import { ContactFormError } from "./contact-writes";
import {
  addCrmPipelineStage,
  createCrmDeal,
  createCrmPipeline,
  deleteCrmDeal,
  deleteCrmPipeline,
  deleteCrmPipelineStage,
  markCrmDealLost,
  moveCrmDeal,
  moveCrmPipelineStage,
  parseCrmDealForm,
  reopenCrmDeal,
  saveRequireLostReason,
  setDefaultCrmPipeline,
  updateCrmPipelineStage,
} from "./deal-writes";
import { getCrmDeal, listCrmDeals, listCrmPipelines } from "./deals";
import { listContactsForExport, loadCrmSettings, loadCrmSettingsOverview, saveCrmSettings } from "./settings";

const URL = process.env.OKPILOT_SUPABASE_URL;
const ANON = process.env.OKPILOT_SUPABASE_ANON_KEY;
const NAME = `Ujian tulis ${Date.now()}`;

type Session = { client: SupabaseClient; accountId: string; userId: string; profileId: string };

async function signedIn(email: string): Promise<Session> {
  const client = createClient(URL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password: process.env.OKPILOT_PASSWORD! });
  if (error || !data.user) throw new Error(`sign-in failed for ${email}`);
  const { data: profile } = await client.from("profiles").select("id,account_id").eq("user_id", data.user.id).single();
  return { client, accountId: profile!.account_id as string, userId: data.user.id, profileId: profile!.id as string };
}

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}

let admin: Session | undefined;
let pipelineId: string | undefined;
let originalDefault: string | undefined;

afterAll(async () => {
  if (!admin || !pipelineId) return;
  await saveRequireLostReason(admin.client, admin, false);
  if (originalDefault) await setDefaultCrmPipeline(admin.client, admin.accountId, originalDefault);
  await admin.client.from("deals").delete().eq("account_id", admin.accountId).eq("pipeline_id", pipelineId);
  await admin.client.from("pipelines").delete().eq("id", pipelineId).eq("account_id", admin.accountId);
});

describe.skipIf(!URL || !ANON || !process.env.OKPILOT_PASSWORD)("Deals writes against the local pilot stack", () => {
  it("creates a pipeline, moves a deal to Won and back, and enforces the lost-reason rule", async () => {
    admin = await signedIn("admin@okpilot.test");
    const { client, accountId } = admin;
    originalDefault = (await listCrmPipelines(client, accountId))[0]?.id;

    pipelineId = await createCrmPipeline(client, admin, NAME, ["Lead", "Proposal", "Won"]);
    let pipeline = (await listCrmPipelines(client, accountId)).find((p) => p.id === pipelineId)!;
    expect(pipeline.stages.map((s) => [s.name, s.probability])).toEqual([
      ["Lead", 33],
      ["Proposal", 67],
      ["Won", 100],
    ]);

    await addCrmPipelineStage(client, accountId, pipelineId, "Negotiation");
    pipeline = (await listCrmPipelines(client, accountId)).find((p) => p.id === pipelineId)!;
    expect(pipeline.stages.map((s) => s.name)).toEqual(["Lead", "Proposal", "Negotiation", "Won"]);
    const [lead, proposal, negotiation, won] = pipeline.stages;

    await updateCrmPipelineStage(client, accountId, pipelineId, negotiation.id, "Rundingan", 80);
    await moveCrmPipelineStage(client, accountId, pipelineId, negotiation.id, "up");
    pipeline = (await listCrmPipelines(client, accountId)).find((p) => p.id === pipelineId)!;
    expect(pipeline.stages.map((s) => [s.name, s.probability])).toEqual([
      ["Lead", 33],
      ["Rundingan", 80],
      ["Proposal", 67],
      ["Won", 100],
    ]);

    const { data: contact } = await client.from("contacts").select("id").eq("account_id", accountId).limit(1).single();
    const fields = parseCrmDealForm(
      form({ title: NAME, contactId: contact!.id, stageId: lead.id, value: "RM 18,000.50", tag: "VIP", expectedCloseDate: "2026-12-31" }),
    );
    await createCrmDeal(client, admin, fields);
    const deal = (await listCrmDeals(client, accountId)).deals.find((d) => d.title === NAME)!;
    expect(deal).toMatchObject({ value: 18000.5, tag: "VIP", status: "open", owner: "Admin Pilot", expectedClose: "2026-12-31" });

    await moveCrmDeal(client, accountId, deal.id, won.id);
    expect(await getCrmDeal(client, accountId, deal.id)).toMatchObject({ status: "won", wonAt: expect.any(String) });

    await saveRequireLostReason(client, admin, true);
    await expect(markCrmDealLost(client, accountId, deal.id, null)).rejects.toBeInstanceOf(ContactFormError);
    await markCrmDealLost(client, accountId, deal.id, "Harga");
    expect(await getCrmDeal(client, accountId, deal.id)).toMatchObject({ status: "lost", lostReason: "Harga", wonAt: null });

    await reopenCrmDeal(client, accountId, deal.id);
    expect(await getCrmDeal(client, accountId, deal.id)).toMatchObject({ status: "won", lostReason: null });

    await expect(deleteCrmPipelineStage(client, accountId, pipelineId, won.id)).rejects.toThrow(/Move this stage's 1 deal/);
    await deleteCrmPipelineStage(client, accountId, pipelineId, proposal.id);

    await setDefaultCrmPipeline(client, accountId, pipelineId);
    expect((await listCrmPipelines(client, accountId))[0]).toMatchObject({ id: pipelineId, isDefault: true });
    await expect(deleteCrmPipeline(client, accountId, pipelineId)).rejects.toThrow(/1 deal first/);

    await deleteCrmDeal(client, accountId, deal.id);
    expect(await getCrmDeal(client, accountId, deal.id)).toBeNull();
  });

  it("saves the deal rule and exports the account's contacts with tags", async () => {
    const { client, accountId } = admin!;
    await saveCrmSettings(client, admin!, { requireLostReason: true });
    expect(await loadCrmSettings(client, accountId)).toEqual({ requireLostReason: true });
    await saveCrmSettings(client, admin!, { requireLostReason: false });

    const { contacts, complete } = await listContactsForExport(client, accountId);
    expect(complete).toBe(true);
    expect(contacts.length).toBeGreaterThanOrEqual(26);
    expect(contacts.some((c) => (c.tags ?? []).length > 0)).toBe(true);
    const overview = await loadCrmSettingsOverview(client, accountId, "x");
    // Other local test files add and remove contacts in parallel, so only the floor is fixed.
    expect(overview.contacts).toBeGreaterThanOrEqual(26);
    expect(overview.members).toBeGreaterThanOrEqual(1);

    const other = await signedIn("other@okpilot.test");
    expect((await listContactsForExport(other.client, accountId)).contacts).toEqual([]);
    await expect(saveCrmSettings(other.client, { ...other, accountId }, { requireLostReason: true })).rejects.toBeTruthy();
  });

  it("lets another account change nothing here", async () => {
    const other = await signedIn("other@okpilot.test");
    const target = (await listCrmPipelines(admin!.client, admin!.accountId))[0];
    await expect(setDefaultCrmPipeline(other.client, admin!.accountId, target.id)).rejects.toBeInstanceOf(ContactFormError);
    await expect(deleteCrmPipeline(other.client, admin!.accountId, target.id)).rejects.toBeInstanceOf(ContactFormError);
    const anyDeal = (await listCrmDeals(admin!.client, admin!.accountId)).deals[0];
    await expect(deleteCrmDeal(other.client, admin!.accountId, anyDeal.id)).rejects.toBeInstanceOf(ContactFormError);
  });
});
