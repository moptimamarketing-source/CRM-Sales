// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/crm/contacts-page.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: gate access first; load CRM contacts and optional follow-ups, and wire the P5 server actions.

import ContactsScreen from '@/screens/openkuasa/reach/contacts';
import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';
import { requireOpenKuasaPreviewAccess } from '@/lib/openkuasa/crm/preview-access';
import { getCrmContact, listCrmContacts } from '@/lib/openkuasa/crm/contacts';
import { listOpenFollowUps } from '@/lib/openkuasa/crm/follow-ups';
import type {
  CrmContact,
  CrmContactsResult,
  CrmContactActions,
  CrmFollowUp,
} from '@/lib/openkuasa/crm/types';

import {
  saveContactAction,
  removeContactAction,
  addFollowUpAction,
  completeFollowUpAction,
  importContactsAction,
  contactNotesAction,
} from './actions';

const ACTIONS: CrmContactActions = {
  save: saveContactAction,
  remove: removeContactAction,
  addFollowUp: addFollowUpAction,
  completeFollowUp: completeFollowUpAction,
  importContacts: importContactsAction,
  notes: contactNotesAction,
};

export const dynamic = 'force-dynamic';

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireOpenKuasaPreviewAccess();
  const value = (await searchParams).open;
  const openId =
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value
    )
      ? value.toLowerCase()
      : null;

  let live: CrmContactsResult;
  let followUps: Record<string, CrmFollowUp[]> = {};
  let openContact: CrmContact | null = null;
  try {
    [live, followUps] = await Promise.all([
      listCrmContacts(ctx.supabase, ctx.accountId, 500),
      listOpenFollowUps(ctx.supabase, ctx.accountId, 500).catch(
        (error: unknown) => {
          const code =
            error && typeof error === 'object' && 'code' in error
              ? String(error.code)
              : 'unknown';
          console.error('[openkuasa/contacts] could not load follow-ups', code);
          return {};
        }
      ),
    ]);
    if (openId && !live.contacts.some((contact) => contact.id === openId)) {
      openContact = await getCrmContact(ctx.supabase, ctx.accountId, openId);
    }
  } catch {
    // Never substitute demo rows or leak contact data into logs on a failed read.
    return (
      <CouldntLoad
        title="Contacts"
        subtitle="All your leads and customers in one place."
        thing="contacts"
      />
    );
  }

  return (
    <ContactsScreen
      key={openId ?? 'contacts'}
      contacts={live.contacts}
      totalContacts={live.total}
      followUps={followUps}
      actions={ACTIONS}
      openId={openId}
      openContact={openContact}
    />
  );
}
