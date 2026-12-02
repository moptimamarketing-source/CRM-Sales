// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/crm/deals-page.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: gate access first, load CRM deals and the lost-reason setting, and wire CRM writer actions; omit billing and sample data.

import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';
import { requireOpenKuasaPreviewAccess } from '@/lib/openkuasa/crm/preview-access';
import {
  getCrmDeal,
  listCrmDealContacts,
  listCrmDeals,
  listCrmPipelines,
} from '@/lib/openkuasa/crm/deals';
import DealsScreen from '@/screens/openkuasa/crm/deals';
import type { CrmDealActions } from '@/screens/openkuasa/crm/deal-form-types';
import { loadRequireLostReason } from '@/lib/openkuasa/crm/deal-writes';
import {
  saveDealAction,
  moveDealAction,
  markDealLostAction,
  reopenDealAction,
  removeDealAction,
  createPipelineAction,
  renamePipelineAction,
  makeDefaultPipelineAction,
  removePipelineAction,
  addStageAction,
  updateStageAction,
  moveStageAction,
  removeStageAction,
  dealNotesAction,
} from './actions';

const ACTIONS: CrmDealActions = {
  save: saveDealAction,
  move: moveDealAction,
  markLost: markDealLostAction,
  reopen: reopenDealAction,
  remove: removeDealAction,
  createPipeline: createPipelineAction,
  renamePipeline: renamePipelineAction,
  makeDefaultPipeline: makeDefaultPipelineAction,
  removePipeline: removePipelineAction,
  addStage: addStageAction,
  updateStage: updateStageAction,
  moveStage: moveStageAction,
  removeStage: removeStageAction,
  notes: dealNotesAction,
};

export const dynamic = 'force-dynamic';

export default async function DealsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireOpenKuasaPreviewAccess();
  const value = (await searchParams).open;
  const openId =
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value
    )
      ? value.toLowerCase()
      : null;

  let live: {
    pipelines: Awaited<ReturnType<typeof listCrmPipelines>>;
    deals: Awaited<ReturnType<typeof listCrmDeals>>;
    contacts: Awaited<ReturnType<typeof listCrmDealContacts>>;
    openDeal: Awaited<ReturnType<typeof getCrmDeal>>;
    requireLostReason: boolean;
  };
  try {
    const [pipelines, deals, contacts, requireLostReason] = await Promise.all([
      listCrmPipelines(ctx.supabase, ctx.accountId),
      listCrmDeals(ctx.supabase, ctx.accountId, 500),
      listCrmDealContacts(ctx.supabase, ctx.accountId),
      loadRequireLostReason(ctx.supabase, ctx.accountId).catch(
        (error: unknown) => {
          const code =
            error && typeof error === 'object' && 'code' in error
              ? String(error.code)
              : 'unknown';
          console.error(
            '[openkuasa/deals] could not load the lost-reason setting',
            code
          );
          return false;
        }
      ),
    ]);
    const openDeal =
      openId && !deals.deals.some((deal) => deal.id === openId)
        ? await getCrmDeal(ctx.supabase, ctx.accountId, openId)
        : null;

    live = { pipelines, deals, contacts, openDeal, requireLostReason };
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String(error.code)
        : 'unknown';
    console.error('[openkuasa/deals] could not load deals', code);
    return (
      <CouldntLoad
        title="Deals"
        subtitle="Your sales pipeline — move deals toward close."
        thing="deals"
      />
    );
  }

  return (
    <DealsScreen
      key={openId ?? 'deals'}
      pipelines={live.pipelines}
      deals={live.deals.deals}
      totalDeals={live.deals.total}
      contacts={live.contacts}
      actions={ACTIONS}
      requireLostReason={live.requireLostReason}
      openId={openId}
      openDeal={live.openDeal}
      now={new Date().toISOString()}
    />
  );
}
