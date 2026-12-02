'use server';

// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/app/f/[formId]/actions.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: submits through CRM's service-role
// client to ok_submit_public_form (055); a phone is required.

import { z } from 'zod';
import {
  CONSENT_FIELD,
  HONEYPOT_FIELD,
  SUBMISSION_MESSAGES,
  type SubmissionErrors,
  type SubmissionValues,
  parseSubmission,
} from '@/lib/openkuasa/reach/form-submissions';
import { supabaseAdmin } from '@/lib/ai/admin-client';
import { submitPublicForm } from '@/lib/openkuasa/reach/public-forms';

/** What the public form shows after a submission has been tried. */
export type PublicFormState =
  | {
      /** The response was taken: show the thank-you. */
      done?: true;
      /** The form stopped taking responses while it was open. */
      closed?: true;
      /** A problem with the whole submission. */
      error?: string;
      /** A problem with one field, shown beside it. */
      errors?: SubmissionErrors;
      /** What was typed, so a rejected form is not emptied. */
      values?: SubmissionValues;
      /** Whether the consent box was ticked, so a rejected form keeps it. */
      consented?: boolean;
    }
  | undefined;

/** Longer than any field may be, so an absurd value is cut before it is checked. */
const READ_LIMIT = 4000;

function read(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value.slice(0, READ_LIMIT) : '';
}

/**
 * Takes a visitor's submission. Runs for anyone, signed in or not, so nothing
 * here is trusted: the fields are checked, then checked again by the database.
 */
export async function submitPublicFormAction(
  formId: string,
  _prev: PublicFormState,
  formData: FormData,
): Promise<PublicFormState> {
  const values: SubmissionValues = {
    name: read(formData, 'name'),
    email: read(formData, 'email'),
    phone: read(formData, 'phone'),
    message: read(formData, 'message'),
  };

  // A ticked native box posts "on"; anything else is not agreement.
  const consented = formData.get(CONSENT_FIELD) === 'on';

  // A script filled the field no person can see: thank it and keep nothing.
  if (read(formData, HONEYPOT_FIELD).trim()) return { done: true };

  // Every problem at once: the fields, and the box when it was left unticked.
  const parsed = parseSubmission(values);
  const consentError = consented ? {} : { consent: SUBMISSION_MESSAGES.consent };
  if (!parsed.ok) return { errors: { ...parsed.errors, ...consentError }, values, consented };
  if (!consented) return { errors: consentError, values, consented };

  if (!z.uuid().safeParse(formId).success || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { error: SUBMISSION_MESSAGES.failed, values, consented };
  }

  // Sent by the server as itself: the database takes a response from nobody else.
  // (OpenKuasa's per-visitor limit is left out: CRM has no shared rate-limit
  // table. The database still throttles per form and per account.)
  const outcome = await submitPublicForm(supabaseAdmin(), formId, {
    ...parsed.input,
    consent: consented,
  });
  switch (outcome.kind) {
    case 'ok':
      return { done: true };
    case 'closed':
    case 'not_found':
      return { closed: true };
    case 'throttled':
      return { error: SUBMISSION_MESSAGES.throttled, values, consented };
    case 'invalid':
      return { errors: outcome.errors, values, consented };
    default:
      return { error: SUBMISSION_MESSAGES.failed, values, consented };
  }
}
