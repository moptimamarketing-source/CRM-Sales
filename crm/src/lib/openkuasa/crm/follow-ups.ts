// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/follow-ups.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: reads and writes CRM's
// contact_follow_ups (migration 052) scoped by account_id instead of
// crm_activities rows of type 'task' scoped by org_id; throws
// ContactFormError for messages shown beside the form.

import type { SupabaseClient } from "@supabase/supabase-js";

import { ContactFormError } from "./contact-writes";
import type { CrmFollowUp } from "./types";

export type CrmFollowUpInsert = {
  account_id: string;
  contact_id: string;
  title: string;
  /** ISO string, midnight UTC of the chosen date. */
  due_at: string | null;
  owner_user_id?: string;
  created_by?: string;
};

type CrmFollowUpRow = {
  id: string;
  contact_id: string;
  title: string;
  due_at: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TITLE_LENGTH = 200;

/** Postgres foreign-key violation: the contact was deleted meanwhile. */
const FOREIGN_KEY_VIOLATION = "23503";
/** RLS refused the row, e.g. a contact of another account. */
const RLS_VIOLATION = "42501";

function readString(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

/** `YYYY-MM-DD` -> ISO string at midnight UTC; rejects dates that do not exist. */
export function parseDueDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new ContactFormError("Enter a valid due date.");

  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  // Date.UTC rolls 30 Feb over to March, and maps years 0-99 to 1900-1999.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new ContactFormError("Enter a valid due date.");
  }
  return date.toISOString();
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(value);
}

/** Midnight UTC of the date `value` falls on. */
function utcDay(value: Date) {
  return Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate());
}

/** Reads `contactId` (UUID), `title` (required, max 200 chars) and `dueDate` (optional, `YYYY-MM-DD`). */
export function parseFollowUpForm(formData: FormData, accountId: string, userId?: string | null): CrmFollowUpInsert {
  const contactId = readString(formData, "contactId");
  const title = readString(formData, "title");
  const dueDate = readString(formData, "dueDate");

  if (!UUID.test(contactId)) throw new ContactFormError("That contact could not be found.");
  if (!title) throw new ContactFormError("Enter what to follow up on.");
  if (title.length > MAX_TITLE_LENGTH) throw new ContactFormError("Keep the follow-up under 200 characters.");

  return {
    account_id: accountId,
    contact_id: contactId,
    title,
    due_at: dueDate ? parseDueDate(dueDate) : null,
    ...(userId ? { owner_user_id: userId, created_by: userId } : {}),
  };
}

/** Reads `followUpId`, which must be a UUID. */
export function readFollowUpId(formData: FormData): string {
  const id = readString(formData, "followUpId");
  if (!UUID.test(id)) throw new ContactFormError("That follow-up could not be found.");
  return id;
}

export async function createFollowUp(client: SupabaseClient, payload: CrmFollowUpInsert): Promise<void> {
  const { error } = await client.from("contact_follow_ups").insert(payload);
  if (error) {
    if (error.code === FOREIGN_KEY_VIOLATION || error.code === RLS_VIOLATION) {
      throw new ContactFormError("That contact no longer exists.");
    }
    throw error;
  }
}

/** Marks a follow-up done, scoped by id AND account_id. */
export async function completeFollowUp(client: SupabaseClient, accountId: string, id: string): Promise<void> {
  const now = new Date().toISOString();
  const { data, error } = await client
    .from("contact_follow_ups")
    .update({ completed_at: now, updated_at: now })
    .eq("id", id)
    .eq("account_id", accountId)
    .is("completed_at", null)
    .select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new ContactFormError("That follow-up no longer exists.");
}

/**
 * Open follow-ups of the account, grouped by contact id, soonest due first
 * with undated ones last. At most `limit` rows (default 200).
 */
export async function listOpenFollowUps(
  client: SupabaseClient,
  accountId: string,
  limit = 200,
  now: Date = new Date(),
): Promise<Record<string, CrmFollowUp[]>> {
  const { data, error } = await client
    .from("contact_follow_ups")
    .select("id,contact_id,title,due_at")
    .eq("account_id", accountId)
    .is("completed_at", null)
    .order("due_at", { ascending: true, nullsFirst: false })
    .limit(limit);
  if (error) throw error;

  const today = utcDay(now);
  const byContact: Record<string, CrmFollowUp[]> = {};
  for (const row of (data ?? []) as unknown as CrmFollowUpRow[]) {
    const dueAt = row.due_at ? new Date(row.due_at) : null;
    (byContact[row.contact_id] ??= []).push({
      id: row.id,
      contactId: row.contact_id,
      title: row.title,
      due: dueAt ? formatDate(dueAt) : null,
      overdue: dueAt ? utcDay(dueAt) < today : false,
    });
  }
  return byContact;
}
