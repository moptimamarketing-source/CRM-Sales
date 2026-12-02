// ============================================================
// Deals and pipelines for the OpenKuasa preview, read from CRM tables.
//
// Types, labels and display helpers are copied from OpenKuasa
// (https://github.com/OpenKuasa/OpenKuasa) at
// 316dd985fb6f4c0f377722c09985c3df4ff35434:
//   src/lib/crm/deals.ts      CrmDeal, CrmDealsResult, CrmDealContactChoice,
//                             contactLabel, formatDate, centsToInput, mapping shape
//   src/lib/crm/pipelines.ts  CrmPipeline, CrmPipelineStage, DEFAULT_STAGES,
//                             stageDot, isWonStage, stageProbabilities
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: queries CRM's `deals`,
// `pipelines`, `pipeline_stages`, `contacts` and `profiles`.
//
// Migration 053 adds a deal's tag, won/lost dates and lost reason, a
// stage's win chance and a default pipeline. Where 053 is not applied yet
// (the read falls back on Postgres 42703, undefined column):
//   - tag, wonAt, lostAt, lostReason  <- absent / null
//   - stage probability  <- OpenKuasa's default for that stage name
//                           (Lead 10 … Won 100), else stageProbabilities()
//   - default pipeline   <- the account's oldest pipeline
// The same fallbacks fill a NULL probability or no is_default row.
//   - lastTouch          <- deals.updated_at
//   - owner              <- deals.assigned_to (a profiles.id), else Unassigned
// deals.value is stored in the account's currency units; OpenKuasa shows it
// as ringgit, so an account must use MYR for the figures to read right.
//
// Every query filters on the active account; RLS is the other lock.
// Server-only.
// ============================================================

import type { SupabaseClient } from "@supabase/supabase-js";

import { splitName } from "./contacts-adapter";

export type CrmDealStatus = "open" | "won" | "lost";

/** A deal as the board shows it. */
export type CrmDeal = {
  id: string;
  title: string;
  /** The contact's company, or their name when they have none. Heads the card. */
  company: string;
  /** The contact's first and last name. */
  contactName: string;
  /** In ringgit; the table stores cents. */
  value: number;
  /** The owner's name, or 'Unassigned'. */
  owner: string;
  tag?: string;
  status: CrmDealStatus;
  pipelineId: string;
  stageId: string;
  /** `last_activity_at`, formatted for display; '—' when never touched. */
  lastTouch: string;
  /** `YYYY-MM-DD`, or null when no date was given. */
  expectedClose: string | null;
  /** ISO timestamps. Null on sample rows. */
  createdAt: string | null;
  wonAt: string | null;
  lostAt: string | null;
  lostReason: string | null;
  /** What the invoices linked to the deal add up to. Absent when none is linked. */
  billing?: { count: number; billed: number; outstanding: number };
  /** Raw values keyed by the form's field names, for prefilling the edit form. */
  form?: Record<string, string>;
};

export type CrmDealsResult = {
  /** The most recent deals, across every pipeline. */
  deals: CrmDeal[];
  /** How many deals the workspace has, which can be more than were loaded. */
  total: number;
};

/** A contact a deal can be for, as the form's select lists it. */
export type CrmDealContactChoice = {
  id: string;
  /** "Company — First Last", or the name alone. */
  label: string;
};

/** A column of the Deals board. */
export type CrmPipelineStage = {
  id: string;
  name: string;
  position: number;
  /** How likely a deal in this stage is to close, 0 to 100. */
  probability: number;
  /** The Tailwind class of the dot beside the stage's name. */
  dot: string;
};

export type CrmPipeline = {
  id: string;
  name: string;
  isDefault: boolean;
  /** In `position` order. */
  stages: CrmPipelineStage[];
};

/** The pipeline a workspace starts with (copied from OpenKuasa). */
export const DEFAULT_PIPELINE_NAME = "Sales pipeline";
export const DEFAULT_STAGES: { name: string; probability: number }[] = [
  { name: "Lead", probability: 10 },
  { name: "Qualified", probability: 30 },
  { name: "Proposal", probability: 50 },
  { name: "Negotiation", probability: 70 },
  { name: "Won", probability: 100 },
];

