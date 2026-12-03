"use server";

// ============================================================
// Server actions behind the copied OpenKuasa Automations screen.
// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/crm/automations-page.tsx (its 'use server' actions) at
// 316dd985fb6f4c0f377722c09985c3df4ff35434, licensed under AGPL-3.0-only
// (see LICENSE and NOTICE). Modified for PTMO CRM on 2026-11-16: gated by
// requireOpenKuasaPreviewAccess; writes ok_automations (migration 054).
// The database (ok_run_automations) runs them; nothing here sends anything.
// ============================================================

import { revalidatePath } from "next/cache";

import {
  createAutomation,
  deleteAutomation,
  parseAutomationForm,
  readAutomationId,
  setAutomationEnabled,
  updateAutomation,
} from "@/lib/openkuasa/crm/automations";
import { ContactFormError } from "@/lib/openkuasa/crm/contact-writes";
import { requireOpenKuasaPreviewAccess } from "@/lib/openkuasa/crm/preview-access";
import type { CrmFormState } from "@/lib/openkuasa/crm/types";

const AUTOMATIONS_PATH = "/preview/openkuasa/automations";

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
    const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "unknown";
    console.error(`[openkuasa/automations] ${failure}`, code);
    return { ok: false, error: `${failure} Please try again.`, values: typedValues(formData) };
  }
  revalidatePath(AUTOMATIONS_PATH);
  return { ok: true };
}

export async function saveAutomationAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "Could not save the automation.", async () => {
    if (formData.has("automationId")) {
      await updateAutomation(ctx.supabase, ctx.accountId, readAutomationId(formData), parseAutomationForm(formData));
    } else {
      await createAutomation(ctx.supabase, ctx.accountId, parseAutomationForm(formData), ctx.userId);
    }
  });
}

export async function switchAutomationAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "Could not switch the automation.", () =>
    setAutomationEnabled(ctx.supabase, ctx.accountId, readAutomationId(formData), formData.get("enabled") === "on"),
  );
}

export async function deleteAutomationAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "Could not delete the automation.", () =>
    deleteAutomation(ctx.supabase, ctx.accountId, readAutomationId(formData)),
  );
}
