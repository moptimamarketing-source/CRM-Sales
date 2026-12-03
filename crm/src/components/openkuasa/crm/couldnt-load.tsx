// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/components/crm/couldnt-load.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: isolate preview imports.

import { PageHeader } from '@/components/openkuasa/bento/bento';
import { ScreenContainer } from '@/components/openkuasa/bento/bento';

/**
 * What a Kasturi screen shows when its live read fails and a database is
 * configured: its own header and a short message, never sample figures in
 * place of the workspace's own.
 */
export function CouldntLoad({
  title,
  subtitle,
  thing,
}: {
  title: string;
  subtitle: string;
  thing: string;
}) {
  return (
    <ScreenContainer>
      <PageHeader title={title} subtitle={subtitle} />
      <p className="text-muted-foreground grid min-h-24 place-items-center text-center text-sm">
        Couldn&apos;t load your {thing} — please refresh
      </p>
    </ScreenContainer>
  );
}
