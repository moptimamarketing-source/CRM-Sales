// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/crm/assistant.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: move overview loading into a guarded request-time page; use CouldntLoad on read failure and omit AI and sample data.

import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';
import {
  loadCrmOverview,
  type CrmOverviewModel,
} from '@/lib/openkuasa/crm/overview';
import { requireOpenKuasaPreviewAccess } from '@/lib/openkuasa/crm/preview-access';
import OverviewScreen from '@/screens/openkuasa/crm/overview';

export const dynamic = 'force-dynamic';

export default async function OverviewPage() {
  const ctx = await requireOpenKuasaPreviewAccess();
  let model: CrmOverviewModel;
  try {
    model = await loadCrmOverview(ctx.supabase, ctx.accountId, new Date());
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String(error.code)
        : 'unknown';
    console.error('[openkuasa/overview] could not load overview', code);
    return (
      <CouldntLoad
        title="Overview"
        subtitle="Your CRM at a glance."
        thing="overview"
      />
    );
  }
  return <OverviewScreen model={model} />;
}
