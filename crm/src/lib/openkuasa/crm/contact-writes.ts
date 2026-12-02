// ============================================================
// Contact writes for the OpenKuasa preview (CRM pilot P4a).
//
// The copied OpenKuasa form posts firstName / lastName / email / phone /
// company / tags (plus country, status and leadScore, which CRM has no
// columns for yet and so ignores). This module turns that into CRM rows,
// with CRM's rules where the two systems differ (PILOT-CONTACTS-P4-PLAN):
//   - phone is required and unique per account (CRM dedupe rules);
//   - email may be blank, so WhatsApp-only contacts stay editable;
//   - first and last name are joined into CRM's single `name`.
// Tags go through CRM's addContactTagAndDispatch so tag automations
// still fire exactly as they do from the current Contacts page.
//
// parseTags and the form-error idea are copied from OpenKuasa
// (https://github.com/OpenKuasa/OpenKuasa), src/lib/crm/contacts.ts at
// 316dd985fb6f4c0f377722c09985c3df4ff35434, licensed under AGPL-3.0-only
// (see LICENSE and NOTICE). Modified for PTMO CRM on 2026-11-16.
//
// Every query filters on the caller's active account; RLS is the other lock.
// Server-only.
// ============================================================

import type { SupabaseClient } from "@supabase/supabase-js";

import { addContactTagAndDispatch } from "@/lib/contacts/tag-events";
import { removeContactTag } from "@/lib/contacts/tag-write";
import { findExistingContact, isExactMatch, isUniqueViolation, normalizeKey } from "@/lib/contacts/dedupe";
import { assignImportedContactTags } from "@/lib/contacts/resolve-import-tags";

import type { RecordNote } from "./types";

/** A problem with what was typed, safe to show beside the form. */
export class ContactFormError extends Error {}

export type ContactFields = {
  name: string;
  email: string | null;
  phone: string;
  company: string | null;
  tags: string[];
  /** Migration 052. */
  leadStatus: string;
  leadScore: number;
  /** ISO alpha-2, or null to keep deriving it from the phone number. */
  country: string | null;
};

export type WriteContext = { accountId: string; userId: string };

/** At most this many tags per contact, each at most this long (copied from OpenKuasa). */
export const MAX_TAGS = 10;
export const MAX_TAG_LENGTH = 30;

/** How many notes a pop-up lists, newest first (copied from OpenKuasa). */
export const NOTES_SHOWN = 20;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_TAG_COLOR = "#64748b";

function readString(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

/**
 * Copied from OpenKuasa. Tags are typed as one comma-separated line. Blank
 * entries and repeats (ignoring case) are dropped; the first spelling wins.
 */
export function parseTags(value: string): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const part of value.split(",")) {
    const tag = part.trim().replace(/\s+/g, " ");
    if (!tag || seen.has(tag.toLowerCase())) continue;
    if (tag.length > MAX_TAG_LENGTH) {
      throw new ContactFormError(`Keep each tag to ${MAX_TAG_LENGTH} characters or fewer.`);
    }
    seen.add(tag.toLowerCase());
    tags.push(tag);
  }
  if (tags.length > MAX_TAGS) {
    throw new ContactFormError(`Use at most ${MAX_TAGS} tags per contact.`);
  }
  return tags;
}

/** Statuses the form accepts; all are allowed by migration 052 (copied from OpenKuasa). */
const STATUSES = new Set(["lead", "contacted", "qualified", "customer", "archived"]);

/** The words people see for a status, mapped back to the stored value (copied from OpenKuasa). */
const STATUS_ALIASES: Record<string, string> = {
  new: "lead",
  new_lead: "lead",
  new_leads: "lead",
  leads: "lead",
  customers: "customer",
};

/** Copied from OpenKuasa: unknown or blank becomes 'lead'. */
export function normalizeStatus(value: string) {
  const status = value.trim().toLowerCase().replace(/\s+/g, "_");
  if (STATUSES.has(status)) return status;
  return STATUS_ALIASES[status] ?? "lead";
}

/** Copied from OpenKuasa: a whole number from 0 to 100; blank or unreadable is 0. */
export function normalizeScore(value: string) {
  if (!value) return 0;
  const score = Number(value);
  if (!Number.isFinite(score)) return 0;
  return Math.min(100, Math.max(0, Math.round(score)));
}

