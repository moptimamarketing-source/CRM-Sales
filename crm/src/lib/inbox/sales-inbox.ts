/**
 * Inbox functions taken from respond.io (Fasa 1 of the CRM Sales plan).
 *
 * Pure helpers only, so each rule is unit-tested without a database:
 *
 *   - lead stage per contact (the "Lifecycle" shown and changed in the
 *     inbox) — built from the deals of the "Lead Sales" pipeline
 *   - AI filters: threads the AI is still answering, and threads the AI
 *     handed over to a person
 *   - "@Name" mentions in an internal note → teammate user ids
 *   - close reasons, and the row update for a status change
 */
import type { Conversation, ConversationStatus } from "@/types";

// ------------------------------------------------------------------
// Lead stage per contact
// ------------------------------------------------------------------

export interface LeadStage {
  id: string;
  name: string;
  color: string;
  position: number;
}

export interface LeadDeal {
  id: string;
  contact_id: string | null;
  stage_id: string;
  created_at: string;
}

export interface ContactLead {
  dealId: string;
  stage: LeadStage;
}

/**
 * The lead (deal in the Lead Sales pipeline) for each contact. A contact
 * should have one lead; if it somehow has several, the newest wins so
 * the inbox shows the same lead the Lead Sales page lists first.
 * Deals whose stage is not in `stages` are ignored.
 */
export function leadByContact(
  deals: readonly LeadDeal[],
  stages: readonly LeadStage[],
): Map<string, ContactLead> {
  const stageById = new Map(stages.map((s) => [s.id, s]));
  const newestFirst = [...deals].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
  const out = new Map<string, ContactLead>();
  for (const d of newestFirst) {
    if (!d.contact_id || out.has(d.contact_id)) continue;
    const stage = stageById.get(d.stage_id);
    if (stage) out.set(d.contact_id, { dealId: d.id, stage });
  }
  return out;
}

/** Stage filter value: a stage id, every thread, or threads with no lead. */
export const STAGE_ALL = "__all__";
export const STAGE_NONE = "__none__";

export function matchesStageFilter(
  contactId: string,
  filter: string,
  leads: ReadonlyMap<string, ContactLead>,
): boolean {
  if (filter === STAGE_ALL) return true;
  const lead = leads.get(contactId);
  if (filter === STAGE_NONE) return !lead;
  return lead?.stage.id === filter;
}

// ------------------------------------------------------------------
// AI filters
// ------------------------------------------------------------------

type AiFields = Pick<
  Conversation,
  "ai_autoreply_disabled" | "ai_reply_count" | "ai_handoff_summary"
>;

/** The AI has replied here and is still switched on for this thread. */
export function isAiHandling(c: AiFields): boolean {
  return !c.ai_autoreply_disabled && (c.ai_reply_count ?? 0) > 0;
}

/** The AI handed this thread to a person (it left a handoff note). */
export function isAiHandedOff(c: AiFields): boolean {
  return !!c.ai_autoreply_disabled && !!c.ai_handoff_summary?.trim();
}

// ------------------------------------------------------------------
// @mentions in internal notes
// ------------------------------------------------------------------

export interface MentionPerson {
  user_id: string;
  full_name: string | null;
}

/**
 * User ids of teammates written as "@Full Name" in a note. Matching is
 * case-insensitive, needs the full name right after "@", and must end
 * at a word boundary — so "@Ali" does not match "Alia". Longer names
 * are tried first so "@Siti Aminah" beats "@Siti".
 */
export function findMentionedUserIds(
  text: string,
  people: readonly MentionPerson[],
): string[] {
  const lower = text.toLowerCase();
  const named = people
    .filter((p) => p.full_name && p.full_name.trim())
    .map((p) => ({ id: p.user_id, name: p.full_name!.trim().toLowerCase() }))
    .sort((a, b) => b.name.length - a.name.length);

  const found = new Set<string>();
  const taken: Array<[number, number]> = [];
  for (const p of named) {
    let from = 0;
    for (;;) {
      const at = lower.indexOf(`@${p.name}`, from);
      if (at < 0) break;
      const end = at + 1 + p.name.length;
      from = end;
      const next = lower.charAt(end);
      if (next && /[\p{L}\p{N}_]/u.test(next)) continue;
      if (taken.some(([s, e]) => at < e && end > s)) continue;
      taken.push([at, end]);
      found.add(p.id);
    }
  }
  return [...found];
}

/** Names offered after typing "@": people whose name starts with `query`. */
export function mentionSuggestions(
  query: string,
  people: readonly MentionPerson[],
  limit = 5,
): MentionPerson[] {
  const q = query.trim().toLowerCase();
  return people
    .filter((p) => p.full_name && p.full_name.toLowerCase().startsWith(q))
    .slice(0, limit);
}

/** The "@partial" being typed at the end of `text`, or null. */
export function activeMentionQuery(text: string): string | null {
  const m = /(?:^|\s)@([\p{L}\p{N}_ ]{0,30})$/u.exec(text);
  if (!m) return null;
  // A space right after "@" or two spaces in a row ends the mention.
  if (/^\s|\s\s/.test(m[1])) return null;
  return m[1];
}

// ------------------------------------------------------------------
// Close reasons
// ------------------------------------------------------------------

/**
 * Preset reasons for closing a chat. ANDAIAN: the sales team has not
 * confirmed its list; these follow the lead outcomes in the Task 3
 * draft. Each is a translation key under `Inbox.closeReason`; the
 * stored value is the key itself so reports can group on it.
 */
export const CLOSE_REASONS = [
  "registered",
  "trialBooked",
  "notInterested",
  "noResponse",
  "wrongNumber",
  "other",
] as const;

export type CloseReason = (typeof CLOSE_REASONS)[number];

export const CLOSE_REASON_MAX = 200;

/**
 * Value stored in `conversations.close_reason`: the preset key, or for
 * "other" the staff's own words (trimmed, max 200 chars). Null when
 * "other" was chosen with nothing written.
 */
export function closeReasonValue(
  reason: CloseReason,
  otherText = "",
): string | null {
  if (reason !== "other") return reason;
  const text = otherText.trim().slice(0, CLOSE_REASON_MAX);
  return text || null;
}

/** Translation key for a stored reason, or null for free text. */
export function closeReasonKey(stored: string | null | undefined): CloseReason | null {
  return (CLOSE_REASONS as readonly string[]).includes(stored ?? "")
    ? (stored as CloseReason)
    : null;
}

/**
 * Row update for a status change. Closing records when and why;
 * reopening clears both, so a reopened chat never shows an old reason.
 */
export function statusUpdate(
  status: ConversationStatus,
  closeReason: string | null = null,
  now: Date = new Date(),
): { status: ConversationStatus; close_reason: string | null; closed_at: string | null } {
  if (status === "closed") {
    return { status, close_reason: closeReason, closed_at: now.toISOString() };
  }
  return { status, close_reason: null, closed_at: null };
}
