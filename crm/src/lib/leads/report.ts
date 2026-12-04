import type { SupabaseClient } from '@supabase/supabase-js';
import {
  deriveResponseSamples,
  summariseResponseTime,
  type ResponseSample,
  type ResponseSampleInput,
  type ResponseTimeSummary,
} from '@/lib/ops/response-time';
import { closeReasonKey, type CloseReason } from '@/lib/inbox/sales-inbox';
import { findLeadPipeline } from './stages';

/**
 * Laporan funnel lead (Fasa 3, respond.io parity).
 *
 * Three questions, all for leads created inside the chosen period:
 *
 *   1. Funnel   — how many leads reached each stage, and how many fell
 *                 off between one stage and the next.
 *   2. Speed    — how fast parents got a reply (same SLA clock as
 *                 Belum Dibalas), and how long a lead takes to reach
 *                 TCE (Trial Class Exclusive) and the last stage.
 *   3. Staff    — per owner: leads, TCE, registered, conversion, and
 *                 the response time of the replies they sent.
 *
 * Stages are read from the Lead Sales pipeline, never hard-coded (the
 * list is not final yet). Rules that depend on stage names:
 *
 *   - cold stage  = `is_cold_stage` (migration 059), else a name with
 *                   "sejuk" / "tutup". It sits outside the funnel steps:
 *                   a lead parked there keeps the furthest stage it got
 *                   to before going cold.
 *   - TCE stage   = first stage whose name has "TCE" or "trial".
 *                   None found → the TCE figures show "—".
 *   - last stage  = the last non-cold stage ("Daftar" today).
 *
 * "Reached" uses stage history (deal_stage_events, migration 060): the
 * furthest funnel step a lead was ever at, or its current stage if that
 * is further. A lead is never counted twice in one step.
 */

const DAY_MS = 86_400_000;

export interface ReportStage {
  id: string;
  name: string;
  color: string;
  position: number;
  is_cold_stage?: boolean | null;
}

export interface ReportLead {
  id: string;
  stage_id: string;
  assigned_to: string | null;
  created_at: string;
}

export interface ReportStageEvent {
  deal_id: string;
  to_stage_id: string | null;
  created_at: string;
}

export interface ReportPerson {
  id: string;
  user_id: string;
  full_name: string | null;
  email: string | null;
}

export interface FunnelStep {
  stageId: string;
  name: string;
  color: string;
  isTce: boolean;
  /** Leads that reached this step or further. */
  reached: number;
  /** Leads sitting at this step right now. */
  currentlyHere: number;
  /** 0–100 of the first step; null when no leads. */
  pctOfTop: number | null;
  /** 0–100 of the step before; null for the first step or no base. */
  pctOfPrev: number | null;
  /** Median days from lead created to first reaching this step. */
  medianDaysToReach: number | null;
}

export interface FunnelSummary {
  leads: number;
  /** Leads now at the cold stage. */
  cold: number;
  /** Leads not cold and not at the last stage. */
  open: number;
  tceStageName: string | null;
  finalStageName: string | null;
  reachedTce: number | null;
  registered: number;
  leadToTcePct: number | null;
  tceToRegisteredPct: number | null;
  leadToRegisteredPct: number | null;
  medianDaysToTce: number | null;
  medianDaysToRegistered: number | null;
}

export interface StaffRow {
  /** profiles.id, or null for "no owner / not a member". */
  profileId: string | null;
  name: string;
  leads: number;
  reachedTce: number;
  registered: number;
  cold: number;
  /** registered ÷ leads, 0–100. */
  conversionPct: number | null;
  response: ResponseTimeSummary;
}

export interface CloseReasonRow {
  /** Preset key, or null for free text ("other"). */
  key: CloseReason | null;
  count: number;
}

export interface LeadReport {
  steps: FunnelStep[];
  summary: FunnelSummary;
  staff: StaffRow[];
  /** All replies in the period (staff + bot). */
  response: ResponseTimeSummary;
  /** Replies sent by the bot / AI in the period. */
  botResponse: ResponseTimeSummary;
  closeReasons: CloseReasonRow[];
  closedChats: number;
}

