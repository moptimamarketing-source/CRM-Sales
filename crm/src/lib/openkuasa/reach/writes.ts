// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/reach/capabilities.ts (the appointment, lead form and form
// submission writes) at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: ok_appointments / ok_forms /
// ok_form_submissions of migration 055, scoped by account_id.
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Appointment, Form } from './types';
import {
  FORM_CATEGORY_MAX,
  FORM_COLUMNS,
  FORM_CONSENT_MAX,
  FORM_MESSAGES,
  FORM_NAME_MAX,
  FORM_SLUG_INPUT_PATTERN,
  resolveFormSlug,
} from './forms';

function errorCodeOf(error: unknown): string {
  return error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : 'unknown';
}

export type ReachWriteContext = { client: SupabaseClient; accountId: string };
/**
 * A capability's answer. `stale` (set only by Bendahara's agent note) means the target no longer
 * matches what the suggestion was about: the apply path dismisses the proposal instead of failing it.
 */
export type CapResult<T> = { ok: true; data: T } | { ok: false; error: string; stale?: true };

const WRITE_FAILED = 'That change could not be saved. Please try again.';

/** Logs the DB error's code for triage; callers only ever see the generic user-facing message. */
function writeFailed(fnName: string, error: unknown): { ok: false; error: string } {
  // The code only: a database error's message and details quote the values it refused.
  console.error(`[reach-capability] ${fnName} failed:`, errorCodeOf(error));
  return { ok: false, error: WRITE_FAILED };
}

// ---- Appointments ---------------------------------------------------------
const appointmentStatus = z.enum(['scheduled', 'completed', 'cancelled', 'no_show']);
const APPOINTMENT_COLS = 'id,contact_name,kind,scheduled_at,via,status,created_at';

export const createAppointmentInput = z.object({
  contact_name: z.string().trim().min(1).max(120),
  kind: z.string().trim().min(1).max(120),
  scheduled_at: z.string().datetime(),
  via: z.string().trim().min(1).max(80).optional(),
  status: appointmentStatus.default('scheduled'),
});
export const updateAppointmentInput = z.object({
  id: z.string().uuid(),
  contact_name: z.string().trim().min(1).max(120).optional(),
  kind: z.string().trim().min(1).max(120).optional(),
  scheduled_at: z.string().datetime().optional(),
  via: z.string().trim().min(1).max(80).optional(),
  status: appointmentStatus.optional(),
});
export const setAppointmentStatusInput = z.object({ id: z.string().uuid(), status: appointmentStatus });
export const deleteAppointmentInput = z.object({ id: z.string().uuid() });

export async function createAppointment(
  ctx: ReachWriteContext,
  input: z.input<typeof createAppointmentInput>,
): Promise<CapResult<Appointment>> {
  const values = createAppointmentInput.parse(input);
  const { data, error } = await ctx.client
    .from('ok_appointments')
    .insert({ ...values, account_id: ctx.accountId })
    .select(APPOINTMENT_COLS)
    .single();
  if (error || !data) return writeFailed('createAppointment', error);
  return { ok: true, data: data as unknown as Appointment };
}

export async function updateAppointment(
  ctx: ReachWriteContext,
  input: z.infer<typeof updateAppointmentInput>,
): Promise<CapResult<Appointment>> {
  const { id, ...fields } = updateAppointmentInput.parse(input);
  if (Object.values(fields).every((v) => v === undefined)) {
    return { ok: false, error: 'Nothing to update.' };
  }
  const { data, error } = await ctx.client
    .from('ok_appointments')
    .update(fields)
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .select(APPOINTMENT_COLS)
    .maybeSingle();
  if (error) return writeFailed('updateAppointment', error);
  if (!data) return { ok: false, error: 'That appointment was not found.' };
  return { ok: true, data: data as unknown as Appointment };
}

export async function setAppointmentStatus(
  ctx: ReachWriteContext,
  input: z.infer<typeof setAppointmentStatusInput>,
): Promise<CapResult<Appointment>> {
  const { id, status } = setAppointmentStatusInput.parse(input);
  return updateAppointment(ctx, { id, status });
}

export async function deleteAppointment(
  ctx: ReachWriteContext,
  input: z.infer<typeof deleteAppointmentInput>,
): Promise<CapResult<{ id: string }>> {
  const { id } = deleteAppointmentInput.parse(input);
  const { data, error } = await ctx.client
    .from('ok_appointments')
    .delete()
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .select('id')
    .maybeSingle();
  if (error) return writeFailed('deleteAppointment', error);
  if (!data) return { ok: false, error: 'That appointment was not found.' };
  return { ok: true, data: { id: data.id } };
}

// ─── lead forms ──────────────────────────────────────────────────────────────

const formStatus = z.enum(['draft', 'active', 'paused'], { error: FORM_MESSAGES.status });
const formName = z
  .string({ error: FORM_MESSAGES.name })
  .trim()
  .min(1, FORM_MESSAGES.name)
  .max(FORM_NAME_MAX, FORM_MESSAGES.nameTooLong);
const formCategory = z
  .string({ error: FORM_MESSAGES.categoryTooLong })
  .trim()
  .max(FORM_CATEGORY_MAX, FORM_MESSAGES.categoryTooLong)
  .nullable();
/** The link, with or without its leading "/". Empty means: derive it from the name. */
const formSlug = z
  .string({ error: FORM_MESSAGES.slug })
  .trim()
  .regex(FORM_SLUG_INPUT_PATTERN, FORM_MESSAGES.slug);
const formChannel = z
  .enum(['whatsapp', 'facebook', 'instagram', 'tiktok'], { error: FORM_MESSAGES.channel })
  .nullable();
