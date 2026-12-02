"use server";

// ============================================================
// Server actions behind the copied OpenKuasa Contacts screen (CRM pilot P4a).
// Each one re-checks preview access (owner/admin), then writes through
// src/lib/openkuasa/crm/contact-writes.ts. Same shapes as OpenKuasa's
// CrmContactActions so the copied UI needs no changes to call them.
//
// runWrite is adapted from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/run-write.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434,
// licensed under AGPL-3.0-only (see LICENSE and NOTICE). Modified for PTMO
// CRM on 2026-11-16: logs only an error code, and takes the account context.
// ============================================================

import { revalidatePath } from "next/cache";

import {
  ContactFormError,
  deleteContact,
  importContacts,
  listContactNotes,
  parseContactFields,
  planContactImport,
  readContactId,
  readImportPayload,
  saveContact,
} from "@/lib/openkuasa/crm/contact-writes";
import { completeFollowUp, createFollowUp, parseFollowUpForm, readFollowUpId } from "@/lib/openkuasa/crm/follow-ups";
import { requireOpenKuasaPreviewAccess } from "@/lib/openkuasa/crm/preview-access";
import type { CrmFormState, RecordNote } from "@/lib/openkuasa/crm/types";

const PAGE = "/preview/openkuasa/contacts";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function typedValues(formData: FormData) {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && key !== "payload") values[key] = value;
  }
  return values;
}

function errorCode(error: unknown) {
  return error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "unknown";
}

async function runWrite(
  formData: FormData,
  failure: string,
  write: () => Promise<string | void>,
): Promise<CrmFormState> {
  let message: string | void;
  try {
    message = await write();
  } catch (error) {
    if (error instanceof ContactFormError) return { ok: false, error: error.message, values: typedValues(formData) };
    console.error(`[openkuasa/contacts] ${failure}`, errorCode(error));
    return { ok: false, error: `${failure} Please try again.`, values: typedValues(formData) };
  }
  revalidatePath(PAGE);
  return message ? { ok: true, message } : { ok: true };
}

export async function saveContactAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "The contact could not be saved.", async () => {
    const raw = String(formData.get("contactId") ?? "").trim();
    const id = raw ? readContactId(formData) : null;
    await saveContact(ctx.supabase, ctx, parseContactFields(formData), id);
    return id ? "Contact updated." : "Contact added.";
  });
}

export async function removeContactAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "The contact could not be deleted.", async () => {
    await deleteContact(ctx.supabase, ctx.accountId, readContactId(formData));
    return "Contact deleted.";
  });
}

export async function addFollowUpAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "The follow-up could not be saved.", async () => {
    await createFollowUp(ctx.supabase, parseFollowUpForm(formData, ctx.accountId, ctx.userId));
    return "Follow-up added.";
  });
}

export async function completeFollowUpAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "The follow-up could not be updated.", async () => {
    await completeFollowUp(ctx.supabase, ctx.accountId, readFollowUpId(formData));
    return "Follow-up done.";
  });
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/** Takes `payload`: JSON of `{ table, mapping }` from the import card. */
export async function importContactsAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "Could not import the contacts.", async () => {
    const { table, mapping } = readImportPayload(formData);
    const plan = planContactImport(table, mapping);
    if (plan.rows.length === 0) {
      throw new ContactFormError(
        plan.skipped.length > 0 ? `No rows could be imported. Line ${plan.skipped[0].line}: ${plan.skipped[0].reason}` : "The file has no contacts.",
      );
    }
    const { imported, duplicates } = await importContacts(ctx.supabase, ctx, plan.rows);
    const parts = [`Imported ${plural(imported, "contact", "contacts")}.`];
    if (duplicates > 0) parts.push(`${plural(duplicates, "was", "were")} already in CRM.`);
    if (plan.skipped.length > 0) parts.push(`${plural(plan.skipped.length, "row was", "rows were")} skipped.`);
    return parts.join(" ");
  });
}

/** Read-only: the notes for a contact's pop-up, or null when they cannot be had. */
export async function contactNotesAction(contactId: string): Promise<RecordNote[] | null> {
  const ctx = await requireOpenKuasaPreviewAccess();
  if (!UUID.test(contactId)) return null;
  try {
    return await listContactNotes(ctx.supabase, ctx.accountId, contactId);
  } catch (error) {
    console.error("[openkuasa/contacts] could not load notes", errorCode(error));
    return null;
  }
}
