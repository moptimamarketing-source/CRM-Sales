// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/finance/products.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: guard access before request-time CRM reads; use CouldntLoad on failure, without sample data.

import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';
import { requireOpenKuasaPreviewAccess } from '@/lib/openkuasa/crm/preview-access';
import Screen from '@/screens/openkuasa/finance/products';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const ctx = await requireOpenKuasaPreviewAccess();
  let screen;
  try {
    screen = await Screen({ ctx: { client: ctx.supabase, orgId: ctx.accountId } });
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
    console.error('[openkuasa/products] could not load products', code);
    return <CouldntLoad title="Products" subtitle="Products & services you sell." thing="products" />;
  }
  return screen;
}