const formId = z.string({ error: FORM_MESSAGES.gone }).uuid(FORM_MESSAGES.gone);
/**
 * The sentence a visitor ticks to agree. Counted per character, as the
 * database counts it. Left out of a new form, the database's default is used.
 */
const formConsent = z
  .string({ error: FORM_MESSAGES.consent })
  .trim()
  .min(1, FORM_MESSAGES.consent)
  .refine((text) => [...text].length <= FORM_CONSENT_MAX, FORM_MESSAGES.consentTooLong);

export const createFormInput = z.object({
  name: formName,
  category: formCategory.default(null),
  slug: formSlug.optional(),
  channel: formChannel.default(null),
  status: formStatus.default('draft'),
  consent_text: formConsent.optional(),
});
export const updateFormInput = z.object({
  id: formId,
  name: formName.optional(),
  category: formCategory.optional(),
  slug: formSlug.optional(),
  channel: formChannel.optional(),
  status: formStatus.optional(),
  consent_text: formConsent.optional(),
});
/**
 * What Tuah's createForm and updateForm tools take: the same rules, without the
 * consent sentence. The model is shown exactly what it was shown before the
 * sentence existed, so a form it makes gets the database's default sentence.
 */
export const createFormToolInput = createFormInput.omit({ consent_text: true });
export const updateFormToolInput = updateFormInput.omit({ consent_text: true });
export const setFormStatusInput = z.object({ id: formId, status: formStatus });
export const deleteFormInput = z.object({ id: formId });

/** Postgres unique violation: (org_id, slug) is already taken. */
const UNIQUE_VIOLATION = '23505';

function formWriteFailed(fnName: string, error: unknown): { ok: false; error: string } {
  if ((error as { code?: string } | null)?.code === UNIQUE_VIOLATION) {
    return { ok: false, error: FORM_MESSAGES.slugTaken };
  }
  return writeFailed(fnName, error);
}

export async function createForm(
  ctx: ReachWriteContext,
  input: z.input<typeof createFormInput>,
): Promise<CapResult<Form>> {
  const values = createFormInput.parse(input);
  const slug = resolveFormSlug(values.slug, values.name);
  if (!slug.ok) return slug;
  const { data, error } = await ctx.client
    .from('ok_forms')
    .insert({
      account_id: ctx.accountId,
      name: values.name,
      category: values.category || null,
      slug: slug.slug,
      channel: values.channel,
      status: values.status,
      // Left out, the database gives the form its default sentence.
      ...(values.consent_text !== undefined ? { consent_text: values.consent_text } : {}),
    })
    .select(FORM_COLUMNS)
    .single();
  if (error || !data) return formWriteFailed('createForm', error);
  return { ok: true, data: data as unknown as Form };
}

export async function updateForm(
  ctx: ReachWriteContext,
  input: z.input<typeof updateFormInput>,
): Promise<CapResult<Form>> {
  const { id, slug: rawSlug, category, ...rest } = updateFormInput.parse(input);
  const fields: Record<string, unknown> = { ...rest };
  if (category !== undefined) fields.category = category || null;
  if (rawSlug !== undefined) {
    // An emptied link is derived again from the name sent with it.
    const slug = resolveFormSlug(rawSlug, rest.name);
    if (!slug.ok) return slug;
    fields.slug = slug.slug;
  }
  if (Object.values(fields).every((v) => v === undefined)) {
    return { ok: false, error: 'Nothing to update.' };
  }
  const { data, error } = await ctx.client
    .from('ok_forms')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .select(FORM_COLUMNS)
    .maybeSingle();
  if (error) return formWriteFailed('updateForm', error);
  if (!data) return { ok: false, error: FORM_MESSAGES.gone };
  return { ok: true, data: data as unknown as Form };
}

/** Activate or pause a form (or move it back to draft). */
export async function setFormStatus(
  ctx: ReachWriteContext,
  input: z.input<typeof setFormStatusInput>,
): Promise<CapResult<Form>> {
  const { id, status } = setFormStatusInput.parse(input);
  return updateForm(ctx, { id, status });
}

export async function deleteForm(
  ctx: ReachWriteContext,
  input: z.input<typeof deleteFormInput>,
): Promise<CapResult<{ id: string }>> {
  const { id } = deleteFormInput.parse(input);
  const { data, error } = await ctx.client
    .from('ok_forms')
    .delete()
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .select('id')
    .maybeSingle();
  if (error) return formWriteFailed('deleteForm', error);
  if (!data) return { ok: false, error: FORM_MESSAGES.gone };
  return { ok: true, data: { id: data.id } };
}

// ─── lead form submissions ───────────────────────────────────────────────────
// Submissions are written only by the public page (through submit_public_form).
// A member with write access may delete one; nothing can edit one.

const SUBMISSION_GONE = 'That submission no longer exists.';

export const deleteFormSubmissionInput = z.object({
  id: z.string({ error: SUBMISSION_GONE }).uuid(SUBMISSION_GONE),
});

/** Deletes one submission. The contact it made is kept. */
export async function deleteFormSubmission(
  ctx: ReachWriteContext,
  input: z.input<typeof deleteFormSubmissionInput>,
): Promise<CapResult<{ id: string }>> {
  const { id } = deleteFormSubmissionInput.parse(input);
  const { data, error } = await ctx.client
    .from('ok_form_submissions')
    .delete()
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .select('id')
    .maybeSingle();
  if (error) return writeFailed('deleteFormSubmission', error);
  if (!data) return { ok: false, error: SUBMISSION_GONE };
  return { ok: true, data: { id: data.id } };
}
