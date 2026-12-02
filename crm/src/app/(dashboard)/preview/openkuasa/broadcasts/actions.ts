"use server";

// ============================================================
// Server actions behind the copied OpenKuasa Broadcast screen.
//
// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/crm/broadcasts-page.tsx (its 'use server' actions) and
// originFromHeaders from src/lib/reach/form-submissions.ts at
// 316dd985fb6f4c0f377722c09985c3df4ff35434, licensed under AGPL-3.0-only
// (see LICENSE and NOTICE). Modified for PTMO CRM on 2026-11-16:
//   - access is requireOpenKuasaPreviewAccess (owner/admin), so the
//     viewer/demo/role branches collapse into it;
//   - the email provider is pilotEmailProvider(): a dry run that records
//     and sends nothing unless OK_EMAIL_DRY_RUN=0. In the dry run the key
//     is not checked with Resend either, so no request leaves the server;
//   - writes go to the ok_ tables and functions of migration 054.
// ============================================================

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import { supabaseAdmin } from "@/lib/ai/admin-client";
import { resumeBroadcast, sendBroadcast, sendTestEmail, type SendContext } from "@/lib/openkuasa/crm/broadcast-send";
import {
  createBroadcast,
  deleteBroadcast,
  parseBroadcastForm,
  readBroadcastId,
  readBroadcastRevision,
  updateBroadcast,
} from "@/lib/openkuasa/crm/broadcasts";
import { ContactFormError } from "@/lib/openkuasa/crm/contact-writes";
import { EmailSettingsError, emailKeyHint, parseEmailSettings, sealEmailKey } from "@/lib/openkuasa/crm/email-key";
import { checkResendKey, isEmailDryRun, pilotEmailProvider } from "@/lib/openkuasa/crm/email-provider";
import { hasKeySecret } from "@/lib/openkuasa/crm/key-crypto";
import { requireOpenKuasaPreviewAccess } from "@/lib/openkuasa/crm/preview-access";
import type { CrmFormState } from "@/lib/openkuasa/crm/types";

const BROADCAST_PATH = "/preview/openkuasa/broadcasts";
const KEY_SAVE_ERROR = "Could not save the email settings. Please try again.";

function errorCode(error: unknown) {
  return error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "unknown";
}

function originFromHeaders(get: (name: string) => string | null): string | null {
  const first = (value: string | null) => value?.split(",")[0]?.trim() || null;
  const host = first(get("x-forwarded-host")) ?? first(get("host"));
  if (!host || !/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return null;
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  const forwarded = first(get("x-forwarded-proto"));
  const proto = forwarded === "http" || forwarded === "https" ? forwarded : local ? "http" : "https";
  return `${proto}://${host}`;
}

/** The address written into unsubscribe links: NEXT_PUBLIC_SITE_URL when set, else this request's. */
function siteOrigin(get: (name: string) => string | null): string | null {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured && /^https?:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(configured)) return configured.replace(/\/+$/, "");
  return originFromHeaders(get);
}

function refused(error: string): CrmFormState {
  return { ok: false, error, values: {} };
}

function typedValues(formData: FormData) {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) if (typeof value === "string") values[key] = value;
  return values;
}

async function runWrite(formData: FormData, failure: string, write: () => Promise<void>): Promise<CrmFormState> {
  try {
    await write();
  } catch (error) {
    if (error instanceof ContactFormError) return { ok: false, error: error.message, values: typedValues(formData) };
    console.error(`[openkuasa/broadcasts] ${failure}`, errorCode(error));
    return { ok: false, error: `${failure} Please try again.`, values: typedValues(formData) };
  }
  revalidatePath(BROADCAST_PATH);
  return { ok: true };
}

export async function saveBroadcastAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "Could not save the broadcast.", async () => {
    if (formData.has("broadcastId")) {
      await updateBroadcast(ctx.supabase, ctx.accountId, readBroadcastId(formData), parseBroadcastForm(formData));
    } else {
      await createBroadcast(ctx.supabase, ctx.accountId, parseBroadcastForm(formData), ctx.userId);
    }
  });
}

export async function deleteBroadcastAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "Could not delete the broadcast.", () =>
    deleteBroadcast(ctx.supabase, ctx.accountId, readBroadcastId(formData)),
  );
}

