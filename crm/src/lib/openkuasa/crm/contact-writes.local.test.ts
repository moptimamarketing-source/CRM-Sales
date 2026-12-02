// Integration check for P4a writes against the isolated local stack
// (the isolated local stack) with real RLS. Skipped unless both variables are
// set (see contacts.local.test.ts for the command). It creates contacts with
// +6019999… numbers and removes everything it created afterwards.
//
// Automations are replaced with a recorder: their engine needs a service-role
// client, and this test only has to prove the dispatcher is called.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it, vi } from "vitest";

const dispatched: Array<{ triggerType: string; contactId?: string }> = [];
vi.mock("@/lib/automations/engine", () => ({
  runAutomationsForTrigger: vi.fn(async (input: { triggerType: string; contactId?: string }) => {
    dispatched.push({ triggerType: input.triggerType, contactId: input.contactId });
  }),
}));

import { ContactFormError, deleteContact, importContacts, listContactNotes, planContactImport, saveContact } from "./contact-writes";
import { listCrmContacts } from "./contacts";
import { completeFollowUp, createFollowUp, listOpenFollowUps } from "./follow-ups";

const URL = process.env.OKPILOT_SUPABASE_URL;
const ANON = process.env.OKPILOT_SUPABASE_ANON_KEY;
const PASSWORD = process.env.OKPILOT_PASSWORD!;

type Session = { client: SupabaseClient; accountId: string; userId: string };

