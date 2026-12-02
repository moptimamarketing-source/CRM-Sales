// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/crm/broadcasts-page.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: guard request-time CRM reads, wire admin actions and the signed-in profile email, omit samples and pass the server's dry-run flag.

import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';
import {
  listBroadcasts,
  listAudienceContacts,
  listEmailOptOuts,
  retryState,
} from '@/lib/openkuasa/crm/broadcasts';
import { getEmailKeyStatus } from '@/lib/openkuasa/crm/email-key';
import { isEmailDryRun } from '@/lib/openkuasa/crm/email-provider';
import { requireOpenKuasaPreviewAccess } from '@/lib/openkuasa/crm/preview-access';
import { BroadcastsView } from '@/screens/openkuasa/crm/broadcasts';
import {
  saveBroadcastAction,
  deleteBroadcastAction,
  saveEmailSettingsAction,
  removeEmailSettingsAction,
  sendBroadcastAction,
  sendTestAction,
  resumeBroadcastAction,
} from './actions';

export const dynamic = 'force-dynamic';

export default async function BroadcastsPage() {
  const ctx = await requireOpenKuasaPreviewAccess();
  let live: {
    broadcasts: Awaited<ReturnType<typeof listBroadcasts>>;
    contacts: Awaited<ReturnType<typeof listAudienceContacts>>['contacts'];
    complete: boolean;
    optOuts: string[];
    emailKey: Awaited<ReturnType<typeof getEmailKeyStatus>>;
    testAddress: string | null;
  } | null = null;
  try {
    const [broadcasts, audience, optOuts, emailKey, profile] = await Promise.all([
      listBroadcasts(ctx.supabase, ctx.accountId),
      listAudienceContacts(ctx.supabase, ctx.accountId),
      listEmailOptOuts(ctx.supabase, ctx.accountId),
      getEmailKeyStatus(ctx.supabase),
      ctx.supabase.from('profiles').select('email').eq('user_id', ctx.userId).maybeSingle(),
    ]);
    if (profile.error) throw profile.error;
    live = {
      broadcasts,
      ...audience,
      optOuts,
      emailKey,
      testAddress: (profile.data as { email?: string | null } | null)?.email ?? null,
    };
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
    console.error('[openkuasa/broadcasts] could not load broadcasts', code);
  }

  if (!live) {
    return (
      <CouldntLoad
        title="Broadcast"
        subtitle="Write a message once for a chosen set of contacts, and send it by email."
        thing="broadcasts"
      />
    );
  }

  const now = new Date();
  return (
    <BroadcastsView
      broadcasts={live.broadcasts}
      contacts={live.contacts}
      contactsComplete={live.complete}
      optOuts={live.optOuts}
      emailKey={live.emailKey}
      testAddress={live.testAddress}
      actions={{ save: saveBroadcastAction, remove: deleteBroadcastAction }}
      keyActions={{ save: saveEmailSettingsAction, remove: removeEmailSettingsAction }}
      sendActions={{ send: sendBroadcastAction, test: sendTestAction, resume: resumeBroadcastAction }}
      retry={Object.fromEntries(live.broadcasts.map((broadcast) => [broadcast.id, retryState(broadcast, now)]))}
      emailDryRun={isEmailDryRun()}
    />
  );
}