/** Validates the add/edit form against CRM's rules. */
export function parseContactFields(formData: FormData): ContactFields {
  const first = readString(formData, "firstName");
  const last = readString(formData, "lastName");
  const email = readString(formData, "email").toLowerCase();
  const phone = readString(formData, "phone");
  const company = readString(formData, "company");
  const country = readString(formData, "country").toUpperCase();

  if (!first) throw new ContactFormError("Enter a first name.");
  if (!phone) throw new ContactFormError("Enter a phone number.");
  if (phone.replace(/\D/g, "").length < 6) throw new ContactFormError("Enter a full phone number.");
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new ContactFormError("Enter a valid email.");
  // OpenKuasa defaults a blank country to MY; CRM keeps it blank so the
  // phone number's calling code still decides.
  if (country && !/^[A-Z]{2}$/.test(country)) {
    throw new ContactFormError("Use a two-letter country code, such as MY.");
  }
  const tags = parseTags(readString(formData, "tags"));

  return {
    name: [first, last].filter(Boolean).join(" "),
    email: email || null,
    phone,
    company: company || null,
    tags,
    leadStatus: normalizeStatus(readString(formData, "status")),
    leadScore: normalizeScore(readString(formData, "leadScore")),
    country: country || null,
  };
}

/** The contact id an edit, delete or notes request is about. */
export function readContactId(formData: FormData): string {
  const id = readString(formData, "contactId");
  if (!UUID.test(id)) throw new ContactFormError("That contact could not be found.");
  return id;
}

const DUPLICATE_PHONE = "A contact with this phone number already exists.";

