/**
 * Display names for people, keyed by `profiles.user_id`.
 *
 * `issues.assigned_to` and `issues.opened_by` reference
 * `profiles(user_id)` (050_issues.sql), NOT `profiles.id`. The Issues
 * list used to key its name map by `profiles.id`, so every assigned
 * issue showed "Unassigned". Keying by `user_id` here is the fix; the
 * test beside this file pins it.
 */
export interface PersonRow {
  id: string;
  user_id: string;
  full_name: string | null;
  email: string | null;
}

export function peopleByUserId(
  rows: readonly PersonRow[],
): Record<string, string> {
  return Object.fromEntries(
    rows.map((row) => [row.user_id, row.full_name || row.email || row.user_id]),
  );
}
