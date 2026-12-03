// Integration check for lead forms, appointments and the calendar
// (migration 055) against the isolated local stack. Skipped unless
// OKPILOT_SUPABASE_URL, OKPILOT_SUPABASE_ANON_KEY and
// OKPILOT_SUPABASE_SERVICE_KEY are set.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";

import { loadCrmCalendar } from "../crm/calendar";
import { createCrmReachData } from "./data";
import { getPublicForm, recordFormView, submitPublicForm } from "./public-forms";
import { createAppointment, createForm, setFormStatus } from "./writes";

const URL = process.env.OKPILOT_SUPABASE_URL;
const ANON = process.env.OKPILOT_SUPABASE_ANON_KEY;
const SERVICE = process.env.OKPILOT_SUPABASE_SERVICE_KEY;
const STAMP = String(Date.now()).slice(-6);

async function signedIn(email: string) {
  const client = createClient(URL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password: process.env.OKPILOT_PASSWORD! });
  if (error || !data.user) throw new Error(`sign-in failed for ${email}`);
  const { data: profile } = await client.from("profiles").select("account_id").eq("user_id", data.user.id).single();
  return { client, accountId: profile!.account_id as string };
}

let admin: { client: SupabaseClient; accountId: string } | undefined;
let formId: string | undefined;
let appointmentId: string | undefined;

afterAll(async () => {
  if (!admin) return;
  const service = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
  await service.from("contacts").delete().eq("account_id", admin.accountId).eq("email", `borang${STAMP}@ujian.test`);
  if (formId) await service.from("ok_forms").delete().eq("id", formId);
  if (appointmentId) await service.from("ok_appointments").delete().eq("id", appointmentId);
});

describe.skipIf(!URL || !ANON || !SERVICE || !process.env.OKPILOT_PASSWORD)("Lead forms, appointments and calendar against the local pilot stack", () => {
  it("takes a public submission into a CRM contact and shows it", async () => {
    admin = await signedIn("admin@okpilot.test");
    const ctx = { client: admin.client, accountId: admin.accountId };
    const made = await createForm(ctx, { name: `Borang Ujian ${STAMP}`, category: "Sales" });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    formId = made.data.id;
    expect(made.data.slug).toBe(`borang-ujian-${STAMP}`);

    const anon = createClient(URL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } });
    expect(await getPublicForm(anon, formId)).toEqual({ accepting: false });
    await setFormStatus(ctx, { id: formId, status: "active" });
    expect(await getPublicForm(anon, formId)).toMatchObject({ accepting: true, orgName: "Admin Pilot" });
    await recordFormView(anon, formId);

    const service = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const input = { name: "Borang Ujian", email: `borang${STAMP}@ujian.test`, phone: `0197${STAMP}1`, message: "Nak tahu yuran", consent: true };
    expect(await submitPublicForm(service, formId, { ...input, consent: false })).toMatchObject({ kind: "invalid" });
    expect(await submitPublicForm(service, formId, input)).toEqual({ kind: "ok" });
    expect(await submitPublicForm(anon, formId, input)).toEqual({ kind: "failed" });

    const data = createCrmReachData(admin.client, admin.accountId);
    const form = (await data.listForms()).find((f) => f.id === formId)!;
    expect(form).toMatchObject({ views_count: 1, submissions_count: 1 });
    const [submission] = await data.listFormSubmissions(formId);
    expect(submission).toMatchObject({ name: "Borang Ujian", message: "Nak tahu yuran", contact_id: expect.any(String) });
    expect(submission.consent_text).toContain("Admin Pilot");
  });

  it("books an appointment that the calendar shows", async () => {
    const ctx = { client: admin!.client, accountId: admin!.accountId };
    const when = new Date(Date.now() + 2 * 24 * 3600 * 1000);
    const made = await createAppointment(ctx, { contact_name: "Borang Ujian", kind: "Lawatan pusat", scheduled_at: when.toISOString(), via: "WhatsApp" });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    appointmentId = made.data.id;
    const month = when.toISOString().slice(0, 7);
    const calendar = await loadCrmCalendar(admin!.client, admin!.accountId, month, new Date());
    const items = calendar.days.flatMap((d) => d.items);
    expect(items.some((i) => i.kind === "appointment" && i.label.includes("Borang Ujian"))).toBe(true);

    const other = await signedIn("other@okpilot.test");
    const theirs = createCrmReachData(other.client, admin!.accountId);
    expect(await theirs.listForms()).toEqual([]);
    expect(await theirs.listAppointments()).toEqual([]);
  });
});
