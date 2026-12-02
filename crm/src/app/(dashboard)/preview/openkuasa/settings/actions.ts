"use server";

// ============================================================
// Server action behind the copied OpenKuasa Settings screen: the
// account's deal rule. Adapted from OpenKuasa
// (https://github.com/OpenKuasa/OpenKuasa), saveRulesAction in
// src/screens/crm/settings-page.tsx at
// 316dd985fb6f4c0f377722c09985c3df4ff35434, licensed under AGPL-3.0-only
// (see LICENSE and NOTICE). Modified for PTMO CRM on 2026-11-16: writes
// 053's crm_settings for the active account. No notifications action:
// CRM keeps no per-person notification preferences.
// ============================================================

import { revalidatePath } from "next/cache";

import { requireOpenKuasaPreviewAccess } from "@/lib/openkuasa/crm/preview-access";
import { parseCrmSettingsForm, saveCrmSettings } from "@/lib/openkuasa/crm/settings";
import type { CrmFormState } from "@/lib/openkuasa/crm/types";

export async function saveRulesAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  try {
    await saveCrmSettings(ctx.supabase, ctx, parseCrmSettingsForm(formData));
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "unknown";
    console.error("[openkuasa/settings] could not save the deal rule", code);
    return { ok: false, error: "Could not save the deal rule. Please try again.", values: {} };
  }
  revalidatePath("/preview/openkuasa/settings");
  revalidatePath("/preview/openkuasa/deals");
  return { ok: true };
}
