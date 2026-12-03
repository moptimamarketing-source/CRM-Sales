// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/crm/billings-page.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: guard access before request-time CRM reads; use CouldntLoad on failure, without sample data.

import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';
import { requireOpenKuasaPreviewAccess } from '@/lib/openkuasa/crm/preview-access';
import { loadCrmBillings } from '@/lib/openkuasa/crm/billings';
import BillingsScreen from '@/screens/openkuasa/crm/billings';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const ctx = await requireOpenKuasaPreviewAccess();
  let model;
  try {
    model = await loadCrmBillings(ctx.supabase, ctx.accountId, new Date());
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
    console.error('[openkuasa/billings] could not load billings', code);
    return <CouldntLoad title="Billings" subtitle="Invoices and collections." thing="billings" />;
  }
  return <BillingsScreen model={model} />;
}
