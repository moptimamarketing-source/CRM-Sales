/**
 * Lead stages for the Sales team.
 *
 * ANDAIAN (belum muktamad): the sales team has not confirmed its stage
 * list yet — three different lists exist (Task 3 draft, the sales-admin
 * playbook's 13 suggested stages, and the 5 reporting buckets). This is
 * the Task 3 draft flow, used only as the STARTING list.
 *
 * Stages are NOT hard-coded anywhere else. They live in
 * `pipeline_stages` under the pipeline named LEAD_PIPELINE_NAME, so an
 * admin can rename, reorder, add or delete them from Pipeline → Settings
 * without a code change once sales confirms the real list.
 */

export const LEAD_PIPELINE_NAME = "Lead Sales";

export interface DefaultLeadStage {
  name: string;
  color: string;
}

export const DEFAULT_LEAD_STAGES: readonly DefaultLeadStage[] = [
  { name: "Lead baru", color: "#3b82f6" },
  { name: "Dah berbual", color: "#06b6d4" },
  { name: "Info anak lengkap", color: "#eab308" },
  { name: "Pakej diterangkan", color: "#f97316" },
  { name: "Intro / TCE ditempah", color: "#8b5cf6" },
  { name: "Bayaran disahkan", color: "#14b8a6" },
  { name: "Daftar", color: "#22c55e" },
  { name: "Sejuk / tutup", color: "#6b7280" },
];

/** Rows to insert into `pipeline_stages` for a new Lead Sales pipeline. */
export function defaultLeadStageRows(pipelineId: string) {
  return DEFAULT_LEAD_STAGES.map((s, position) => ({
    pipeline_id: pipelineId,
    name: s.name,
    color: s.color,
    position,
  }));
}

/**
 * The account's Lead Sales pipeline, matched by name (case and
 * surrounding spaces ignored). Null when the account has not set one up.
 */
export function findLeadPipeline<T extends { name: string }>(
  pipelines: readonly T[],
): T | null {
  const want = LEAD_PIPELINE_NAME.toLowerCase();
  return pipelines.find((p) => p.name.trim().toLowerCase() === want) ?? null;
}
