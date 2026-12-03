// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/crm/settings-page.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: guard request-time CRM reads before loading; wire the admin rule action and export; use CouldntLoad without samples and omit notifications/connections.

import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';
import { requireOpenKuasaPreviewAccess } from '@/lib/openkuasa/crm/preview-access';
import {
  EXPORT_CONTACTS_MAX,
  loadCrmSettings,
  loadCrmSettingsOverview,
} from '@/lib/openkuasa/crm/settings';
import { CrmSettingsView } from '@/screens/openkuasa/crm/settings';
import { saveRulesAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const ctx = await requireOpenKuasaPreviewAccess();
  let live: {
    settings: Awaited<ReturnType<typeof loadCrmSettings>>;
    overview: Awaited<ReturnType<typeof loadCrmSettingsOverview>>;
  } | null = null;
  try {
    const [settings, overview] = await Promise.all([
      loadCrmSettings(ctx.supabase, ctx.accountId),
      loadCrmSettingsOverview(ctx.supabase, ctx.accountId, ctx.account.name),
    ]);
    live = { settings, overview };
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String(error.code)
        : 'unknown';
    console.error('[openkuasa/settings] could not load settings', code);
  }

  if (!live) {
    return (
      <CouldntLoad
        title="Settings"
        subtitle="CRM's own rules, and where the rest of your workspace is set."
        thing="settings"
      />
    );
  }
  return (
    <CrmSettingsView
      {...live}
      saveRules={saveRulesAction}
      canExport
      exportLimit={EXPORT_CONTACTS_MAX}
    />
  );
}
