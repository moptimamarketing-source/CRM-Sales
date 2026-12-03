// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/reach/appointments.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: move live reads behind the preview access guard and show CouldntLoad on failure; log only error codes.

import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';
import { requireOpenKuasaPreviewAccess } from '@/lib/openkuasa/crm/preview-access';
import { createCrmReachData } from '@/lib/openkuasa/reach/data';
import type { Appointment } from '@/lib/openkuasa/reach/types';
import AppointmentsScreen from '@/screens/openkuasa/reach/appointments';

export const dynamic = 'force-dynamic';

export default async function AppointmentsPage() {
  const ctx = await requireOpenKuasaPreviewAccess();
  let appointments: Appointment[];
  try {
    appointments = await createCrmReachData(ctx.supabase, ctx.accountId).listAppointments();
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
    console.error('[openkuasa/appointments] could not load appointments', code);
    return (
      <CouldntLoad
        title="Appointments"
        subtitle="Book, reschedule and track appointments with your contacts."
        thing="appointments"
      />
    );
  }
  return <AppointmentsScreen appointments={appointments} />;
}
