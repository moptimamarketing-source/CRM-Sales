/**
 * Follow-up helpers for the Lead Sales list.
 *
 * Follow-ups are rows in `contact_follow_ups` (052). A row is open while
 * `completed_at` is NULL. A lead's "next follow-up" is its contact's
 * open row with the earliest due date; rows with no due date come last.
 */

export interface FollowUpRow {
  id: string;
  contact_id: string;
  due_at: string | null;
  completed_at: string | null;
}

export type FollowUpState = "none" | "overdue" | "today" | "upcoming";

/** Earliest open follow-up per contact id. */
export function nextOpenFollowUps<T extends FollowUpRow>(
  rows: readonly T[],
): Map<string, T> {
  const out = new Map<string, T>();
  for (const row of rows) {
    if (row.completed_at) continue;
    const current = out.get(row.contact_id);
    if (!current || isEarlier(row.due_at, current.due_at)) {
      out.set(row.contact_id, row);
    }
  }
  return out;
}

function isEarlier(a: string | null, b: string | null): boolean {
  if (a === null) return false;
  if (b === null) return true;
  return new Date(a).getTime() < new Date(b).getTime();
}

/**
 * Where a due date sits relative to `now`, by the viewer's local day.
 * Past = overdue; later today = today; any later day = upcoming.
 */
export function followUpState(
  dueAt: string | null | undefined,
  now: Date = new Date(),
): FollowUpState {
  if (!dueAt) return "none";
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) return "none";
  if (due.getTime() < now.getTime()) return "overdue";
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  return due.getTime() <= endOfToday.getTime() ? "today" : "upcoming";
}

/**
 * Quick follow-up choices, in days. ANDAIAN from the Task 3 draft
 * (FU1 after 1 day, FU2 after 3 days, call after 7 days) — not yet
 * confirmed by the sales team.
 */
export const FOLLOW_UP_PRESET_DAYS = [1, 3, 7] as const;

/** `now` plus whole days, at 10:00 local time (inside working hours). */
export function followUpDueAt(days: number, now: Date = new Date()): string {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  d.setHours(10, 0, 0, 0);
  return d.toISOString();
}
