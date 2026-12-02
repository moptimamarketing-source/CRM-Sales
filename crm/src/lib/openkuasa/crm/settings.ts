// ============================================================
// Settings for the OpenKuasa preview, on PTMO CRM tables.
//
// CrmSettings, the contacts export (EXPORT_CONTACTS_MAX, ExportContact,
// cell, contactsCsv, the paging loop of listContactsForExport) and the
// settings overview counts are copied from OpenKuasa
// (https://github.com/OpenKuasa/OpenKuasa), src/lib/crm/settings.ts and
// src/screens/crm/settings-page.tsx at
// 316dd985fb6f4c0f377722c09985c3df4ff35434, licensed under AGPL-3.0-only
// (see LICENSE and NOTICE). Modified for PTMO CRM on 2026-11-16:
//   - the deal rule lives in 053's crm_settings, keyed by account_id
//     (loadRequireLostReason / saveRequireLostReason in deal-writes.ts);
//   - export reads CRM `contacts` (one `name`, lead_status from 052) with
//     tags from `contact_tags`/`tags`; CRM has no contact source, so it is
//     blank;
//   - "My notifications" is left out: CRM keeps no per-person notification
//     preferences, so a switch would save without changing anything;
//   - members are counted from `profiles` of the account; CRM has no
//     company registration number, so it is blank.
// Server-only.
// ============================================================

import type { SupabaseClient } from "@supabase/supabase-js";

import { splitName } from "./contacts-adapter";
import { loadRequireLostReason, saveRequireLostReason, type DealWriteContext } from "./deal-writes";
import { listCrmPipelines } from "./deals";

export type CrmSettings = { requireLostReason: boolean };
export const DEFAULT_CRM_SETTINGS: CrmSettings = { requireLostReason: false };

export function parseCrmSettingsForm(formData: FormData): CrmSettings {
  return { requireLostReason: formData.get("requireLostReason") === "on" };
}

export async function loadCrmSettings(client: SupabaseClient, accountId: string): Promise<CrmSettings> {
  return { requireLostReason: await loadRequireLostReason(client, accountId) };
}

export async function saveCrmSettings(client: SupabaseClient, ctx: DealWriteContext, settings: CrmSettings) {
  await saveRequireLostReason(client, ctx, settings.requireLostReason);
}

/** The counts and names the Settings screen shows; a count that cannot be read is null, never zero. */
export type CrmSettingsOverview = {
  companyName: string;
  registrationNo: string;
  members: number | null;
  contacts: number | null;
  pipelines: { id: string; name: string; isDefault: boolean; stages: number }[];
};

async function count(query: PromiseLike<{ count: number | null; error: unknown }>): Promise<number | null> {
  const { count: total, error } = await query;
  return error ? null : (total ?? 0);
}

export async function loadCrmSettingsOverview(
  client: SupabaseClient,
  accountId: string,
  accountName: string,
): Promise<CrmSettingsOverview> {
  const [pipelines, account, members, contacts] = await Promise.all([
    listCrmPipelines(client, accountId),
    client.from("accounts").select("name").eq("id", accountId).maybeSingle(),
    count(client.from("profiles").select("id", { count: "exact", head: true }).eq("account_id", accountId)),
    count(client.from("contacts").select("id", { count: "exact", head: true }).eq("account_id", accountId)),
  ]);
  if (account.error) throw account.error;
  return {
    companyName: (account.data as { name?: string } | null)?.name ?? accountName,
    registrationNo: "",
    members,
    contacts,
    pipelines: pipelines.map((p) => ({ id: p.id, name: p.name, isDefault: p.isDefault, stages: p.stages.length })),
  };
}

/* ---- export ---------------------------------------------------------- */

export const EXPORT_CONTACTS_MAX = 50000;
const EXPORT_PAGE_SIZE = 1000;
const ID_CHUNK = 100;

export type ExportContact = {
  first_name: string;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  company: string | null;
  country: string | null;
  status: string;
  source: string | null;
  tags: string[] | null;
  created_at: string;
};

/** The day in Malaysia, as the screens show it (OpenKuasa's klDay). */
function klDay(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(date);
}

/** One CSV cell, quoted, with spreadsheet formulas made plain text (copied from OpenKuasa). */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function contactsCsv(contacts: ExportContact[]): string {
  const rows = contacts.map((contact) =>
    [
      contact.first_name,
      contact.last_name ?? "",
      contact.email ?? "",
      contact.phone ?? "",
      contact.company ?? "",
      contact.country ?? "",
      contact.status,
      contact.source ?? "",
      (contact.tags ?? []).join("; "),
      klDay(new Date(contact.created_at)),
    ]
      .map(cell)
      .join(","),
  );
  return ["first_name,last_name,email,phone,company,country,status,source,tags,added_on", ...rows].join("\r\n");
}

type ExportRow = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string;
  company: string | null;
  country: string | null;
  lead_status: string | null;
  created_at: string;
};

async function exportTags(client: SupabaseClient, accountId: string, ids: string[]) {
  const result = new Map<string, string[]>();
  if (ids.length === 0) return result;
  const { data: tags, error } = await client.from("tags").select("id,name").eq("account_id", accountId);
  if (error) throw error;
  const names = new Map(((tags ?? []) as { id: string; name: string }[]).map((t) => [t.id, t.name]));
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { data, error: linkError } = await client
      .from("contact_tags")
      .select("contact_id,tag_id")
      .in("contact_id", ids.slice(i, i + ID_CHUNK));
    if (linkError) throw linkError;
    for (const link of (data ?? []) as { contact_id: string; tag_id: string }[]) {
      const name = names.get(link.tag_id);
      if (!name) continue;
      result.set(link.contact_id, [...(result.get(link.contact_id) ?? []), name]);
    }
  }
  return result;
}

/** Every contact of the account, oldest first, a page at a time; `complete` is false past the limit. */
export async function listContactsForExport(
  client: SupabaseClient,
  accountId: string,
): Promise<{ contacts: ExportContact[]; complete: boolean }> {
  const rows: ExportRow[] = [];
  let complete = false;
  while (rows.length <= EXPORT_CONTACTS_MAX) {
    const { data, error } = await client
      .from("contacts")
      .select("id,name,email,phone,company,country,lead_status,created_at")
      .eq("account_id", accountId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(rows.length, Math.min(rows.length + EXPORT_PAGE_SIZE - 1, EXPORT_CONTACTS_MAX));
    if (error) throw error;
    const page = (data ?? []) as ExportRow[];
    if (page.length === 0) {
      complete = true;
      break;
    }
    rows.push(...page);
  }
  const kept = rows.slice(0, EXPORT_CONTACTS_MAX);
  const tags = await exportTags(
    client,
    accountId,
    kept.map((r) => r.id),
  );
  const contacts = kept.map((r) => {
    const { first, last } = splitName(r.name, r.phone);
    const contactTags = (tags.get(r.id) ?? []).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    return {
      first_name: first,
      last_name: last || null,
      email: r.email,
      phone: r.phone,
      company: r.company,
      country: r.country,
      status: r.lead_status ?? "lead",
      source: null,
      tags: contactTags,
      created_at: r.created_at,
    };
  });
  return { contacts, complete: complete && rows.length <= EXPORT_CONTACTS_MAX };
}
