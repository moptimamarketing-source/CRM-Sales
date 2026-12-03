// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/reach/lead-forms.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: retain the live KPI and chart branches verbatim; receive guarded CRM reads and actions from the route; omit demo figures.

import { BarChart3, TrendingUp } from 'lucide-react';
import { BentoCard, BentoStat } from '@/components/openkuasa/bento/bento';
import { AreaTrend, BarGroup, type Series } from '@/components/openkuasa/charts';
import { LeadFormsView, type LeadFormActions, type LeadFormSubmissionActions } from '@/components/openkuasa/reach/lead-forms-view';
import { formKpis } from '@/lib/openkuasa/reach/forms';
import type { SubmissionsTrendPoint } from '@/lib/openkuasa/reach/form-submissions';
import type { Form } from '@/lib/openkuasa/reach/types';

const SUBMISSIONS_SERIES: Series[] = [
  { key: 'submissions', label: 'Submissions', color: 'var(--chart-1)' },
];

const TOP_FORMS_SERIES: Series[] = [
  { key: 'contacts', label: 'Contacts', color: 'var(--chart-1)' },
];

const TOP_FORMS_LIMIT = 6;

function topForms(forms: Form[]) {
  return [...forms]
    .filter((f) => f.submissions_count > 0)
    .sort((a, b) => b.submissions_count - a.submissions_count)
    .slice(0, TOP_FORMS_LIMIT)
    .map((f) => ({ label: f.name, contacts: f.submissions_count }));
}

export type SubmissionFigures = { today: number; trend: SubmissionsTrendPoint[] };

export default function LeadFormsScreen({ forms, figures, publicOrigin, actions, submissions }: {
  forms: Form[];
  figures: SubmissionFigures | null;
  publicOrigin?: string;
  actions: LeadFormActions;
  submissions: LeadFormSubmissionActions;
}) {
  const kpis = formKpis(forms);
  const totalForms = kpis.total_forms.toLocaleString('en-US');
  const totalLeads = kpis.total_leads.toLocaleString('en-US');
  const liveTopForms = topForms(forms);
  const top = figures ? (
    <>
      <BentoCard tone="primary" className="col-span-1 md:col-span-3">
        <BentoStat label="Total forms" value={totalForms} onPrimary />
      </BentoCard>
      <BentoCard className="col-span-1 md:col-span-3">
        <BentoStat label="Total leads" value={totalLeads} />
      </BentoCard>
      <BentoCard className="col-span-1 md:col-span-3">
        <BentoStat label="Conversion" value={kpis.conversion} />
      </BentoCard>
      <BentoCard className="col-span-1 md:col-span-3">
        <BentoStat label="New today" value={figures.today.toLocaleString('en-US')} />
      </BentoCard>

      {/* No funnel beside it: a form start is not recorded. */}
      <BentoCard
        title="Submissions over time"
        subtitle="Last 14 days"
        icon={TrendingUp}
        className="col-span-2 md:col-span-12"
      >
        <AreaTrend data={figures.trend} series={SUBMISSIONS_SERIES} height={240} />
      </BentoCard>
    </>
  ) : (
    <>
      <BentoCard tone="primary" className="col-span-2 md:col-span-4">
        <BentoStat label="Total forms" value={totalForms} onPrimary />
      </BentoCard>
      <BentoCard className="col-span-1 md:col-span-4">
        <BentoStat label="Total leads" value={totalLeads} />
      </BentoCard>
      <BentoCard className="col-span-1 md:col-span-4">
        <BentoStat label="Conversion" value={kpis.conversion} />
      </BentoCard>
    </>
  );
  const bottom = liveTopForms.length > 0 ? (
    <BentoCard
      title="Top forms by contacts"
      subtitle="All time"
      icon={BarChart3}
      className="col-span-2 md:col-span-12"
    >
      <BarGroup data={liveTopForms} series={TOP_FORMS_SERIES} horizontal height={220} />
    </BentoCard>
  ) : null;

  return (
    <LeadFormsView
      forms={forms}
      actions={actions}
      publicOrigin={publicOrigin}
      submissions={submissions}
      top={top}
      bottom={bottom}
    />
  );
}
