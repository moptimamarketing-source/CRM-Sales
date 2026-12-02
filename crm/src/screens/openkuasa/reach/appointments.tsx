// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/reach/appointments.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: scope UI and Reach types; receive live appointments after the route access check and enable admin controls.

import { CalendarDays } from 'lucide-react';
import { ScreenContainer } from '@/components/openkuasa/bento/bento';
import { PageHeader } from '@/components/openkuasa/bento/bento';
import { BentoGrid, BentoCard, BentoStat } from '@/components/openkuasa/bento/bento';
import { AppointmentsTable } from '@/components/openkuasa/reach/appointments-table';
import type { Appointment } from '@/lib/openkuasa/reach/types';

export default function AppointmentsScreen({ appointments: appts }: { appointments: Appointment[] }) {
  const canEdit = true;

  const now = new Date().getTime();
  const upcoming = appts.filter(
    (a) => a.status === 'scheduled' && new Date(a.scheduled_at).getTime() >= now,
  ).length;
  const completed = appts.filter((a) => a.status === 'completed').length;
  const noShows = appts.filter((a) => a.status === 'no_show').length;
  const attended = completed + noShows;
  const showRate = attended === 0 ? null : Math.round((completed / attended) * 100);

  return (
    <ScreenContainer>
      <PageHeader
        title="Appointments"
        subtitle="Book, reschedule and track appointments with your contacts."
      />

      <BentoGrid>
        <BentoCard tone="primary" className="col-span-1 md:col-span-3">
          <BentoStat label="Total" value={String(appts.length)} onPrimary />
        </BentoCard>
        <BentoCard className="col-span-1 md:col-span-3">
          <BentoStat label="Upcoming" value={String(upcoming)} />
        </BentoCard>
        <BentoCard className="col-span-1 md:col-span-3">
          <BentoStat label="Completed" value={String(completed)} />
        </BentoCard>
        <BentoCard className="col-span-1 md:col-span-3">
          <BentoStat label="Show-rate" value={showRate === null ? '—' : `${showRate}%`} />
        </BentoCard>

        <BentoCard
          title="Appointments"
          subtitle="Soonest first"
          icon={CalendarDays}
          className="col-span-2 md:col-span-12"
        >
          <AppointmentsTable appointments={appts} canEdit={canEdit} />
        </BentoCard>
      </BentoGrid>
    </ScreenContainer>
  );
}
