// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/reach/public-forms.ts and form-views.ts at
// 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: calls the ok_ functions of migration
// 055. A view is counted with the request's own client (the database leaves
// out members of the form's account); OpenKuasa's per-visitor view and
// submit limits need its shared rate-limit table, which CRM does not have,
// so only the database's per-form and per-account throttles apply.
/**
 * What the public form page does, for a visitor who is not signed in. Server
 * only. A visitor has no access to any table: each call goes through one of
 * the database functions made for the purpose.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { type SubmissionOutcome, type SubmissionToSend, submissionOutcome } from "./form-submissions";

/** Everything the public page knows about a form. */
export type PublicForm =
  | {
      accepting: true;
      name: string;
      orgName: string;
      /** The sentence the visitor ticks, the workspace's name already filled in. */
      consentText: string;
    }
  /** A draft or paused form: nothing about it or its workspace is given out. */
  | { accepting: false };

type PublicFormRow = {
  form_name: string | null;
  org_name: string | null;
  accepting: boolean | null;
  consent_text: string | null;
};

/** The form behind a public link, or null when there is none (or the lookup failed). */
export async function getPublicForm(client: SupabaseClient, formId: string): Promise<PublicForm | null> {
  const { data, error } = await client.rpc("ok_get_public_form", { p_form_id: formId });
  if (error) {
    console.error("[public-forms] ok_get_public_form failed:", error.code);
    return null;
  }
  const row = (Array.isArray(data) ? data[0] : data) as PublicFormRow | null | undefined;
  if (!row) return null;
  if (row.accepting !== true || !row.form_name || !row.org_name || !row.consent_text?.trim()) {
    return { accepting: false };
  }
  return { accepting: true, name: row.form_name, orgName: row.org_name, consentText: row.consent_text };
}

/** Counts one view. A count that fails never fails the page. */
export async function recordFormView(client: SupabaseClient, formId: string): Promise<void> {
  try {
    const { error } = await client.rpc("ok_record_form_view", { p_form_id: formId });
    if (error) console.error("[public-forms] ok_record_form_view failed:", error.code);
  } catch (error) {
    console.error("[public-forms] ok_record_form_view failed:", (error as { code?: unknown } | null)?.code ?? "error");
  }
}

/** Sends one checked submission, as the server (service role), the only caller the database allows. */
export async function submitPublicForm(
  service: SupabaseClient,
  formId: string,
  input: SubmissionToSend,
  honeypot = "",
): Promise<SubmissionOutcome> {
  const { data, error } = await service.rpc("ok_submit_public_form", {
    p_form_id: formId,
    p_name: input.name,
    p_email: input.email,
    p_phone: input.phone,
    p_message: input.message,
    p_honeypot: honeypot,
    p_consent: input.consent,
  });
  if (error) {
    console.error("[public-forms] ok_submit_public_form failed:", error.code);
    return { kind: "failed" };
  }
  return submissionOutcome(data);
}
