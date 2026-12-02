// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/reach/lead-forms.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: guard CRM Reach reads first, wire admin form/submission actions and public links, omit demo data and log only error codes.

import { headers } from 'next/headers';
import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';
import { requireOpenKuasaPreviewAccess } from '@/lib/openkuasa/crm/preview-access';
import { createCrmReachData } from '@/lib/openkuasa/reach/data';
import {
  originFromHeaders,
  submissionsToday,
  submissionsTrend,
  submissionsTrendStart,
} from '@/lib/openkuasa/reach/form-submissions';
import type { Form, ReachData } from '@/lib/openkuasa/reach/types';
import LeadFormsScreen, { type SubmissionFigures } from '@/screens/openkuasa/reach/lead-forms';
import {
  createFormAction, updateFormAction, setFormStatusAction, deleteFormAction,
  listFormSubmissionsAction, deleteFormSubmissionAction,
} from './actions';

export const dynamic = 'force-dynamic';

function errorCode(error: unknown) {
  return error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
}

/** A failed submissions read leaves the source's form-only figures visible. */
async function loadSubmissionFigures(data: ReachData, now: Date): Promise<SubmissionFigures | null> {
  if (!data.listFormSubmissionTimes) return null;
  try {
    const times = await data.listFormSubmissionTimes(submissionsTrendStart(now));
    return { today: submissionsToday(times, now), trend: submissionsTrend(times, now) };
  } catch (error) {
    console.error('[openkuasa/lead-forms] reading submissions failed:', errorCode(error));
    return null;
  }
}

export default async function LeadFormsPage() {
  const ctx = await requireOpenKuasaPreviewAccess();
  let live: { forms: Form[]; figures: SubmissionFigures | null; publicOrigin?: string } | null = null;
  try {
    const data = createCrmReachData(ctx.supabase, ctx.accountId);
    const [forms, figures, requestHeaders] = await Promise.all([
      data.listForms(),
      loadSubmissionFigures(data, new Date()),
      headers(),
    ]);
    live = {
      forms,
      figures,
      publicOrigin: originFromHeaders((name) => requestHeaders.get(name)) ?? undefined,
    };
  } catch (error) {
    console.error('[openkuasa/lead-forms] could not load forms', errorCode(error));
  }
  if (!live) {
    return <CouldntLoad title="Lead Forms" subtitle="Manage all your lead-generation forms." thing="forms" />;
  }
  return (
    <LeadFormsScreen
      {...live}
      actions={{ create: createFormAction, update: updateFormAction, setStatus: setFormStatusAction, remove: deleteFormAction }}
      submissions={{ list: listFormSubmissionsAction, remove: deleteFormSubmissionAction }}
    />
  );
}
