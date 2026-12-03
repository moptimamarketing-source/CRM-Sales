// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/crm/automations-page.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: guard request-time CRM reads and admin actions, load real lead-form choices and show CouldntLoad without sample data.

import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';
import {
  automationStats,
  listAutomations,
  listRecentRuns,
  listRunsSince,
  runsSince,
  type AutomationChoice,
} from '@/lib/openkuasa/crm/automations';
import { listCrmPipelines } from '@/lib/openkuasa/crm/deals';
import { requireOpenKuasaPreviewAccess } from '@/lib/openkuasa/crm/preview-access';
import { createCrmReachData } from '@/lib/openkuasa/reach/data';
import { AutomationsView } from '@/screens/openkuasa/crm/automations';
import { saveAutomationAction, switchAutomationAction, deleteAutomationAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function AutomationsPage() {
  const ctx = await requireOpenKuasaPreviewAccess();
  const now = new Date();
  let live: {
    automations: Awaited<ReturnType<typeof listAutomations>>;
    stages: AutomationChoice[];
    forms: AutomationChoice[];
    recent: Awaited<ReturnType<typeof listRecentRuns>>;
    stats: ReturnType<typeof automationStats>;
    runsComplete: boolean;
  } | null = null;
  try {
    const [automations, pipelines, runs, forms] = await Promise.all([
      listAutomations(ctx.supabase, ctx.accountId),
      listCrmPipelines(ctx.supabase, ctx.accountId),
      listRunsSince(ctx.supabase, ctx.accountId, runsSince(now)),
      createCrmReachData(ctx.supabase, ctx.accountId).listForms(),
    ]);
    const recent = await listRecentRuns(ctx.supabase, ctx.accountId, automations);
    const many = pipelines.length > 1;
    live = {
      automations,
      stages: pipelines.flatMap((pipeline) =>
        pipeline.stages.map((stage) => ({
          id: stage.id,
          label: many ? `${stage.name} (${pipeline.name})` : stage.name,
        })),
      ),
      forms: forms.map((form) => ({ id: form.id, label: form.name })),
      recent,
      stats: automationStats(automations, runs.runs, now),
      runsComplete: runs.complete,
    };
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
    console.error('[openkuasa/automations] could not load automations', code);
  }

  if (!live) {
    return (
      <CouldntLoad
        title="Automations"
        subtitle="When something happens in CRM, do one thing about it, without anyone having to remember."
        thing="automations"
      />
    );
  }
  return (
    <AutomationsView
      {...live}
      actions={{ save: saveAutomationAction, switch: switchAutomationAction, remove: deleteAutomationAction }}
    />
  );
}
