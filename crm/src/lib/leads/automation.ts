/**
 * Lead automation settings (Fasa 2, migration 059).
 *
 * The rules themselves run in the database (triggers + the sweep
 * function run_lead_automation_sweep). This file holds what the app
 * needs around them: the defaults, the same validation the database
 * CHECK applies (so the form can say what is wrong before saving), and
 * the shape of a sweep result.
 *
 * ANDAIAN: 3 and 14 days are starting values until the sales team
 * confirms its follow-up timing.
 */

export interface LeadAutomationSettings {
  /** A new chat or form submission becomes a lead automatically. */
  auto_create_leads: boolean;
  /** Parent silent this many days → follow-up task for the owner. 0 = off. */
  silent_follow_up_days: number;
  /** Parent silent this many days → lead moves to the cold stage. 0 = off. */
  silent_cold_days: number;
}

export const DEFAULT_LEAD_AUTOMATION: LeadAutomationSettings = {
  auto_create_leads: true,
  silent_follow_up_days: 3,
  silent_cold_days: 14,
};

export const MAX_FOLLOW_UP_DAYS = 90;
export const MAX_COLD_DAYS = 365;

export type LeadAutomationError =
  | "followUpRange"
  | "coldRange"
  | "coldBeforeFollowUp";

/**
 * Mirrors crm_settings_silent_days_check. Returns the first problem,
 * or null when the settings can be saved.
 */
export function validateLeadAutomation(
  s: Pick<LeadAutomationSettings, "silent_follow_up_days" | "silent_cold_days">,
): LeadAutomationError | null {
  const f = s.silent_follow_up_days;
  const c = s.silent_cold_days;
  if (!Number.isInteger(f) || f < 0 || f > MAX_FOLLOW_UP_DAYS) return "followUpRange";
  if (!Number.isInteger(c) || c < 0 || c > MAX_COLD_DAYS) return "coldRange";
  if (f > 0 && c > 0 && c <= f) return "coldBeforeFollowUp";
  return null;
}

/** Settings row as read from crm_settings, with defaults for a missing row. */
export function leadAutomationFromRow(
  row: Partial<LeadAutomationSettings> | null | undefined,
): LeadAutomationSettings {
  return {
    auto_create_leads: row?.auto_create_leads ?? DEFAULT_LEAD_AUTOMATION.auto_create_leads,
    silent_follow_up_days:
      row?.silent_follow_up_days ?? DEFAULT_LEAD_AUTOMATION.silent_follow_up_days,
    silent_cold_days: row?.silent_cold_days ?? DEFAULT_LEAD_AUTOMATION.silent_cold_days,
  };
}

export interface SweepResult {
  follow_ups_notified: number;
  silent_follow_ups_created: number;
  leads_moved_cold: number;
}

/** Read the sweep's JSON result defensively (missing keys count as 0). */
export function parseSweepResult(value: unknown): SweepResult {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const n = (k: string) => (typeof v[k] === "number" ? (v[k] as number) : 0);
  return {
    follow_ups_notified: n("follow_ups_notified"),
    silent_follow_ups_created: n("silent_follow_ups_created"),
    leads_moved_cold: n("leads_moved_cold"),
  };
}