const STAGE_DOTS: Record<string, string> = {
  lead: "bg-primary",
  qualified: "bg-blue-500",
  proposal: "bg-slate-500",
  negotiation: "bg-amber-500",
  won: "bg-emerald-500",
  lost: "bg-red-500",
};

export function stageDot(name: string) {
  const key = name.trim().toLowerCase().replace(/\s+/g, "_");
  return STAGE_DOTS[key] ?? "bg-slate-500";
}

/** A deal moved into the stage called "Won" (any capitals) counts as won. */
export function isWonStage(name: string | null | undefined) {
  return (name ?? "").trim().toLowerCase() === "won";
}

/** Spread evenly, ending at 100. Five stages get 20, 40, 60, 80 and 100. */
export function stageProbabilities(count: number): number[] {
  return Array.from({ length: count }, (_, index) => Math.round(((index + 1) / count) * 100));
}

/**
 * CRM's own default stage names for OpenKuasa's equivalents, so a CRM
 * pipeline ("New Lead … Proposal Sent …") gets the same dots and chances.
 */
const STAGE_ALIASES: Record<string, string> = {
  "new lead": "Lead",
  "new leads": "Lead",
  "proposal sent": "Proposal",
};

/** The OpenKuasa stage name a CRM stage name stands for (itself when there is no alias). */
export function canonicalStageName(name: string): string {
  return STAGE_ALIASES[name.trim().toLowerCase()] ?? name;
}

/** OpenKuasa's default chance for a stage of that name; otherwise the even spread. */
export function stageProbability(name: string, index: number, count: number): number {
  const canonical = canonicalStageName(name).trim().toLowerCase();
  const known = DEFAULT_STAGES.find((s) => s.name.toLowerCase() === canonical);
  return known ? known.probability : stageProbabilities(count)[index] ?? 0;
}

/** What a stage move changes on a deal's status (copied from OpenKuasa). */
export type CrmDealStatusPatch = {
  status?: CrmDealStatus;
  won_at?: string | null;
  lost_at?: string | null;
  lost_reason?: string | null;
};

/**
 * Copied from OpenKuasa. "Won" wins the deal, whatever it was before.
 * Leaving it puts a won deal back to open. A lost deal stays lost when it
 * moves between other stages; Reopen is how it comes back.
 */
export function stageStatusPatch(status: CrmDealStatus, toWonStage: boolean, now: string): CrmDealStatusPatch {
  if (toWonStage) {
    if (status === "won") return {};
    return { status: "won", won_at: now, lost_at: null, lost_reason: null };
  }
  if (status === "won") return { status: "open", won_at: null };
  return {};
}

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-MY", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(value),
  );
}

function personName(first: string | null | undefined, last: string | null | undefined) {
  return [first, last]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
}

/** "Company — First Last", or the name alone when there is no company. */
export function contactLabel(
  company: string | null | undefined,
  first: string | null | undefined,
  last: string | null | undefined,
) {
  const name = personName(first, last);
  const firm = company?.trim();
  if (firm && name) return `${firm} — ${name}`;
  return firm || name || "Unnamed contact";
}

function toStatus(value: string | null): CrmDealStatus {
  return value === "won" || value === "lost" ? value : "open";
}

/** Cents to the ringgit figure the form edits: '18000', or '18000.50'. */
function centsToInput(cents: number) {
  const whole = Math.trunc(cents / 100);
  const rest = cents % 100;
  return rest === 0 ? String(whole) : `${whole}.${String(rest).padStart(2, "0")}`;
}

export type CrmDealRow = {
  id: string;
  title: string | null;
  value: number | string | null;
  status: string | null;
  pipeline_id: string;
  stage_id: string;
  contact_id: string;
  expected_close_date: string | null;
  created_at: string | null;
  updated_at: string | null;
  assigned_to: string | null;
  tag?: string | null;
  won_at?: string | null;
  lost_at?: string | null;
  lost_reason?: string | null;
};

