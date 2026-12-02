// ============================================================
// PTMO CRM rows -> the CrmContact shape the copied OpenKuasa Contacts
// screen expects. Pure functions, no I/O.
//
// CRM keeps one `name` field, so this is where the pilot's agreed mapping
// lives (docs: crm/PILOT-CONTACTS-PLAN.md and P5 plan):
//   - first / last  <- `name` split at the first space; the phone number
//                      stands in when a contact has no name
//   - status        <- `lead_status` (migration 052) as OpenKuasa's label
//   - score         <- `lead_score` (migration 052)
//   - country       <- `country` (052) when set; otherwise the calling code
//                      of `phone_normalized`; '—' when unknown
//
// formatDate, the 'Personal' company fallback and the `form` prefill keys
// are copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/contacts.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434,
// licensed under AGPL-3.0-only (see LICENSE and NOTICE). Modified for PTMO
// CRM on 2026-11-16: input is a CRM `contacts` row instead of
// `crm_contacts`.
// ============================================================

import type { CrmContact } from "./types";

/** The `contacts` columns the preview reads. */
export type CrmContactRow = {
  id: string;
  name: string | null;
  email: string | null;
  company: string | null;
  phone: string;
  phone_normalized: string | null;
  user_id: string;
  created_at: string | null;
  lead_status: string | null;
  lead_score: number | null;
  country: string | null;
};

/** Database status -> the label the screen shows (copied from OpenKuasa). */
export const STATUS_LABELS: Record<string, string> = {
  lead: "New Leads",
  contacted: "Contacted",
  qualified: "Qualified",
  customer: "Customer",
  archived: "Archived",
};

/** What the list query gathers from other tables for one contact. */
export type ContactExtras = {
  ownerName: string | null;
  tags: string[];
  lastInteractionAt: string | null;
};

const MISSING_COUNTRY = "—";

/**
 * Calling code -> ISO 3166-1 alpha-2. Longest prefix wins, so 673 (Brunei)
 * is checked before 67x and 1 (North America) last. Covers PTMO's region and
 * the usual overseas parents; anything else shows as missing.
 */
const CALLING_CODES: ReadonlyArray<readonly [string, string]> = [
  ["673", "BN"], ["670", "TL"], ["852", "HK"], ["853", "MO"], ["855", "KH"],
  ["856", "LA"], ["880", "BD"], ["886", "TW"], ["965", "KW"], ["966", "SA"],
  ["968", "OM"], ["971", "AE"], ["973", "BH"], ["974", "QA"],
  ["60", "MY"], ["61", "AU"], ["62", "ID"], ["63", "PH"], ["64", "NZ"],
  ["65", "SG"], ["66", "TH"], ["81", "JP"], ["82", "KR"], ["84", "VN"],
  ["86", "CN"], ["91", "IN"], ["92", "PK"], ["94", "LK"], ["95", "MM"],
  ["44", "GB"], ["49", "DE"], ["33", "FR"], ["1", "US"],
];

/**
 * ISO country of a digits-only phone number. A leading 0 is a number typed
 * in Malaysian local format (012…), so it counts as Malaysia.
 */
export function countryFromPhone(normalized: string | null | undefined): string {
  const digits = (normalized ?? "").replace(/\D/g, "");
  if (!digits) return MISSING_COUNTRY;
  if (digits.startsWith("0")) return "MY";
  for (const [code, country] of CALLING_CODES) {
    if (digits.startsWith(code)) return country;
  }
  return MISSING_COUNTRY;
}

/** `name` split at the first run of spaces; the phone stands in for a missing name. */
export function splitName(name: string | null, phone: string): { first: string; last: string } {
  const clean = (name ?? "").trim().replace(/\s+/g, " ");
  if (!clean) return { first: phone, last: "" };
  const at = clean.indexOf(" ");
  if (at === -1) return { first: clean, last: "" };
  return { first: clean.slice(0, at), last: clean.slice(at + 1) };
}

/** Copied from OpenKuasa: e.g. '16 Nov 2026', read in UTC. */
export function formatDate(value: string | null) {
  if (!value) return null;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}

/** One CRM contact as the OpenKuasa screen shows it. */
export function mapContactRow(row: CrmContactRow, extras: ContactExtras): CrmContact {
  const { first, last } = splitName(row.name, row.phone);
  const country = row.country || countryFromPhone(row.phone_normalized ?? row.phone);
  const status = row.lead_status ?? "lead";
  const score = row.lead_score ?? 0;
  return {
    id: row.id,
    email: row.email ?? "",
    company: row.company ?? "Personal",
    first,
    last,
    phone: row.phone,
    country,
    status: STATUS_LABELS[status] ?? null,
    score,
    pic: extras.ownerName,
    lastInteraction: formatDate(extras.lastInteractionAt),
    tags: extras.tags,
    form: {
      firstName: first,
      lastName: last,
      email: row.email ?? "",
      phone: row.phone,
      company: row.company ?? "",
      // The stored value only: a country derived from the phone is a display
      // fallback, not something the person typed.
      country: row.country ?? "",
      status,
      leadScore: String(score),
      tags: extras.tags.join(", "),
      billingCustomerId: "",
    },
  };
}