async function signedIn(email: string): Promise<Session> {
  const client = createClient(URL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (error || !data.user) throw new Error(`sign-in failed for ${email}`);
  const { data: profile } = await client.from("profiles").select("account_id").eq("user_id", data.user.id).single();
  return { client, accountId: profile!.account_id as string, userId: data.user.id };
}

const created: string[] = [];
let admin: Session | undefined;

afterAll(async () => {
  if (!admin) return;
  for (const id of created) await admin.client.from("contacts").delete().eq("id", id);
  await admin.client.from("tags").delete().eq("account_id", admin.accountId).like("name", "p4-%");
});

describe.skipIf(!URL || !ANON || !process.env.OKPILOT_PASSWORD)("P4a writes against the local pilot stack", () => {
  it("adds a contact with tags, firing tag automations, and it shows in the list", async () => {
    admin = await signedIn("admin@okpilot.test");
    const id = await saveContact(admin.client, admin, {
      name: "Ujian Tambah", email: null, phone: "+60199990001", company: null, tags: ["p4-baru", "contoh-ujian"], leadStatus: "lead", leadScore: 0, country: null,
    }, null);
    created.push(id);

    const { contacts } = await listCrmContacts(admin.client, admin.accountId, 500);
    expect(contacts.find((c) => c.id === id)).toMatchObject({ first: "Ujian", last: "Tambah", tags: ["contoh-ujian", "p4-baru"] });
    expect(dispatched.filter((d) => d.contactId === id && d.triggerType === "tag_added")).toHaveLength(2);
  });

  it("edits name and tags, removing the dropped tag", async () => {
    const id = created[0];
    await saveContact(admin!.client, admin!, {
      name: "Ujian Diedit", email: "edit@example.test", phone: "+60199990001", company: "Syarikat", tags: ["contoh-ujian"], leadStatus: "lead", leadScore: 0, country: null,
    }, id);
    const { contacts } = await listCrmContacts(admin!.client, admin!.accountId, 500);
    expect(contacts.find((c) => c.id === id)).toMatchObject({ first: "Ujian", last: "Diedit", email: "edit@example.test", tags: ["contoh-ujian"] });
  });

  it("refuses a second contact with the same phone number", async () => {
    await expect(saveContact(admin!.client, admin!, {
      name: "Kembar", email: null, phone: "60199990001", company: null, tags: [], leadStatus: "lead", leadScore: 0, country: null,
    }, null)).rejects.toThrow("already exists");
  });

  it("reads notes for the contact, scoped to the account", async () => {
    const id = created[0];
    const { error } = await admin!.client.from("contact_notes").insert({ contact_id: id, user_id: admin!.userId, account_id: admin!.accountId, note_text: "Nota ujian P4" });
    expect(error).toBeNull();
    const notes = await listContactNotes(admin!.client, admin!.accountId, id);
    expect(notes[0]).toMatchObject({ body: "Nota ujian P4", fromAgent: false });
  });

  it("does not let another account edit, delete or read notes of this contact", async () => {
    const other = await signedIn("other@okpilot.test");
    const id = created[0];
    await expect(saveContact(other.client, other, { name: "Rampas", email: null, phone: "+60199990009", company: null, tags: [], leadStatus: "lead", leadScore: 0, country: null }, id))
      .rejects.toBeInstanceOf(ContactFormError);
    await expect(deleteContact(other.client, admin!.accountId, id)).rejects.toBeInstanceOf(ContactFormError);
    expect(await listContactNotes(other.client, admin!.accountId, id)).toEqual([]);
  });

  it("imports new rows once; a second run only counts duplicates", async () => {
    const table = [
      ["First", "Last", "Email", "Phone", "Tags"],
      ["Imp", "Satu", "", "+60199990101", "p4-import"],
      ["Imp", "Dua", "dua@example.test", "+60199990102", "p4-import"],
      ["Imp", "Lama", "", "+60120000101", ""],
    ];
    const mapping = { firstName: 0, lastName: 1, email: 2, phone: 3, company: null, country: null, status: null, leadScore: null, tags: 4 };
    const plan = planContactImport(table, mapping);

    const first = await importContacts(admin!.client, admin!, plan.rows);
    expect(first).toEqual({ imported: 2, duplicates: 1 });
    const second = await importContacts(admin!.client, admin!, plan.rows);
    expect(second).toEqual({ imported: 0, duplicates: 3 });

    const { contacts } = await listCrmContacts(admin!.client, admin!.accountId, 500);
    const imported = contacts.filter((c) => c.phone.startsWith("+6019999010"));
    created.push(...imported.map((c) => c.id));
    expect(imported).toHaveLength(2);
    expect(imported.every((c) => c.tags?.includes("p4-import"))).toBe(true);
  });

  it("saves status, lead score and country (migration 052) and lists them", async () => {
    const id = created[0];
    await saveContact(admin!.client, admin!, {
      name: "Ujian Diedit", email: "edit@example.test", phone: "+60199990001", company: "Syarikat", tags: ["contoh-ujian"],
      leadStatus: "qualified", leadScore: 82, country: "SG",
    }, id);
    const { contacts } = await listCrmContacts(admin!.client, admin!.accountId, 500);
    expect(contacts.find((c) => c.id === id)).toMatchObject({ status: "Qualified", score: 82, country: "SG" });
  });

  it("adds a follow-up, lists it as open, completes it", async () => {
    const id = created[0];
    await createFollowUp(admin!.client, { account_id: admin!.accountId, contact_id: id, title: "Telefon semula", due_at: "2020-01-01T00:00:00.000Z", owner_user_id: admin!.userId, created_by: admin!.userId });
    const open = await listOpenFollowUps(admin!.client, admin!.accountId);
    expect(open[id]?.[0]).toMatchObject({ title: "Telefon semula", overdue: true });
    await completeFollowUp(admin!.client, admin!.accountId, open[id][0].id);
    expect((await listOpenFollowUps(admin!.client, admin!.accountId))[id]).toBeUndefined();
  });

  it("refuses a follow-up on another account's contact, and hides follow-ups across accounts", async () => {
    const other = await signedIn("other@okpilot.test");
    await expect(createFollowUp(other.client, { account_id: other.accountId, contact_id: created[0], title: "Rampas", due_at: null }))
      .rejects.toBeInstanceOf(ContactFormError);
    await expect(createFollowUp(other.client, { account_id: admin!.accountId, contact_id: created[0], title: "Rampas", due_at: null }))
      .rejects.toBeInstanceOf(ContactFormError);
    expect(await listOpenFollowUps(other.client, admin!.accountId)).toEqual({});
  });

  it("deletes the contact", async () => {
    const id = created.shift()!;
    await deleteContact(admin!.client, admin!.accountId, id);
    const { contacts } = await listCrmContacts(admin!.client, admin!.accountId, 500);
    expect(contacts.some((c) => c.id === id)).toBe(false);
  });
});