type DealContact = { id: string; name: string | null; company: string | null; phone: string };

const BASE_DEAL_COLUMNS =
  "id,title,value,status,pipeline_id,stage_id,contact_id,expected_close_date,created_at,updated_at,assigned_to";
const DEAL_COLUMNS = `${BASE_DEAL_COLUMNS},tag,won_at,lost_at,lost_reason`;
const UNDEFINED_COLUMN = "42703";

/** Runs the read with 053's columns, or without them where 053 is not applied. */
async function withFallback<T>(
  run: (columns: "full" | "base") => PromiseLike<{ data: T; error: { code?: string } | null; count?: number | null }>,
) {
  const full = await run("full");
  if (full.error?.code !== UNDEFINED_COLUMN) return full;
  return run("base");
}

/** One CRM deal as the OpenKuasa board shows it. */
export function mapCrmDeal(row: CrmDealRow, contact: DealContact | null, ownerName: string | null): CrmDeal {
  const { first, last } = contact ? splitName(contact.name, contact.phone) : { first: "", last: "" };
  const name = personName(first, last);
  const cents = Math.round(Number(row.value ?? 0) * 100);

  return {
    id: row.id,
    title: row.title?.trim() || "Untitled deal",
    company: contact?.company?.trim() || name || "Unknown contact",
    contactName: name,
    value: cents / 100,
    owner: ownerName ?? "Unassigned",
    status: toStatus(row.status),
    pipelineId: row.pipeline_id,
    stageId: row.stage_id,
    lastTouch: formatDate(row.updated_at),
    expectedClose: row.expected_close_date,
    createdAt: row.created_at,
    ...(row.tag?.trim() ? { tag: row.tag.trim() } : {}),
    wonAt: row.won_at ?? null,
    lostAt: row.lost_at ?? null,
    lostReason: row.lost_reason?.trim() || null,
    form: {
      title: row.title ?? "",
      contactId: row.contact_id,
      contactLabel: contactLabel(contact?.company, first, last),
      stageId: row.stage_id,
      value: centsToInput(cents),
      tag: row.tag?.trim() ?? "",
      expectedCloseDate: row.expected_close_date ?? "",
    },
  };
}

