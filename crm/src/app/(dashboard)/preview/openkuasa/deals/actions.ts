"use server";

// ============================================================
// Server actions behind the copied OpenKuasa Deals screen (CRM pilot).
// Each one re-checks preview access (owner/admin), then writes through
// src/lib/openkuasa/crm/deal-writes.ts. Same shapes as OpenKuasa's
// CrmDealActions (src/lib/crm/form-state.ts) so the copied UI calls them
// unchanged.
//
// runWrite is adapted from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/run-write.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434,
// licensed under AGPL-3.0-only (see LICENSE and NOTICE). Modified for PTMO
// CRM on 2026-11-16: logs only an error code, and takes the account context.
// CRM has no deal notes, so a deal's notes are its contact's notes.
// ============================================================

import { revalidatePath } from "next/cache";

import { ContactFormError, listContactNotes } from "@/lib/openkuasa/crm/contact-writes";
import {
  addCrmPipelineStage,
  createCrmDeal,
  createCrmPipeline,
  deleteCrmDeal,
  deleteCrmPipeline,
  deleteCrmPipelineStage,
  loadRequireLostReason,
  lostReasonProblem,
  markCrmDealLost,
  moveCrmDeal,
  moveCrmPipelineStage,
  parseCrmDealForm,
  parsePipelineName,
  parseProbability,
  parseStageList,
  parseStageName,
  readDealId,
  readLostReason,
  readPipelineId,
  readStageId,
  renameCrmPipeline,
  reopenCrmDeal,
  setDefaultCrmPipeline,
  updateCrmDeal,
  updateCrmPipelineStage,
} from "@/lib/openkuasa/crm/deal-writes";
import { requireOpenKuasaPreviewAccess } from "@/lib/openkuasa/crm/preview-access";
import type { CrmFormState, RecordNote } from "@/lib/openkuasa/crm/types";

const PAGE = "/preview/openkuasa/deals";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function typedValues(formData: FormData) {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") values[key] = value;
  }
  return values;
}

function errorCode(error: unknown) {
  return error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "unknown";
}

type WriteResult = string | void | { message: string; id: string };

async function runWrite(formData: FormData, failure: string, write: () => Promise<WriteResult>): Promise<CrmFormState> {
  let result: WriteResult;
  try {
    result = await write();
  } catch (error) {
    if (error instanceof ContactFormError) return { ok: false, error: error.message, values: typedValues(formData) };
    console.error(`[openkuasa/deals] ${failure}`, errorCode(error));
    return { ok: false, error: `${failure} Please try again.`, values: typedValues(formData) };
  }
  revalidatePath(PAGE);
  if (!result) return { ok: true };
  return typeof result === "string" ? { ok: true, message: result } : { ok: true, ...result };
}

async function context() {
  const ctx = await requireOpenKuasaPreviewAccess();
  const { data } = await ctx.supabase.from("profiles").select("id").eq("user_id", ctx.userId).maybeSingle();
  return { ...ctx, profileId: (data as { id: string } | null)?.id ?? null };
}

function field(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

export async function saveDealAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await context();
  return runWrite(formData, "The deal could not be saved.", async () => {
    const fields = parseCrmDealForm(formData);
    if (field(formData, "dealId")) {
      await updateCrmDeal(ctx.supabase, ctx.accountId, readDealId(formData), fields);
      return "Deal updated.";
    }
    await createCrmDeal(ctx.supabase, ctx, fields);
    return "Deal added.";
  });
}

export async function moveDealAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "The deal could not be moved.", async () => {
    await moveCrmDeal(ctx.supabase, ctx.accountId, readDealId(formData), readStageId(formData));
  });
}

export async function markDealLostAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "The deal could not be marked lost.", async () => {
    const id = readDealId(formData);
    const reason = readLostReason(formData);
    const problem = lostReasonProblem(reason ?? "", await loadRequireLostReason(ctx.supabase, ctx.accountId));
    if (problem) throw new ContactFormError(problem);
    await markCrmDealLost(ctx.supabase, ctx.accountId, id, reason);
    return "Deal marked lost.";
  });
}

export async function reopenDealAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "The deal could not be reopened.", async () => {
    await reopenCrmDeal(ctx.supabase, ctx.accountId, readDealId(formData));
    return "Deal reopened.";
  });
}

export async function removeDealAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "The deal could not be deleted.", async () => {
    await deleteCrmDeal(ctx.supabase, ctx.accountId, readDealId(formData));
    return "Deal deleted.";
  });
}

export async function createPipelineAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "The pipeline could not be created.", async () => {
    const name = parsePipelineName(field(formData, "name"));
    const stages = parseStageList(field(formData, "stages"));
    const id = await createCrmPipeline(ctx.supabase, ctx, name, stages);
    return { message: "Pipeline created.", id };
  });
}

export async function renamePipelineAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "The pipeline could not be renamed.", async () => {
    await renameCrmPipeline(ctx.supabase, ctx.accountId, readPipelineId(formData), parsePipelineName(field(formData, "name")));
    return "Pipeline renamed.";
  });
}

export async function makeDefaultPipelineAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "The default pipeline could not be changed.", async () => {
    await setDefaultCrmPipeline(ctx.supabase, ctx.accountId, readPipelineId(formData));
    return "Default pipeline changed.";
  });
}

export async function removePipelineAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "The pipeline could not be deleted.", async () => {
    await deleteCrmPipeline(ctx.supabase, ctx.accountId, readPipelineId(formData));
    return "Pipeline deleted.";
  });
}

export async function addStageAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "The stage could not be added.", async () => {
    await addCrmPipelineStage(ctx.supabase, ctx.accountId, readPipelineId(formData), parseStageName(field(formData, "name")));
    return "Stage added.";
  });
}

export async function updateStageAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "The stage could not be saved.", async () => {
    await updateCrmPipelineStage(
      ctx.supabase,
      ctx.accountId,
      readPipelineId(formData),
      readStageId(formData),
      parseStageName(field(formData, "name")),
      parseProbability(field(formData, "probability")),
    );
    return "Stage saved.";
  });
}

export async function moveStageAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "The stage could not be moved.", async () => {
    const direction = field(formData, "direction");
    if (direction !== "up" && direction !== "down") throw new ContactFormError("Choose up or down.");
    await moveCrmPipelineStage(ctx.supabase, ctx.accountId, readPipelineId(formData), readStageId(formData), direction);
  });
}

export async function removeStageAction(_prev: CrmFormState, formData: FormData): Promise<CrmFormState> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return runWrite(formData, "The stage could not be deleted.", async () => {
    await deleteCrmPipelineStage(ctx.supabase, ctx.accountId, readPipelineId(formData), readStageId(formData));
    return "Stage deleted.";
  });
}

/** Read-only: the notes of the deal's contact, or null when they cannot be had. */
export async function dealNotesAction(dealId: string): Promise<RecordNote[] | null> {
  const ctx = await requireOpenKuasaPreviewAccess();
  if (!UUID.test(dealId)) return null;
  try {
    const { data, error } = await ctx.supabase
      .from("deals")
      .select("contact_id")
      .eq("id", dealId)
      .eq("account_id", ctx.accountId)
      .maybeSingle();
    if (error) throw error;
    const contactId = (data as { contact_id: string } | null)?.contact_id;
    return contactId ? await listContactNotes(ctx.supabase, ctx.accountId, contactId) : [];
  } catch (error) {
    console.error("[openkuasa/deals] could not load notes", errorCode(error));
    return null;
  }
}
