// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/app/f/[formId]/not-found.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use CRM public-form reads and view recording with the request client; reuse scoped public UI and preserve closed/missing form privacy.

import { PublicFormNotice, PublicFormShell } from '@/components/openkuasa/reach/public-form-shell';

/** A link with no form behind it. Says so, and offers nothing of the app. */
export default function PublicFormNotFound() {
  return (
    <PublicFormShell>
      <PublicFormNotice title="Form not found">
        There is no form at this link. Check that you copied the whole link.
      </PublicFormNotice>
    </PublicFormShell>
  );
}
