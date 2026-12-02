// ============================================================
// Deal and pipeline writes for the OpenKuasa Deals preview (Batch 1).
//
// Parsing, messages and the status rules are copied from OpenKuasa
// (https://github.com/OpenKuasa/OpenKuasa), src/lib/crm/deals.ts and
// src/lib/crm/pipelines.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434,
// licensed under AGPL-3.0-only (see LICENSE and NOTICE). Modified for PTMO
// CRM on 2026-11-16: writes CRM's deals / pipelines / pipeline_stages
// (with 053's tag, won_at, lost_at, lost_reason, probability_percent and
// is_default). CRM stores deals.value in ringgit (not cents), keeps the
// owner in assigned_to (a profiles.id) and has no last_activity_at, so
// updated_at is the activity stamp. pipeline_stages has no account_id, so
// a stage is accepted only through a pipeline of the active account.
// Server-only.
// ============================================================

import type { SupabaseClient } from "@supabase/supabase-js";

import { ContactFormError } from "./contact-writes";
import { isWonStage, stageProbabilities, stageStatusPatch, type CrmDealStatus } from "./deals";

export const MAX_DEAL_TITLE_LENGTH = 200;
export const MAX_LOST_REASON_LENGTH = 200;
// deals.value is NUMERIC(12,2).
export const MAX_DEAL_VALUE = 9_999_999_999;
export const MAX_TAG_LENGTH = 30;
export const MAX_PIPELINE_NAME_LENGTH = 60;
export const MIN_PIPELINE_STAGES = 2;
export const MAX_PIPELINE_STAGES = 12;
export const MAX_STAGE_NAME_LENGTH = 30;

export const LOST_REASON_REQUIRED_CODE = "KR001";
export const LOST_REASON_REQUIRED_MESSAGE = "This workspace requires a reason to mark a deal lost.";
export const LAST_PIPELINE_MESSAGE = "A workspace needs at least one pipeline.";
export const STAGE_GONE = "That stage no longer exists.";
export const MIN_STAGES_MESSAGE = "A pipeline needs at least two stages.";
export const MAX_STAGES_MESSAGE = `A pipeline can have at most ${MAX_PIPELINE_STAGES} stages.`;
export const STAGE_PROBABILITY_MESSAGE = "Enter the win chance as a whole number from 0 to 100.";

const VALUE_MESSAGE = "Enter the value as a number of ringgit, such as 18000.";
const GONE = "That deal no longer exists.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FOREIGN_KEY_VIOLATION = "23503";
const UNIQUE_VIOLATION = "23505";

export type DealWriteContext = { accountId: string; userId: string; profileId?: string | null };

export type CrmDealFields = {
  title: string;
  contact_id: string;
  stage_id: string;
  value_cents: number;
  tag: string | null;
  /** `YYYY-MM-DD`. */
  expected_close_date: string | null;
};

