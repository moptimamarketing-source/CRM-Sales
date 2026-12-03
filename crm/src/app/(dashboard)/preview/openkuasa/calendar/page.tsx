// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/crm/calendar-page.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: guard CRM calendar reads first, keep month parsing and use CouldntLoad without the sample fallback; log only error codes.

import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';
import { requireOpenKuasaPreviewAccess } from '@/lib/openkuasa/crm/preview-access';
import { loadCrmCalendar, parseMonth, type CalendarModel } from '@/lib/openkuasa/crm/calendar';
import CalendarView from '@/screens/openkuasa/crm/calendar-page';

export const dynamic = 'force-dynamic';

export default async function CalendarPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireOpenKuasaPreviewAccess();
  const now = new Date();
  const month = parseMonth((await searchParams).month, now);
  let model: CalendarModel;
  try {
    model = await loadCrmCalendar(ctx.supabase, ctx.accountId, month, now);
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
    console.error('[openkuasa/calendar] could not load calendar', code);
    return <CouldntLoad title="Calendar" subtitle="Appointments, follow-ups and deals closing." thing="calendar" />;
  }
  return <CalendarView model={model} />;
}
