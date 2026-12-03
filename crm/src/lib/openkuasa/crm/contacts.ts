// ============================================================
// Contacts for the OpenKuasa preview, read from PTMO CRM tables.
//
// Same exports and return shape as OpenKuasa's src/lib/crm/contacts.ts
// (listCrmContacts, getCrmContact), so the copied screen and page wiring
// work unchanged; the queries target CRM's `contacts`, `contact_tags`,
// `tags`, `conversations` and `profiles` instead of `crm_contacts`.
//
// Scope: every query filters on the caller's active account. RLS
// (is_account_member) already limits rows to that zone; the explicit
// filter is the second lock, as OpenKuasa filters on org_id.
//
// ownerNames is copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/contacts.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434,
// licensed under AGPL-3.0-only (see LICENSE and NOTICE). Modified for PTMO
// CRM on 2026-11-16: takes user ids and reads CRM `profiles`.
//
// Server-only: callers pass the RLS-scoped client from
// requireOpenKuasaPreviewAccess().
// ============================================================

import type { SupabaseClient } from "@supabase/supabase-js";

import { mapContactRow, type CrmContactRow } from "./contacts-adapter";
import type { CrmContact, CrmContactsResult } from "./types";

const CONTACT_COLUMNS =
  "id,name,email,company,phone,phone_normalized,user_id,created_at,lead_status,lead_score,country";

/** Ids per `.in()` filter, so request URLs stay short however many contacts load. */
const ID_CHUNK = 100;

function chunks<T>(items: readonly T[], size = ID_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Only a PostgREST code, never row data, goes to the log. */
function logExtraFailure(what: string, error: unknown) {
  const code =
    error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "unknown";
  console.error(`[openkuasa/contacts] could not load ${what}`, code);
}

/**
 * Copied from OpenKuasa: the person in charge's display name is the full
 * name if set, otherwise the part of the email before the `@`. A name that
 * cannot be read is left blank and never fails the page.
 */
export async function ownerNames(client: SupabaseClient, userIds: readonly string[]) {
  const names = new Map<string, string>();
  const ids = [...new Set(userIds.filter(Boolean))];
  if (ids.length === 0) return names;

  for (const part of chunks(ids)) {
    const { data, error } = await client.from("profiles").select("user_id,full_name,email").in("user_id", part);
    if (error) {
      logExtraFailure("owner names", error);
      return names;
    }
    for (const p of (data ?? []) as { user_id: string; full_name: string | null; email: string | null }[]) {
      const name = p.full_name?.trim() || p.email?.split("@")[0].trim() || "";
      if (name) names.set(p.user_id, name);
    }
  }
  return names;
}

/** Tag names per contact, alphabetical. A failed read leaves contacts untagged. */
export async function tagsByContact(client: SupabaseClient, accountId: string, contactIds: readonly string[]) {
  const result = new Map<string, string[]>();
  if (contactIds.length === 0) return result;

  const { data: tags, error: tagsError } = await client.from("tags").select("id,name").eq("account_id", accountId);
  if (tagsError) {
    logExtraFailure("tags", tagsError);
    return result;
  }
  const names = new Map((tags ?? []).map((t: { id: string; name: string }) => [t.id, t.name]));

  for (const part of chunks(contactIds)) {
    const { data, error } = await client.from("contact_tags").select("contact_id,tag_id").in("contact_id", part);
    if (error) {
      logExtraFailure("contact tags", error);
      return new Map<string, string[]>();
    }
    for (const link of (data ?? []) as { contact_id: string; tag_id: string }[]) {
      const name = names.get(link.tag_id);
      if (!name) continue;
      const list = result.get(link.contact_id) ?? [];
      list.push(name);
      result.set(link.contact_id, list);
    }
  }
  for (const list of result.values()) list.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  return result;
}

/** Latest message time per contact across its conversations. A failed read leaves it blank. */
async function lastInteractionByContact(client: SupabaseClient, accountId: string, contactIds: readonly string[]) {
  const latest = new Map<string, string>();
  if (contactIds.length === 0) return latest;

  for (const part of chunks(contactIds)) {
    const { data, error } = await client
      .from("conversations")
      .select("contact_id,last_message_at")
      .eq("account_id", accountId)
      .in("contact_id", part)
      .not("last_message_at", "is", null);
    if (error) {
      logExtraFailure("last interactions", error);
      return new Map<string, string>();
    }
    for (const row of (data ?? []) as { contact_id: string; last_message_at: string }[]) {
      const seen = latest.get(row.contact_id);
      if (!seen || Date.parse(row.last_message_at) > Date.parse(seen)) latest.set(row.contact_id, row.last_message_at);
    }
  }
  return latest;
}

async function withExtras(client: SupabaseClient, accountId: string, rows: CrmContactRow[]): Promise<CrmContact[]> {
  const ids = rows.map((r) => r.id);
  // Fetched together: each trip to the database costs about the same.
  const [owners, tags, lastSeen] = await Promise.all([
    ownerNames(
      client,
      rows.map((r) => r.user_id),
    ),
    tagsByContact(client, accountId, ids),
    lastInteractionByContact(client, accountId, ids),
  ]);
  return rows.map((row) =>
    mapContactRow(row, {
      ownerName: owners.get(row.user_id) ?? null,
      tags: tags.get(row.id) ?? [],
      lastInteractionAt: lastSeen.get(row.id) ?? null,
    }),
  );
}

/**
 * The newest `limit` contacts of the account, with the total count. Throws
 * when the contacts themselves cannot be read, so the page can say so;
 * tags, owners and last interaction are extras that degrade to blank.
 */
export async function listCrmContacts(
  client: SupabaseClient,
  accountId: string,
  limit = 20,
): Promise<CrmContactsResult> {
  const { data, count, error } = await client
    .from("contacts")
    .select(CONTACT_COLUMNS, { count: "exact" })
    .eq("account_id", accountId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw error;

  const rows = (data ?? []) as unknown as CrmContactRow[];
  return {
    contacts: await withExtras(client, accountId, rows),
    total: count ?? rows.length,
  };
}

/** One contact of the account by id, for a link beyond the ones loaded. Null when there is none. */
export async function getCrmContact(
  client: SupabaseClient,
  accountId: string,
  id: string,
): Promise<CrmContact | null> {
  const { data, error } = await client
    .from("contacts")
    .select(CONTACT_COLUMNS)
    .eq("account_id", accountId)
    .eq("id", id)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const [contact] = await withExtras(client, accountId, [data as unknown as CrmContactRow]);
  return contact;
}