/** Creates a contact, or updates `id`. Returns the contact's id. */
export async function saveContact(
  client: SupabaseClient,
  ctx: WriteContext,
  fields: ContactFields,
  id: string | null,
): Promise<string> {
  const existing = await findExistingContact(client, ctx.accountId, fields.phone);
  if (existing && isExactMatch(existing, fields.phone) && existing.id !== id) {
    throw new ContactFormError(DUPLICATE_PHONE);
  }

  const row = {
    name: fields.name,
    email: fields.email,
    phone: fields.phone,
    company: fields.company,
    lead_status: fields.leadStatus,
    lead_score: fields.leadScore,
    country: fields.country,
  };
  let contactId: string;

  if (id) {
    const { data, error } = await client
      .from("contacts")
      .update({ ...row, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("account_id", ctx.accountId)
      .select("id");
    if (isUniqueViolation(error)) throw new ContactFormError(DUPLICATE_PHONE);
    if (error) throw error;
    if (!data || data.length === 0) throw new ContactFormError("That contact no longer exists.");
    contactId = id;
  } else {
    const { data, error } = await client
      .from("contacts")
      .insert({ ...row, user_id: ctx.userId, account_id: ctx.accountId })
      .select("id")
      .single();
    if (isUniqueViolation(error)) throw new ContactFormError(DUPLICATE_PHONE);
    if (error) throw error;
    contactId = (data as { id: string }).id;
  }

  await syncTags(client, ctx, contactId, fields.tags);
  return contactId;
}

/** Tag ids by lower-cased name for the account, creating any that are missing. */
async function ensureTags(client: SupabaseClient, ctx: WriteContext, names: string[]): Promise<Map<string, string>> {
  const { data: tagRows, error: tagError } = await client
    .from("tags")
    .select("id,name")
    .eq("account_id", ctx.accountId);
  if (tagError) throw tagError;

  const byName = new Map(((tagRows ?? []) as { id: string; name: string }[]).map((t) => [t.name.toLowerCase(), t.id]));
  const seen = new Set<string>();
  const missing = names.filter((n) => {
    const key = n.toLowerCase();
    if (byName.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (missing.length > 0) {
    const { data: created, error } = await client
      .from("tags")
      .insert(missing.map((name) => ({ name, color: DEFAULT_TAG_COLOR, user_id: ctx.userId, account_id: ctx.accountId })))
      .select("id,name");
    if (error) throw error;
    for (const t of (created ?? []) as { id: string; name: string }[]) byName.set(t.name.toLowerCase(), t.id);
  }
  return byName;
}

/**
 * Makes the contact's tags equal `names`: creates missing account tags,
 * removes links that are no longer wanted, and adds new ones through
 * CRM's dispatcher so `tag_added` automations run.
 */
async function syncTags(client: SupabaseClient, ctx: WriteContext, contactId: string, names: string[]) {
  const byName = await ensureTags(client, ctx, names);
  const wanted = new Set(names.map((n) => byName.get(n.toLowerCase())).filter((v): v is string => !!v));

  const { data: links, error: linkError } = await client
    .from("contact_tags")
    .select("tag_id")
    .eq("contact_id", contactId);
  if (linkError) throw linkError;
  const current = new Set(((links ?? []) as { tag_id: string }[]).map((l) => l.tag_id));

  for (const tagId of current) {
    if (!wanted.has(tagId)) await removeContactTag(client, { accountId: ctx.accountId, contactId, tagId });
  }
  for (const tagId of wanted) {
    if (!current.has(tagId)) await addContactTagAndDispatch({ db: client, accountId: ctx.accountId, contactId, tagId });
  }
}

/** Deletes one contact of the account. */
export async function deleteContact(client: SupabaseClient, accountId: string, id: string): Promise<void> {
  const { data, error } = await client.from("contacts").delete().eq("id", id).eq("account_id", accountId).select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new ContactFormError("That contact no longer exists.");
}

/** The newest notes on one contact of the account. Throws when the read fails. */
export async function listContactNotes(
  client: SupabaseClient,
  accountId: string,
  contactId: string,
): Promise<RecordNote[]> {
  const { data, error } = await client
    .from("contact_notes")
    .select("id,note_text,created_at")
    .eq("account_id", accountId)
    .eq("contact_id", contactId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(NOTES_SHOWN);
  if (error) throw error;
  return ((data ?? []) as { id: string; note_text: string; created_at: string }[]).map((row) => ({
    id: row.id,
    body: row.note_text,
    fromAgent: false,
    createdAt: row.created_at,
  }));
}

// ---- Import (P4c) ------------------------------------------------------
// Payload shape and limits copied from OpenKuasa src/lib/crm/import.ts at
// the same revision. Country, status and lead score columns map to the
// 052 fields. CRM differences: phone (not email) is the required
// column, duplicates are judged by phone per account, and tags are attached
// in bulk like CRM's own CSV import (no tag_added automations on import).

/** Rows accepted per import, as in OpenKuasa. */
export const IMPORT_LIMIT = 500;

export type ImportFieldKey =
  | "firstName"
  | "lastName"
  | "email"
  | "phone"
  | "company"
  | "country"
  | "status"
  | "leadScore"
  | "tags";

/** Field -> index of the column that feeds it, or null when no column does. */
export type ImportMapping = Record<ImportFieldKey, number | null>;
export type ImportSkip = { line: number; reason: string };
export type ImportPlan = { rows: ContactFields[]; skipped: ImportSkip[] };
export type ImportResult = { imported: number; duplicates: number };

const IMPORT_KEYS: ImportFieldKey[] = ["firstName", "lastName", "email", "phone", "company", "country", "status", "leadScore", "tags"];

/** Reads `payload` (JSON of `{ table, mapping }`) sent by the import card. */
export function readImportPayload(formData: FormData): { table: string[][]; mapping: ImportMapping } {
  let value: unknown;
  try {
    value = JSON.parse(String(formData.get("payload") ?? ""));
  } catch {
    throw new ContactFormError("The file could not be read. Choose it again.");
  }
  const { table, mapping } = (value ?? {}) as { table?: unknown; mapping?: unknown };
  if (!Array.isArray(table) || !table.every((r) => Array.isArray(r) && r.every((c) => typeof c === "string"))) {
    throw new ContactFormError("The file could not be read. Choose it again.");
  }
  if (!mapping || typeof mapping !== "object") throw new ContactFormError("Choose which column feeds each field.");
  const clean = {} as ImportMapping;
  for (const key of IMPORT_KEYS) {
    const v = (mapping as Record<string, unknown>)[key];
    clean[key] = typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
  }
  return { table: table as string[][], mapping: clean };
}

function cell(row: string[], index: number | null) {
  return index === null ? "" : (row[index] ?? "").trim();
}

/** Validates a table (row 0 = headers) against a mapping. Pure. */
export function planContactImport(table: string[][], mapping: ImportMapping): ImportPlan {
  if (mapping.firstName === null || mapping.phone === null) {
    throw new ContactFormError("Choose the columns for first name and phone.");
  }
  const plan: ImportPlan = { rows: [], skipped: [] };
  const seen = new Map<string, number>();

  for (let i = 1; i < table.length; i += 1) {
    const row = table[i] ?? [];
    const line = i + 1;
    if (row.every((c) => !c.trim())) continue;
    if (plan.rows.length >= IMPORT_LIMIT) {
      plan.skipped.push({ line, reason: `Only the first ${IMPORT_LIMIT} contacts are imported at a time.` });
      continue;
    }
    const form = new FormData();
    for (const key of ["firstName", "lastName", "email", "phone", "company", "country", "status", "leadScore", "tags"] as const) {
      form.set(key, cell(row, mapping[key]));
    }
    let fields: ContactFields;
    try {
      fields = parseContactFields(form);
    } catch (error) {
      plan.skipped.push({ line, reason: error instanceof ContactFormError ? error.message : "Unreadable row." });
      continue;
    }
    const key = normalizeKey(fields.phone);
    const first = seen.get(key);
    if (first !== undefined) {
      plan.skipped.push({ line, reason: `Same phone number as line ${first}.` });
      continue;
    }
    seen.set(key, line);
    plan.rows.push(fields);
  }
  return plan;
}

const LOOKUP_CHUNK = 100;
const INSERT_CHUNK = 200;

/** Inserts the planned rows that are not already contacts of the account. */
export async function importContacts(
  client: SupabaseClient,
  ctx: WriteContext,
  rows: ContactFields[],
): Promise<ImportResult> {
  if (rows.length === 0) return { imported: 0, duplicates: 0 };

  const keys = rows.map((r) => normalizeKey(r.phone));
  const existing = new Set<string>();
  for (let i = 0; i < keys.length; i += LOOKUP_CHUNK) {
    const { data, error } = await client
      .from("contacts")
      .select("phone_normalized")
      .eq("account_id", ctx.accountId)
      .in("phone_normalized", keys.slice(i, i + LOOKUP_CHUNK));
    if (error) throw error;
    for (const r of (data ?? []) as { phone_normalized: string }[]) existing.add(r.phone_normalized);
  }

  const fresh = rows.filter((r) => !existing.has(normalizeKey(r.phone)));
  let duplicates = rows.length - fresh.length;
  const inserted: { id: string; tags: string[] }[] = [];

  for (let i = 0; i < fresh.length; i += INSERT_CHUNK) {
    const chunk = fresh.slice(i, i + INSERT_CHUNK);
    const payload = chunk.map((r) => ({
      name: r.name,
      email: r.email,
      phone: r.phone,
      company: r.company,
      lead_status: r.leadStatus,
      lead_score: r.leadScore,
      country: r.country,
      user_id: ctx.userId,
      account_id: ctx.accountId,
    }));
    const { data, error } = await client.from("contacts").insert(payload).select("id");
    if (!error) {
      ((data ?? []) as { id: string }[]).forEach((row, j) => inserted.push({ id: row.id, tags: chunk[j].tags }));
      continue;
    }
    if (!isUniqueViolation(error)) throw error;
    // Someone added one of these numbers meanwhile: fall back to one at a time.
    for (let j = 0; j < chunk.length; j += 1) {
      const single = await client.from("contacts").insert(payload[j]).select("id").single();
      if (isUniqueViolation(single.error)) {
        duplicates += 1;
        continue;
      }
      if (single.error) throw single.error;
      inserted.push({ id: (single.data as { id: string }).id, tags: chunk[j].tags });
    }
  }

  const tagNames = inserted.flatMap((r) => r.tags);
  if (tagNames.length > 0) {
    const byName = await ensureTags(client, ctx, tagNames);
    await assignImportedContactTags(
      client,
      inserted.map((r) => ({ contactId: r.id, tagNames: r.tags })),
      byName,
    );
  }
  return { imported: inserted.length, duplicates };
}