export function pct(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function roundDays(v: number | null): number | null {
  return v === null ? null : Math.round(v * 10) / 10;
}

export function isColdStage(stage: ReportStage): boolean {
  if (stage.is_cold_stage) return true;
  return /sejuk|tutup/i.test(stage.name);
}

export function isTceStage(stage: ReportStage): boolean {
  return /\btce\b|trial/i.test(stage.name);
}

/** Funnel steps (non-cold, by position) and the cold stage ids. */
export function splitStages(stages: readonly ReportStage[]) {
  const ordered = [...stages].sort((a, b) => a.position - b.position);
  const steps = ordered.filter((s) => !isColdStage(s));
  const coldIds = new Set(ordered.filter(isColdStage).map((s) => s.id));
  return { steps, coldIds };
}

interface LeadProgress {
  lead: ReportLead;
  /** Furthest funnel step index reached; -1 when unknown (cold only). */
  furthest: number;
  /** Earliest time the lead was at step i or further, by step index. */
  reachedAt: (number | null)[];
  isCold: boolean;
}

/** Pure: where each lead got to. */
export function leadProgress(
  stages: readonly ReportStage[],
  leads: readonly ReportLead[],
  events: readonly ReportStageEvent[]
): LeadProgress[] {
  const { steps, coldIds } = splitStages(stages);
  const index = new Map(steps.map((s, i) => [s.id, i]));

  const byDeal = new Map<string, ReportStageEvent[]>();
  for (const e of events) {
    const list = byDeal.get(e.deal_id);
    if (list) list.push(e);
    else byDeal.set(e.deal_id, [e]);
  }

  return leads.map((lead) => {
    const created = new Date(lead.created_at).getTime();
    const reachedAt: (number | null)[] = steps.map(() => null);
    let furthest = -1;

    const mark = (stageId: string | null, at: number) => {
      if (!stageId) return;
      const i = index.get(stageId);
      if (i === undefined) return;
      if (i > furthest) furthest = i;
      // Being at step i means steps 0..i were passed, even when the
      // lead skipped some (admin dragged it straight to TCE).
      for (let k = 0; k <= i; k++) {
        const prev = reachedAt[k];
        if (prev === null || at < prev) reachedAt[k] = at;
      }
    };

    for (const e of byDeal.get(lead.id) ?? []) {
      mark(e.to_stage_id, new Date(e.created_at).getTime());
    }
    // Current stage counts even without history (deals made before 060).
    // Its time is unknown, so it only fills gaps, dated at creation.
    if (index.has(lead.stage_id)) {
      const i = index.get(lead.stage_id)!;
      if (i > furthest) furthest = i;
      for (let k = 0; k <= i; k++) {
        if (reachedAt[k] === null) reachedAt[k] = created;
      }
    }
    // The first step is where every lead starts.
    if (steps.length > 0 && reachedAt[0] === null) reachedAt[0] = created;
    if (steps.length > 0 && furthest < 0) furthest = 0;

    return { lead, furthest, reachedAt, isCold: coldIds.has(lead.stage_id) };
  });
}

/** Pure: funnel steps and headline figures. */
export function buildFunnel(
  stages: readonly ReportStage[],
  leads: readonly ReportLead[],
  events: readonly ReportStageEvent[]
): { steps: FunnelStep[]; summary: FunnelSummary } {
  const { steps } = splitStages(stages);
  const progress = leadProgress(stages, leads, events);
  const total = leads.length;
  const tceIndex = steps.findIndex(isTceStage);
  const lastIndex = steps.length - 1;

  const funnel: FunnelStep[] = steps.map((s, i) => {
    const reachedLeads = progress.filter((p) => p.furthest >= i);
    const prevReached =
      i === 0 ? null : progress.filter((p) => p.furthest >= i - 1).length;
    const days: number[] = [];
    for (const p of reachedLeads) {
      const at = p.reachedAt[i];
      if (at === null) continue;
      days.push(
        Math.max(0, (at - new Date(p.lead.created_at).getTime()) / DAY_MS)
      );
    }
    return {
      stageId: s.id,
      name: s.name,
      color: s.color,
      isTce: i === tceIndex,
      reached: reachedLeads.length,
      currentlyHere: leads.filter((l) => l.stage_id === s.id).length,
      pctOfTop: pct(reachedLeads.length, total),
      pctOfPrev:
        prevReached === null ? null : pct(reachedLeads.length, prevReached),
      medianDaysToReach: i === 0 ? null : roundDays(median(days)),
    };
  });

  const reachedTce = tceIndex >= 0 ? funnel[tceIndex].reached : null;
  const registered = lastIndex >= 0 ? funnel[lastIndex].reached : 0;
  const cold = progress.filter((p) => p.isCold).length;
  const atLast =
    lastIndex >= 0
      ? leads.filter((l) => l.stage_id === steps[lastIndex].id).length
      : 0;

  return {
    steps: funnel,
    summary: {
      leads: total,
      cold,
      open: total - cold - atLast,
      tceStageName: tceIndex >= 0 ? steps[tceIndex].name : null,
      finalStageName: lastIndex >= 0 ? steps[lastIndex].name : null,
      reachedTce,
      registered,
      leadToTcePct: reachedTce === null ? null : pct(reachedTce, total),
      tceToRegisteredPct:
        reachedTce === null ? null : pct(registered, reachedTce),
      leadToRegisteredPct: pct(registered, total),
      medianDaysToTce:
        tceIndex >= 0 ? funnel[tceIndex].medianDaysToReach : null,
      medianDaysToRegistered:
        lastIndex > 0 ? funnel[lastIndex].medianDaysToReach : null,
    },
  };
}

/** Pure: one row per owner, plus anyone who replied without owning a lead. */
export function buildStaffRows(
  stages: readonly ReportStage[],
  leads: readonly ReportLead[],
  events: readonly ReportStageEvent[],
  people: readonly ReportPerson[],
  samples: readonly ResponseSample[],
  repliedSince: Date | undefined,
  noOwnerLabel: string
): StaffRow[] {
  const { steps } = splitStages(stages);
  const tceIndex = steps.findIndex(isTceStage);
  const lastIndex = steps.length - 1;
  const progress = leadProgress(stages, leads, events);

  const byProfile = new Map(people.map((p) => [p.id, p]));
  const byUser = new Map(people.map((p) => [p.user_id, p]));
  const nameOf = (p: ReportPerson) => p.full_name?.trim() || p.email || '—';

  const keys = new Set<string | null>();
  for (const l of leads)
    keys.add(
      l.assigned_to && byProfile.has(l.assigned_to) ? l.assigned_to : null
    );
  for (const s of samples) {
    if (s.repliedByType !== 'agent' || !s.repliedBy) continue;
    const p = byUser.get(s.repliedBy);
    if (p) keys.add(p.id);
  }

  const rows: StaffRow[] = [];
  for (const key of keys) {
    const mine = progress.filter((p) => {
      const owner =
        p.lead.assigned_to && byProfile.has(p.lead.assigned_to)
          ? p.lead.assigned_to
          : null;
      return owner === key;
    });
    const person = key ? (byProfile.get(key) ?? null) : null;
    const theirSamples = person
      ? samples.filter(
          (s) => s.repliedByType === 'agent' && s.repliedBy === person.user_id
        )
      : [];
    const registered =
      lastIndex >= 0 ? mine.filter((p) => p.furthest >= lastIndex).length : 0;
    rows.push({
      profileId: key,
      name: person ? nameOf(person) : noOwnerLabel,
      leads: mine.length,
      reachedTce:
        tceIndex >= 0 ? mine.filter((p) => p.furthest >= tceIndex).length : 0,
      registered,
      cold: mine.filter((p) => p.isCold).length,
      conversionPct: pct(registered, mine.length),
      response: summariseResponseTime([...theirSamples], repliedSince),
    });
  }

  // Owners first by leads, then by name; "no owner" last.
  return rows.sort((a, b) => {
    if (a.profileId === null) return 1;
    if (b.profileId === null) return -1;
    return b.leads - a.leads || a.name.localeCompare(b.name);
  });
}

/** Pure: closed chats grouped by reason (free text counts as "other"). */
export function buildCloseReasons(
  reasons: readonly (string | null)[]
): CloseReasonRow[] {
  const counts = new Map<CloseReason | null, number>();
  for (const r of reasons) {
    if (r === null || r === undefined || r === '') continue;
    const key = closeReasonKey(r) ?? 'other';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const withoutReason = reasons.filter((r) => !r).length;
  if (withoutReason > 0) counts.set(null, withoutReason);
  return [...counts.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count);
}

// ------------------------------------------------------------------
// Loading
// ------------------------------------------------------------------

export const REPORT_PERIODS = [7, 30, 90, 0] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

/** 0 = all time. */
export function periodStart(
  period: ReportPeriod,
  now: Date = new Date()
): Date | undefined {
  return period === 0 ? undefined : new Date(now.getTime() - period * DAY_MS);
}

/** Message history for "all time" is capped so the page stays quick. */
export const MAX_MESSAGE_DAYS = 180;
const PAGE = 1000;

async function fetchAll<T>(
  query: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: unknown }>,
  max = 20_000
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) throw error;
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

export type LoadedReport =
  { kind: 'no-pipeline' } | { kind: 'ok'; report: LeadReport };

/** Client-side, RLS-scoped (the viewer's account only). */
export async function loadLeadReport(
  db: SupabaseClient,
  period: ReportPeriod,
  noOwnerLabel: string,
  now: Date = new Date()
): Promise<LoadedReport> {
  const { data: pipelines, error } = await db
    .from('pipelines')
    .select('id,name')
    .order('created_at');
  if (error) throw error;
  const pipeline = findLeadPipeline(pipelines ?? []);
  if (!pipeline) return { kind: 'no-pipeline' };

  const since = periodStart(period, now);
  const msgSince = since ?? new Date(now.getTime() - MAX_MESSAGE_DAYS * DAY_MS);
  // A reply inside the period may answer a message sent just before it.
  const msgFetchSince = new Date(msgSince.getTime() - 3 * DAY_MS);

  const [stagesRes, people, leads, events, messages, closed] =
    await Promise.all([
      db
        .from('pipeline_stages')
        .select('id,name,color,position,is_cold_stage')
        .eq('pipeline_id', pipeline.id)
        .order('position'),
      db.from('profiles').select('id,user_id,full_name,email'),
      fetchAll<ReportLead>((from, to) => {
        let q = db
          .from('deals')
          .select('id,stage_id,assigned_to,created_at')
          .eq('pipeline_id', pipeline.id)
          .order('created_at')
          .range(from, to);
        if (since) q = q.gte('created_at', since.toISOString());
        return q;
      }),
      fetchAll<ReportStageEvent>((from, to) =>
        db
          .from('deal_stage_events')
          .select('deal_id,to_stage_id,created_at')
          .eq('pipeline_id', pipeline.id)
          .order('created_at')
          .range(from, to)
      ).catch(() => [] as ReportStageEvent[]), // 060 not applied yet → current stage only
      fetchAll<ResponseSampleInput>((from, to) =>
        db
          .from('messages')
          .select('conversation_id,sender_type,sender_id,created_at')
          .gte('created_at', msgFetchSince.toISOString())
          .order('created_at')
          .range(from, to)
      ),
      fetchAll<{ close_reason: string | null }>((from, to) => {
        let q = db
          .from('conversations')
          .select('close_reason')
          .eq('status', 'closed')
          .not('closed_at', 'is', null)
          .order('closed_at')
          .range(from, to);
        if (since) q = q.gte('closed_at', since.toISOString());
        return q;
      }).catch(() => [] as { close_reason: string | null }[]), // 058 not applied
    ]);
  if (stagesRes.error) throw stagesRes.error;

  const stages = (stagesRes.data ?? []) as ReportStage[];
  const personRows = (people.data ?? []) as ReportPerson[];
  const samples = deriveResponseSamples(messages);
  const repliedSince = msgSince;

  const { steps, summary } = buildFunnel(stages, leads, events);
  return {
    kind: 'ok',
    report: {
      steps,
      summary,
      staff: buildStaffRows(
        stages,
        leads,
        events,
        personRows,
        samples,
        repliedSince,
        noOwnerLabel
      ),
      response: summariseResponseTime(samples, repliedSince),
      botResponse: summariseResponseTime(
        samples.filter((s) => s.repliedByType === 'bot'),
        repliedSince
      ),
      closeReasons: buildCloseReasons(closed.map((c) => c.close_reason)),
      closedChats: closed.length,
    },
  };
}