function readString(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

/** Ringgit as typed ('18000', '18,000.50', 'RM 18 000') to cents; blank is zero. */
export function parseRinggit(value: string): number {
  const typed = value.trim().replace(/^rm/i, "").replace(/[\s,]/g, "");
  if (!typed) return 0;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(typed);
  if (!match) throw new ContactFormError(VALUE_MESSAGE);
  const whole = Number(match[1]);
  if (whole > MAX_DEAL_VALUE) throw new ContactFormError("Enter a value below RM 10,000,000,000.");
  return whole * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

function parseCloseDate(value: string) {
  const invalid = new ContactFormError("Enter a valid expected close date.");
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw invalid;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw invalid;
  return value;
}

/** Validates the deal form: `title`, `contactId`, `stageId`, `value`, `tag`, `expectedCloseDate`. */
export function parseCrmDealForm(formData: FormData): CrmDealFields {
  const title = readString(formData, "title").replace(/\s+/g, " ");
  const contactId = readString(formData, "contactId");
  const stageId = readString(formData, "stageId");
  const tag = readString(formData, "tag").replace(/\s+/g, " ");
  const closeDate = readString(formData, "expectedCloseDate");

  if (!title) throw new ContactFormError("Enter a title for the deal.");
  if (title.length > MAX_DEAL_TITLE_LENGTH) {
    throw new ContactFormError(`Keep the title to ${MAX_DEAL_TITLE_LENGTH} characters or fewer.`);
  }
  if (!UUID.test(contactId)) throw new ContactFormError("Choose a contact.");
  if (!UUID.test(stageId)) throw new ContactFormError("Choose a stage.");
  const valueCents = parseRinggit(readString(formData, "value"));
  if (tag.length > MAX_TAG_LENGTH) throw new ContactFormError(`Keep the tag to ${MAX_TAG_LENGTH} characters or fewer.`);

  return {
    title,
    contact_id: contactId,
    stage_id: stageId,
    value_cents: valueCents,
    tag: tag || null,
    expected_close_date: closeDate ? parseCloseDate(closeDate) : null,
  };
}

export function readDealId(formData: FormData): string {
  const id = readString(formData, "dealId");
  if (!UUID.test(id)) throw new ContactFormError("That deal could not be found.");
  return id;
}

export function readStageId(formData: FormData): string {
  const id = readString(formData, "stageId");
  if (!UUID.test(id)) throw new ContactFormError("That stage could not be found.");
  return id;
}

export function readLostReason(formData: FormData): string | null {
  const reason = readString(formData, "lostReason").replace(/\s+/g, " ");
  if (reason.length > MAX_LOST_REASON_LENGTH) {
    throw new ContactFormError(`Keep the reason to ${MAX_LOST_REASON_LENGTH} characters or fewer.`);
  }
  return reason || null;
}

export function lostReasonProblem(reason: string, required: boolean): string | null {
  return required && !reason.trim() ? LOST_REASON_REQUIRED_MESSAGE : null;
}

function throwWriteError(error: { code?: string; message?: string; details?: string }): never {
  if (error.code === LOST_REASON_REQUIRED_CODE) throw new ContactFormError(LOST_REASON_REQUIRED_MESSAGE);
  if (error.code === FOREIGN_KEY_VIOLATION) {
    const about = `${error.message ?? ""} ${error.details ?? ""}`;
    if (about.includes("contact")) throw new ContactFormError("That contact no longer exists. Choose another.");
    if (about.includes("stage") || about.includes("pipeline")) {
      throw new ContactFormError("That stage no longer exists. Choose another.");
    }
    throw new ContactFormError("The contact or stage you chose no longer exists. Choose another.");
  }
  throw error;
}

type StageState = { id: string; name: string; pipeline_id: string };
type DealState = { id: string; status: CrmDealStatus; stage_id: string; pipeline_id: string };

/** A stage of one of the account's pipelines, or a form error. */
async function readStage(client: SupabaseClient, accountId: string, stageId: string): Promise<StageState> {
  const { data, error } = await client
    .from("pipeline_stages")
    .select("id,name,pipeline_id,pipelines!inner(account_id)")
    .eq("id", stageId)
    .eq("pipelines.account_id", accountId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new ContactFormError("That stage no longer exists. Choose another.");
  const row = data as unknown as StageState;
  return { id: row.id, name: row.name, pipeline_id: row.pipeline_id };
}

async function readDeal(client: SupabaseClient, accountId: string, id: string): Promise<DealState> {
  const { data, error } = await client
    .from("deals")
    .select("id,status,stage_id,pipeline_id")
    .eq("id", id)
    .eq("account_id", accountId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new ContactFormError(GONE);
  const row = data as { id: string; status: string | null; stage_id: string; pipeline_id: string };
  return { ...row, status: row.status === "won" || row.status === "lost" ? row.status : "open" };
}

async function patchDeal(client: SupabaseClient, accountId: string, id: string, patch: Record<string, unknown>, now: string) {
  const { data, error } = await client
    .from("deals")
    .update({ ...patch, updated_at: now })
    .eq("id", id)
    .eq("account_id", accountId)
    .select("id");
  if (error) throwWriteError(error);
  if (!data || data.length === 0) throw new ContactFormError(GONE);
}

function dealColumns(fields: CrmDealFields) {
  const { value_cents, ...rest } = fields;
  return { ...rest, value: value_cents / 100 };
}

/** Adds a deal into the chosen stage's pipeline; a deal added straight into "Won" is won. */
export async function createCrmDeal(client: SupabaseClient, ctx: DealWriteContext, fields: CrmDealFields, now = new Date()) {
  const stamp = now.toISOString();
  const stage = await readStage(client, ctx.accountId, fields.stage_id);
  const { error } = await client.from("deals").insert({
    ...dealColumns(fields),
    user_id: ctx.userId,
    account_id: ctx.accountId,
    pipeline_id: stage.pipeline_id,
    currency: "MYR",
    status: "open",
    ...stageStatusPatch("open", isWonStage(stage.name), stamp),
    ...(ctx.profileId ? { assigned_to: ctx.profileId } : {}),
  });
  if (error) throwWriteError(error);
}

/** Saves the edit form; choosing another stage there moves the deal too. */
export async function updateCrmDeal(client: SupabaseClient, accountId: string, id: string, fields: CrmDealFields, now = new Date()) {
  const stamp = now.toISOString();
  const deal = await readDeal(client, accountId, id);
  let statusPatch = {};
  if (fields.stage_id !== deal.stage_id) {
    const stage = await readStage(client, accountId, fields.stage_id);
    if (stage.pipeline_id !== deal.pipeline_id) throw new ContactFormError("Choose a stage from this deal's pipeline.");
    statusPatch = stageStatusPatch(deal.status, isWonStage(stage.name), stamp);
  }
  await patchDeal(client, accountId, id, { ...dealColumns(fields), ...statusPatch }, stamp);
}

/** Moves a deal to another stage of its pipeline. */
export async function moveCrmDeal(client: SupabaseClient, accountId: string, id: string, stageId: string, now = new Date()) {
  const stamp = now.toISOString();
  const [deal, stage] = await Promise.all([readDeal(client, accountId, id), readStage(client, accountId, stageId)]);
  if (deal.stage_id === stage.id) return;
  if (stage.pipeline_id !== deal.pipeline_id) throw new ContactFormError("Choose a stage from this deal's pipeline.");
  await patchDeal(client, accountId, id, { stage_id: stage.id, ...stageStatusPatch(deal.status, isWonStage(stage.name), stamp) }, stamp);
}

/** Marks a deal lost where it stands, with the reason if one was given. */
export async function markCrmDealLost(client: SupabaseClient, accountId: string, id: string, reason: string | null, now = new Date()) {
  const stamp = now.toISOString();
  await patchDeal(client, accountId, id, { status: "lost", lost_at: stamp, lost_reason: reason, won_at: null }, stamp);
}

/** Brings a lost deal back: open, or won when it sits in the "Won" stage. */
export async function reopenCrmDeal(client: SupabaseClient, accountId: string, id: string, now = new Date()) {
  const stamp = now.toISOString();
  const deal = await readDeal(client, accountId, id);
  if (deal.status !== "lost") return;
  const stage = await readStage(client, accountId, deal.stage_id);
  const won = isWonStage(stage.name);
  await patchDeal(client, accountId, id, { status: won ? "won" : "open", won_at: won ? stamp : null, lost_at: null, lost_reason: null }, stamp);
}

export async function deleteCrmDeal(client: SupabaseClient, accountId: string, id: string) {
  const { data, error } = await client.from("deals").delete().eq("id", id).eq("account_id", accountId).select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new ContactFormError(GONE);
}

// ---- Pipelines and stages ------------------------------------------------

export function parsePipelineName(value: string): string {
  const name = value.trim().replace(/\s+/g, " ");
  if (!name) throw new ContactFormError("Enter a name for the pipeline.");
  if (name.length > MAX_PIPELINE_NAME_LENGTH) {
    throw new ContactFormError(`Keep the pipeline name to ${MAX_PIPELINE_NAME_LENGTH} characters or fewer.`);
  }
  return name;
}

export function parseStageName(value: string): string {
  const name = value.trim().replace(/\s+/g, " ");
  if (!name) throw new ContactFormError("Enter a name for the stage.");
  if (name.length > MAX_STAGE_NAME_LENGTH) {
    throw new ContactFormError(`Keep each stage name to ${MAX_STAGE_NAME_LENGTH} characters or fewer.`);
  }
  return name;
}

/** Stage names typed on one line with commas, in board order. */
export function parseStageList(value: string): string[] {
  const names = value
    .split(",")
    .map((name) => name.trim().replace(/\s+/g, " "))
    .filter(Boolean);
  if (names.length < MIN_PIPELINE_STAGES) throw new ContactFormError("Enter at least two stages, separated by commas.");
  if (names.length > MAX_PIPELINE_STAGES) throw new ContactFormError(MAX_STAGES_MESSAGE);
  const seen = new Set<string>();
  for (const name of names) {
    if (name.length > MAX_STAGE_NAME_LENGTH) {
      throw new ContactFormError(
        `Keep each stage name to ${MAX_STAGE_NAME_LENGTH} characters or fewer. "${name.slice(0, MAX_STAGE_NAME_LENGTH)}…" is too long.`,
      );
    }
    const key = name.toLowerCase();
    if (seen.has(key)) throw new ContactFormError(`Use each stage name once. "${name}" appears twice.`);
    seen.add(key);
  }
  return names;
}

export function parseProbability(value: string): number {
  const n = Number(value.trim());
  if (!value.trim() || !Number.isInteger(n) || n < 0 || n > 100) throw new ContactFormError(STAGE_PROBABILITY_MESSAGE);
  return n;
}

export function readPipelineId(formData: FormData): string {
  const id = readString(formData, "pipelineId");
  if (!UUID.test(id)) throw new ContactFormError("That pipeline could not be found.");
  return id;
}

export function pipelineHasDealsMessage(count?: number): string {
  if (!count) return "Move or delete this pipeline's deals first.";
  return `Move or delete this pipeline's ${count} ${count === 1 ? "deal" : "deals"} first.`;
}

async function ownPipeline(client: SupabaseClient, accountId: string, id: string) {
  const { data, error } = await client.from("pipelines").select("id,is_default").eq("id", id).eq("account_id", accountId).maybeSingle();
  if (error) throw error;
  if (!data) throw new ContactFormError("That pipeline could not be found.");
  return data as { id: string; is_default: boolean };
}

async function stagesOf(client: SupabaseClient, pipelineId: string) {
  const { data, error } = await client
    .from("pipeline_stages")
    .select("id,name,position")
    .eq("pipeline_id", pipelineId)
    .order("position", { ascending: true });
  if (error) throw error;
  return (data ?? []) as { id: string; name: string; position: number }[];
}

async function dealCount(client: SupabaseClient, accountId: string, column: "pipeline_id" | "stage_id", id: string) {
  const { count, error } = await client.from("deals").select("id", { count: "exact", head: true }).eq("account_id", accountId).eq(column, id);
  if (error) throw error;
  return count ?? 0;
}

/** Adds a pipeline with its stages (win chances spread evenly) and returns its id. */
export async function createCrmPipeline(client: SupabaseClient, ctx: DealWriteContext, name: string, stages: string[]): Promise<string> {
  const { data, error } = await client
    .from("pipelines")
    .insert({ name, user_id: ctx.userId, account_id: ctx.accountId })
    .select("id")
    .single();
  if (error) throw error;
  const id = (data as { id: string }).id;
  const chances = stageProbabilities(stages.length);
  const { error: stageError } = await client
    .from("pipeline_stages")
    .insert(stages.map((stage, position) => ({ pipeline_id: id, name: stage, position, probability_percent: chances[position] })));
  if (stageError) {
    await client.from("pipelines").delete().eq("id", id).eq("account_id", ctx.accountId);
    throw stageError;
  }
  return id;
}

export async function renameCrmPipeline(client: SupabaseClient, accountId: string, id: string, name: string) {
  const { data, error } = await client.from("pipelines").update({ name }).eq("id", id).eq("account_id", accountId).select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new ContactFormError("That pipeline could not be found.");
}

/** Makes one pipeline the default; the account's other pipelines stop being it. */
export async function setDefaultCrmPipeline(client: SupabaseClient, accountId: string, id: string) {
  await ownPipeline(client, accountId, id);
  const { error: clearError } = await client.from("pipelines").update({ is_default: false }).eq("account_id", accountId).eq("is_default", true);
  if (clearError) throw clearError;
  const { error } = await client.from("pipelines").update({ is_default: true }).eq("id", id).eq("account_id", accountId);
  if (error && error.code !== UNIQUE_VIOLATION) throw error;
}

/** Deletes an empty pipeline; never the account's last one. */
export async function deleteCrmPipeline(client: SupabaseClient, accountId: string, id: string) {
  await ownPipeline(client, accountId, id);
  const { count, error } = await client.from("pipelines").select("id", { count: "exact", head: true }).eq("account_id", accountId);
  if (error) throw error;
  if ((count ?? 0) <= 1) throw new ContactFormError(LAST_PIPELINE_MESSAGE);
  const deals = await dealCount(client, accountId, "pipeline_id", id);
  if (deals > 0) throw new ContactFormError(pipelineHasDealsMessage(deals));
  const { error: deleteError } = await client.from("pipelines").delete().eq("id", id).eq("account_id", accountId);
  if (deleteError) throw deleteError;
}

/** Adds a stage before "Won" (or last when there is none). */
export async function addCrmPipelineStage(client: SupabaseClient, accountId: string, pipelineId: string, name: string) {
  await ownPipeline(client, accountId, pipelineId);
  const stages = await stagesOf(client, pipelineId);
  if (stages.length >= MAX_PIPELINE_STAGES) throw new ContactFormError(MAX_STAGES_MESSAGE);
  if (stages.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
    throw new ContactFormError(`Use each stage name once. "${name}" appears twice.`);
  }
  const wonIndex = stages.findIndex((s) => isWonStage(s.name));
  const at = wonIndex === -1 ? stages.length : wonIndex;
  for (const s of stages.slice(at).reverse()) {
    const { error } = await client.from("pipeline_stages").update({ position: s.position + 1 }).eq("id", s.id);
    if (error) throw error;
  }
  const { error } = await client.from("pipeline_stages").insert({ pipeline_id: pipelineId, name, position: at });
  if (error) throw error;
}

export async function updateCrmPipelineStage(
  client: SupabaseClient,
  accountId: string,
  pipelineId: string,
  stageId: string,
  name: string,
  probability: number,
) {
  await ownPipeline(client, accountId, pipelineId);
  const { data, error } = await client
    .from("pipeline_stages")
    .update({ name, probability_percent: probability })
    .eq("id", stageId)
    .eq("pipeline_id", pipelineId)
    .select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new ContactFormError(STAGE_GONE);
}

/** Swaps a stage with its neighbour above or below. */
export async function moveCrmPipelineStage(
  client: SupabaseClient,
  accountId: string,
  pipelineId: string,
  stageId: string,
  direction: "up" | "down",
) {
  await ownPipeline(client, accountId, pipelineId);
  const stages = await stagesOf(client, pipelineId);
  const index = stages.findIndex((s) => s.id === stageId);
  if (index === -1) throw new ContactFormError(STAGE_GONE);
  const other = stages[direction === "up" ? index - 1 : index + 1];
  if (!other) return;
  const here = stages[index];
  for (const [id, position] of [
    [here.id, other.position],
    [other.id, here.position],
  ] as const) {
    const { error } = await client.from("pipeline_stages").update({ position }).eq("id", id).eq("pipeline_id", pipelineId);
    if (error) throw error;
  }
}

/** Deletes an empty stage; a pipeline keeps at least two. */
export async function deleteCrmPipelineStage(client: SupabaseClient, accountId: string, pipelineId: string, stageId: string) {
  await ownPipeline(client, accountId, pipelineId);
  const stages = await stagesOf(client, pipelineId);
  if (!stages.some((s) => s.id === stageId)) throw new ContactFormError(STAGE_GONE);
  if (stages.length <= MIN_PIPELINE_STAGES) throw new ContactFormError(MIN_STAGES_MESSAGE);
  const deals = await dealCount(client, accountId, "stage_id", stageId);
  if (deals > 0) throw new ContactFormError(`Move this stage's ${deals} ${deals === 1 ? "deal" : "deals"} first.`);
  const { error } = await client.from("pipeline_stages").delete().eq("id", stageId).eq("pipeline_id", pipelineId);
  if (error) throw error;
}

/** Whether the account requires a reason to mark a deal lost (053's crm_settings). */
export async function loadRequireLostReason(client: SupabaseClient, accountId: string): Promise<boolean> {
  const { data, error } = await client.from("crm_settings").select("require_lost_reason").eq("account_id", accountId).maybeSingle();
  if (error) return false;
  return Boolean((data as { require_lost_reason?: boolean } | null)?.require_lost_reason);
}

export async function saveRequireLostReason(client: SupabaseClient, ctx: DealWriteContext, value: boolean) {
  const { error } = await client
    .from("crm_settings")
    .upsert({ account_id: ctx.accountId, require_lost_reason: value, updated_by: ctx.userId, updated_at: new Date().toISOString() });
  if (error) throw error;
}
