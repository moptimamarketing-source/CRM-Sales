// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/pipelines.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: gather pure browser form constants/checks from the attributed sources below; no writes.

import { DEFAULT_STAGES } from '@/lib/openkuasa/crm/deals';
export { isWonStage } from '@/lib/openkuasa/crm/deals';
export type {
  CrmDeal,
  CrmDealContactChoice,
  CrmPipeline,
  CrmPipelineStage,
} from '@/lib/openkuasa/crm/deals';

// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/pipelines.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: retain only the constants and pure browser checks used by the copied deal forms; no writes.

export const MAX_PIPELINE_NAME_LENGTH = 60;

export const MIN_PIPELINE_STAGES = 2;

export const MAX_PIPELINE_STAGES = 12;

export const MAX_STAGE_NAME_LENGTH = 30;

export const DEFAULT_STAGE_LIST = DEFAULT_STAGES.map(
  (stage) => stage.name
).join(', ');

export const LAST_PIPELINE_MESSAGE = 'A workspace needs at least one pipeline.';

export const STAGE_GONE = 'That stage no longer exists.';

export const MIN_STAGES_MESSAGE = 'A pipeline needs at least two stages.';

export const MAX_STAGES_MESSAGE = `A pipeline can have at most ${MAX_PIPELINE_STAGES} stages.`;

export const STAGE_PROBABILITY_MESSAGE =
  'Enter the win chance as a whole number from 0 to 100.';

export function pipelineHasDealsMessage(count?: number): string {
  if (!count) return "Move or delete this pipeline's deals first.";
  return `Move or delete this pipeline's ${count} ${count === 1 ? 'deal' : 'deals'} first.`;
}

export function parseStageName(value: string): string {
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name) throw new Error('Enter a name for the stage.');
  if (name.length > MAX_STAGE_NAME_LENGTH) {
    throw new Error(
      `Keep the stage name to ${MAX_STAGE_NAME_LENGTH} characters or fewer.`
    );
  }
  return name;
}

export function parseStageProbability(value: string): number {
  const typed = value.trim();
  // Digits only: no sign, no decimal point, and not blank.
  if (!/^\d{1,3}$/.test(typed)) throw new Error(STAGE_PROBABILITY_MESSAGE);
  const probability = Number(typed);
  if (probability > 100) throw new Error(STAGE_PROBABILITY_MESSAGE);
  return probability;
}

export function stageHasDealsMessage(count?: number): string {
  if (!count) return "Move or delete this stage's deals first.";
  return `Move or delete this stage's ${count} ${count === 1 ? 'deal' : 'deals'} first.`;
}

// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/deals.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: retain only the constants and pure browser checks used by the copied deal forms; no writes.

export const MAX_DEAL_TITLE_LENGTH = 200;

export const MAX_LOST_REASON_LENGTH = 200;

export function lostReasonProblem(
  reason: string,
  required: boolean
): string | null {
  return required && !reason.trim() ? LOST_REASON_REQUIRED_MESSAGE : null;
}

// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/contacts.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: retain only the constants and pure browser checks used by the copied deal forms; no writes.

export const MAX_TAG_LENGTH = 30;

// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/settings.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: retain only the constants and pure browser checks used by the copied deal forms; no writes.

export const LOST_REASON_REQUIRED_MESSAGE =
  'This workspace requires a reason to mark a deal lost. Enter one and try again.';
