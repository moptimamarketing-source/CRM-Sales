// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/form-state.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: copy the Deals action types only; reuse the shared CRM form types, with no write implementation.

import type { CrmFormAction, CrmNotesLoader } from '@/lib/openkuasa/crm/types';
export type {
  CrmFormAction,
  CrmFormState,
  CrmNotesLoader,
} from '@/lib/openkuasa/crm/types';

/** The writes the Deals page offers. Absent for people who can only read. */
export type CrmDealActions = {
  /** Takes a deal's id; read-only. */
  notes: CrmNotesLoader;
  /** Creates a deal, or updates one when the form carries `dealId`. */
  save: CrmFormAction;
  /** Takes `dealId` and `stageId`. */
  move: CrmFormAction;
  /** Takes `dealId` and an optional `lostReason`. */
  markLost: CrmFormAction;
  reopen: CrmFormAction;
  remove: CrmFormAction;
  /** Takes `name` and `stages` (comma-separated). Hands back the new pipeline's `id`. */
  createPipeline: CrmFormAction;
  /** Takes `pipelineId` and `name`. */
  renamePipeline: CrmFormAction;
  /** Takes `pipelineId`. */
  makeDefaultPipeline: CrmFormAction;
  /** Takes `pipelineId`. */
  removePipeline: CrmFormAction;
  /** Takes `pipelineId` and `name`. The stage goes before Won, or last. */
  addStage: CrmFormAction;
  /** Takes `pipelineId`, `stageId`, `name` and `probability` (a whole number, 0 to 100). */
  updateStage: CrmFormAction;
  /** Takes `pipelineId`, `stageId` and `direction` ('up' or 'down'). */
  moveStage: CrmFormAction;
  /** Takes `pipelineId` and `stageId`. */
  removeStage: CrmFormAction;
};
