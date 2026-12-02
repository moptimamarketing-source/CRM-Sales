"use server";

// ============================================================
// Server actions behind the copied OpenKuasa Lead Forms and Appointments
// screens. Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/app/(app)/reach/actions.ts (runForm, the form, form-submission and
// appointment actions) at 316dd985fb6f4c0f377722c09985c3df4ff35434,
// licensed under AGPL-3.0-only (see LICENSE and NOTICE). Modified for PTMO
// CRM on 2026-11-16: access is requireOpenKuasaPreviewAccess (owner/admin);
// writes go to migration 055's ok_ tables by account_id.
// ============================================================

import { revalidatePath } from "next/cache";
import type { ZodType } from "zod";
import { z } from "zod";

import { requireOpenKuasaPreviewAccess } from "@/lib/openkuasa/crm/preview-access";
import { createCrmReachData } from "@/lib/openkuasa/reach/data";
import type { FormSubmission } from "@/lib/openkuasa/reach/types";
import {
  type CapResult,
  type ReachWriteContext,
  createAppointment,
  createAppointmentInput,
  createForm,
  createFormInput,
  deleteAppointment,
  deleteAppointmentInput,
  deleteForm,
  deleteFormInput,
  deleteFormSubmission,
  deleteFormSubmissionInput,
  setAppointmentStatus,
  setAppointmentStatusInput,
  setFormStatus,
  setFormStatusInput,
  updateAppointment,
  updateAppointmentInput,
  updateForm,
  updateFormInput,
} from "@/lib/openkuasa/reach/writes";

const LEAD_FORMS_PATHS = ["/preview/openkuasa/lead-forms"];
const APPOINTMENTS_PATHS = ["/preview/openkuasa/appointments", "/preview/openkuasa/calendar"];

async function writeCtx(): Promise<ReachWriteContext> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return { client: ctx.supabase, accountId: ctx.accountId };
}

/** Guard -> parse (the schema's own message) -> capability -> revalidate. */
async function runIn<I, O>(
  paths: string[],
  schema: ZodType<I>,
  input: unknown,
  fn: (ctx: ReachWriteContext, parsed: I) => Promise<CapResult<O>>,
): Promise<CapResult<O>> {
  const ctx = await writeCtx();
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "That input was not valid." };
  }
  const result = await fn(ctx, parsed.data);
  if (result.ok) for (const path of paths) revalidatePath(path);
  return result;
}

export async function createFormAction(input: unknown) {
  return runIn(LEAD_FORMS_PATHS, createFormInput, input, createForm);
}
export async function updateFormAction(input: unknown) {
  return runIn(LEAD_FORMS_PATHS, updateFormInput, input, updateForm);
}
export async function setFormStatusAction(input: unknown) {
  return runIn(LEAD_FORMS_PATHS, setFormStatusInput, input, setFormStatus);
}
export async function deleteFormAction(input: unknown) {
  return runIn(LEAD_FORMS_PATHS, deleteFormInput, input, deleteForm);
}

const listFormSubmissionsInput = z.object({ formId: z.string().uuid() });

/** One form's newest submissions, for its panel. */
export async function listFormSubmissionsAction(input: unknown): Promise<CapResult<FormSubmission[]>> {
  const ctx = await writeCtx();
  const parsed = listFormSubmissionsInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That form was not found." };
  try {
    const data = createCrmReachData(ctx.client, ctx.accountId);
    return { ok: true, data: await data.listFormSubmissions(parsed.data.formId) };
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "unknown";
    console.error("[openkuasa/lead-forms] listFormSubmissions failed:", code);
    return { ok: false, error: "The submissions could not be loaded. Please try again." };
  }
}

export async function deleteFormSubmissionAction(input: unknown) {
  return runIn(LEAD_FORMS_PATHS, deleteFormSubmissionInput, input, deleteFormSubmission);
}

export async function createAppointmentAction(input: unknown) {
  return runIn(APPOINTMENTS_PATHS, createAppointmentInput, input, createAppointment);
}
export async function updateAppointmentAction(input: unknown) {
  return runIn(APPOINTMENTS_PATHS, updateAppointmentInput, input, updateAppointment);
}
export async function setAppointmentStatusAction(input: unknown) {
  return runIn(APPOINTMENTS_PATHS, setAppointmentStatusInput, input, setAppointmentStatus);
}
export async function deleteAppointmentAction(input: unknown) {
  return runIn(APPOINTMENTS_PATHS, deleteAppointmentInput, input, deleteAppointment);
}