const ID_CHUNK = 100;
function chunks<T>(items: readonly T[], size = ID_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function contactsById(client: SupabaseClient, accountId: string, ids: string[]) {
  const map = new Map<string, DealContact>();
  for (const part of chunks([...new Set(ids)])) {
    const { data, error } = await client
      .from("contacts")
      .select("id,name,company,phone")
      .eq("account_id", accountId)
      .in("id", part);
    if (error) throw error;
    for (const c of (data ?? []) as DealContact[]) map.set(c.id, c);
  }
  return map;
}

/** Owner display names by profiles.id: full name, else the email before the @. A failed read leaves them blank. */
async function ownerNamesByProfile(client: SupabaseClient, ids: string[]) {
  const names = new Map<string, string>();
  const unique = [...new Set(ids.filter(Boolean))];
  for (const part of chunks(unique)) {
    const { data, error } = await client.from("profiles").select("id,full_name,email").in("id", part);
    if (error) return names;
    for (const p of (data ?? []) as { id: string; full_name: string | null; email: string | null }[]) {
      const name = p.full_name?.trim() || p.email?.split("@")[0].trim() || "";
      if (name) names.set(p.id, name);
    }
  }
  return names;
}

async function mapRows(client: SupabaseClient, accountId: string, rows: CrmDealRow[]) {
  const [contacts, owners] = await Promise.all([
    contactsById(
      client,
      accountId,
      rows.map((r) => r.contact_id),
    ),
    ownerNamesByProfile(
      client,
      rows.map((r) => r.assigned_to ?? ""),
    ),
  ]);
  return rows.map((row) =>
    mapCrmDeal(row, contacts.get(row.contact_id) ?? null, row.assigned_to ? (owners.get(row.assigned_to) ?? null) : null),
  );
}

/** The account's most recent deals across every pipeline, with the total count. */
export async function listCrmDeals(client: SupabaseClient, accountId: string, limit = 500): Promise<CrmDealsResult> {
  const { data, count, error } = await withFallback((cols) =>
    client
      .from("deals")
      .select(cols === "full" ? DEAL_COLUMNS : BASE_DEAL_COLUMNS, { count: "exact" })
      .eq("account_id", accountId)
      .order("created_at", { ascending: false })
      .limit(limit),
  );
  if (error) throw error;
  const rows = (data ?? []) as unknown as CrmDealRow[];
  return { deals: await mapRows(client, accountId, rows), total: count ?? rows.length };
}

/** One deal of the account by id. Null when there is none. */
export async function getCrmDeal(client: SupabaseClient, accountId: string, id: string): Promise<CrmDeal | null> {
  const { data, error } = await withFallback((cols) =>
    client
      .from("deals")
      .select(cols === "full" ? DEAL_COLUMNS : BASE_DEAL_COLUMNS)
      .eq("account_id", accountId)
      .eq("id", id)
      .maybeSingle(),
  );
  if (error) throw error;
  if (!data) return null;
  const [deal] = await mapRows(client, accountId, [data as unknown as CrmDealRow]);
  return deal;
}

type StageRow = { id: string; pipeline_id: string; name: string; position: number; probability_percent?: number | null };

/** The account's pipelines with their stages; the default (else the oldest) comes first. */
export async function listCrmPipelines(client: SupabaseClient, accountId: string): Promise<CrmPipeline[]> {
  const { data: pipelines, error } = await withFallback((cols) =>
    client
      .from("pipelines")
      .select(cols === "full" ? "id,name,created_at,is_default" : "id,name,created_at")
      .eq("account_id", accountId)
      .order("created_at", { ascending: true }),
  );
  if (error) throw error;
  const rows = (pipelines ?? []) as unknown as { id: string; name: string; is_default?: boolean }[];
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.id);
  const { data: stages, error: stageError } = await withFallback((cols) =>
    client
      .from("pipeline_stages")
      .select(cols === "full" ? "id,pipeline_id,name,position,probability_percent" : "id,pipeline_id,name,position")
      .in("pipeline_id", ids)
      .order("position", { ascending: true }),
  );
  if (stageError) throw stageError;

  const byPipeline = new Map<string, StageRow[]>();
  for (const s of (stages ?? []) as unknown as StageRow[]) {
    const list = byPipeline.get(s.pipeline_id) ?? [];
    list.push(s);
    byPipeline.set(s.pipeline_id, list);
  }

  const defaultId = rows.find((r) => r.is_default)?.id ?? rows[0].id;
  const ordered = [...rows.filter((r) => r.id === defaultId), ...rows.filter((r) => r.id !== defaultId)];
  return ordered.map((row) => {
    const list = byPipeline.get(row.id) ?? [];
    return {
      id: row.id,
      name: row.name,
      isDefault: row.id === defaultId,
      stages: list.map((s, i) => ({
        id: s.id,
        name: s.name,
        position: s.position,
        probability:
          typeof s.probability_percent === "number" ? s.probability_percent : stageProbability(s.name, i, list.length),
        dot: stageDot(canonicalStageName(s.name)),
      })),
    };
  });
}

/** The contacts a deal can be for, as the form's select lists them (alphabetical). */
export async function listCrmDealContacts(
  client: SupabaseClient,
  accountId: string,
  limit = 1000,
): Promise<CrmDealContactChoice[]> {
  const { data, error } = await client
    .from("contacts")
    .select("id,name,company,phone")
    .eq("account_id", accountId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return ((data ?? []) as DealContact[])
    .map((c) => {
      const { first, last } = splitName(c.name, c.phone);
      return { id: c.id, label: contactLabel(c.company, first, last) };
    })
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
}