/** Seals the key for the session's account and stores it through the service-role-only function. */
export async function saveEmailSettingsAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  let settings;
  try {
    settings = parseEmailSettings(formData);
  } catch (error) {
    if (error instanceof EmailSettingsError) return refused(error.message);
    return refused(KEY_SAVE_ERROR);
  }
  if (!hasKeySecret()) {
    return refused("This server is not set up to store keys yet (OK_KEYS_ENCRYPTION_SECRET is missing).");
  }
  if (!isEmailDryRun()) {
    const check = await checkResendKey(settings.apiKey);
    if (check === "invalid") return refused("Resend rejected that key. Check it and try again.");
    if (check === "unreachable") return refused("Could not reach Resend to check the key. Please try again.");
  }
  try {
    const { error } = await supabaseAdmin().rpc("ok_set_email_key", {
      p_account: ctx.accountId,
      p_actor: ctx.userId,
      p_ciphertext: sealEmailKey(settings.apiKey, ctx.accountId),
      p_hint: emailKeyHint(settings.apiKey),
      p_sender_email: settings.senderEmail,
      p_sender_name: settings.senderName,
    });
    if (error) return refused(KEY_SAVE_ERROR);
  } catch {
    return refused(KEY_SAVE_ERROR);
  }
  revalidatePath(BROADCAST_PATH);
  return { ok: true, message: "Email settings saved." };
}

export async function removeEmailSettingsAction(_prev: CrmFormState, _formData: FormData): Promise<CrmFormState> {
  void _formData;
  const ctx = await requireOpenKuasaPreviewAccess();
  const { error } = await ctx.supabase.rpc("ok_clear_email_key");
  if (error) return refused("Could not remove the email settings. Please try again.");
  revalidatePath(BROADCAST_PATH);
  return { ok: true, message: "Email settings removed." };
}

async function sendContext(): Promise<{ denied: string } | { email: string | null; ctx: SendContext }> {
  const access = await requireOpenKuasaPreviewAccess();
  let service;
  try {
    service = supabaseAdmin();
  } catch {
    return { denied: "This server is not set up to send broadcasts yet." };
  }
  const requestHeaders = await headers();
  const { data: profile } = await access.supabase.from("profiles").select("email").eq("user_id", access.userId).maybeSingle();
  return {
    email: (profile as { email?: string | null } | null)?.email ?? null,
    ctx: {
      session: access.supabase,
      service,
      provider: pilotEmailProvider(),
      accountId: access.accountId,
      orgName: access.account.name,
      origin: siteOrigin((name) => requestHeaders.get(name)),
    },
  };
}

export async function sendBroadcastAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const context = await sendContext();
  if ("denied" in context) return refused(context.denied);
  let broadcastId: string;
  let revision: number;
  try {
    broadcastId = readBroadcastId(formData);
    revision = readBroadcastRevision(formData);
  } catch (error) {
    return refused(error instanceof ContactFormError ? error.message : "Could not send the broadcast.");
  }
  try {
    const outcome = await sendBroadcast(context.ctx, broadcastId, revision);
    revalidatePath(BROADCAST_PATH);
    if (!outcome.ok) return refused(outcome.error);
    return {
      ok: true,
      message:
        outcome.failed > 0 ? `Sent to ${outcome.sent}. ${outcome.failed} could not be sent.` : `Sent to ${outcome.sent}.`,
    };
  } catch (error) {
    console.error("[openkuasa/broadcasts] a send failed:", errorCode(error));
    revalidatePath(BROADCAST_PATH);
    return refused("The send did not finish. Check the broadcast before trying anything again.");
  }
}

export async function resumeBroadcastAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const context = await sendContext();
  if ("denied" in context) return refused(context.denied);
  let broadcastId: string;
  try {
    broadcastId = readBroadcastId(formData);
  } catch (error) {
    return refused(error instanceof ContactFormError ? error.message : "Could not retry the broadcast.");
  }
  try {
    const outcome = await resumeBroadcast(context.ctx, broadcastId);
    revalidatePath(BROADCAST_PATH);
    if (!outcome.ok) return refused(outcome.error);
    return {
      ok: true,
      message:
        outcome.failed > 0
          ? `${outcome.sent} sent in all. ${outcome.failed} still could not be sent.`
          : `All ${outcome.sent} sent.`,
    };
  } catch (error) {
    console.error("[openkuasa/broadcasts] a retry failed:", errorCode(error));
    revalidatePath(BROADCAST_PATH);
    return refused("The retry did not finish. Check the broadcast before trying again.");
  }
}

export async function sendTestAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const context = await sendContext();
  if ("denied" in context) return refused(context.denied);
  let broadcastId: string;
  try {
    broadcastId = readBroadcastId(formData);
  } catch (error) {
    return refused(error instanceof ContactFormError ? error.message : "Could not send the test.");
  }
  try {
    const outcome = await sendTestEmail(context.ctx, broadcastId, context.email);
    if (!outcome.ok) return refused(outcome.error);
    return { ok: true, message: `Test sent to ${outcome.to}.` };
  } catch {
    return refused("The test could not be sent.");
  }
}
