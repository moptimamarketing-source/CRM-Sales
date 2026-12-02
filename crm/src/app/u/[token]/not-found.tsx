// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/app/u/[token]/not-found.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use CRM unsubscribe verification and the scoped public UI; retain confirmation-only opt-out and source error states.

import { PublicFormNotice, PublicFormShell } from '@/components/openkuasa/reach/public-form-shell';

/** A link this site did not make. Says so, and offers nothing of the app. */
export default function UnsubscribeNotFound() {
  return (
    <PublicFormShell>
      <PublicFormNotice title="Link not valid">
        This unsubscribe link is not valid. Use the link in the email you received.
      </PublicFormNotice>
    </PublicFormShell>
  );
}
