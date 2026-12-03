// Integration check for OpenKuasa broadcasts (migration 054) against the
// isolated pilot stack, with the dry-run provider: nothing is emailed.
// Skipped unless OKPILOT_SUPABASE_URL, OKPILOT_SUPABASE_ANON_KEY,
// OKPILOT_SUPABASE_SERVICE_KEY and OK_KEYS_ENCRYPTION_SECRET are set.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";

import { resumeBroadcast, sendBroadcast } from "./broadcast-send";
import { createBroadcast, getBroadcast, listAudienceContacts, listBroadcasts, parseBroadcastForm, updateBroadcast } from "./broadcasts";
import { ContactFormError } from "./contact-writes";
import { emailKeyHint, readEmailKey, sealEmailKey } from "./email-key";
import { dryRunProvider } from "./email-provider";
import { unsubscribeToken, verifyUnsubscribeToken } from "./unsubscribe";

const URL = process.env.OKPILOT_SUPABASE_URL;
const ANON = process.env.OKPILOT_SUPABASE_ANON_KEY;
const SERVICE = process.env.OKPILOT_SUPABASE_SERVICE_KEY;
const READY = Boolean(URL && ANON && SERVICE && process.env.OK_KEYS_ENCRYPTION_SECRET && process.env.OKPILOT_PASSWORD);
const NAME = `Ujian broadcast ${Date.now()}`;

async function signedIn(email: string) {
  const client = createClient(URL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password: process.env.OKPILOT_PASSWORD! });
  if (error || !data.user) throw new Error(`sign-in failed for ${email}`);
  const { data: profile } = await client.from("profiles").select("account_id").eq("user_id", data.user.id).single();
  return { client, accountId: profile!.account_id as string, userId: data.user.id };
}

function form(values: Record<string, string | string[]>) {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) for (const one of [v].flat()) data.append(k, one);
  return data;
}

let service: SupabaseClient | undefined;
let accountId: string | undefined;

afterAll(async () => {
  if (!service || !accountId) return;
  await service.from("ok_broadcasts").delete().eq("account_id", accountId).like("name", "Ujian broadcast %");
  await service.from("ok_email_opt_outs").delete().eq("account_id", accountId);
  await service.from("ok_email_keys").delete().eq("account_id", accountId);
});

describe.skipIf(!READY)("OpenKuasa broadcasts against the local pilot stack (dry run)", () => {
  it("saves a key, sends once to the audience, honours an unsubscribe", async () => {
    const admin = await signedIn("admin@okpilot.test");
    accountId = admin.accountId;
    service = createClient(URL!, SERVICE!, { auth: { persistSession: false } });

    const apiKey = "re_test_pilot_key_1234567890";
    const { error: keyError } = await service.rpc("ok_set_email_key", {
      p_account: accountId,
      p_actor: admin.userId,
      p_ciphertext: sealEmailKey(apiKey, accountId),
      p_hint: emailKeyHint(apiKey),
      p_sender_email: "hello@contoh.test",
      p_sender_name: "PTMO Pilot",
    });
    expect(keyError).toBeNull();
    const key = await readEmailKey(service, accountId);
    expect(key).toMatchObject({ status: "ok", apiKey, senderEmail: "hello@contoh.test" });

    await createBroadcast(admin.client, accountId, parseBroadcastForm(form({ name: NAME, subject: "Tawaran", body: "Hai!", statuses: ["lead", "customer"] })), admin.userId);
    const draft = (await listBroadcasts(admin.client, accountId)).find((b) => b.name === NAME)!;
    const { contacts } = await listAudienceContacts(admin.client, accountId);
    expect(contacts.length).toBeGreaterThanOrEqual(26);

    const ctx = { session: admin.client, service, provider: dryRunProvider, accountId, orgName: "x", origin: "http://localhost:3100" };
    const outcome = await sendBroadcast(ctx, draft.id, draft.revision);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.failed).toBe(0);
    expect(outcome.sent).toBeGreaterThan(0);

    const sent = await getBroadcast(admin.client, accountId, draft.id);
    expect(sent).toMatchObject({ status: "sent", sentCount: outcome.sent });
    await expect(sendBroadcast(ctx, draft.id, draft.revision)).resolves.toMatchObject({ ok: false });
    await expect(resumeBroadcast(ctx, draft.id)).resolves.toMatchObject({ ok: false });
    await expect(updateBroadcast(admin.client, accountId, draft.id, parseBroadcastForm(form({ name: "x", subject: "y", body: "z" })))).rejects.toBeInstanceOf(ContactFormError);

    const { data: rows } = await admin.client.from("ok_broadcast_recipients").select("id,email,status,provider_id").eq("broadcast_id", draft.id);
    expect(rows!.every((r) => r.status === "sent" && String(r.provider_id).startsWith("dry-run-"))).toBe(true);

    const token = unsubscribeToken(rows![0].id);
    expect(verifyUnsubscribeToken(token)).toBe(rows![0].id);
    expect(verifyUnsubscribeToken(`${rows![0].id}.${"A".repeat(43)}`)).toBeNull();
    const { data: done } = await service.rpc("ok_email_unsubscribe", { p_recipient_id: rows![0].id });
    expect(done).toBe(true);
    const { data: outs } = await admin.client.from("ok_email_opt_outs").select("email");
    expect(outs!.map((o) => o.email)).toContain(rows![0].email);

    const other = await signedIn("other@okpilot.test");
    expect(await listBroadcasts(other.client, accountId)).toEqual([]);
    expect((await other.client.from("ok_broadcast_recipients").select("id")).data).toEqual([]);
  });
});
