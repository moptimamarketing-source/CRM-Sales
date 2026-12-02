// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/finance/customers-suppliers.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use the guarded CRM account context and sales actions; omit sample data, AI notes, FX lookup and e-Invoice; load customers only and omit supplier balances.

import type { FinanceWriteContext } from '@/lib/openkuasa/finance/result';
import {
  createContactAction,
  deleteContactAction,
  setContactActiveAction,
  updateContactAction,
} from '@/app/(dashboard)/preview/openkuasa/sales/actions';
import { type ContactActions, ContactsView } from '@/components/openkuasa/finance/contacts-view';
import {
  contactsView,
  listContacts,
  listInvoiceBalances,
} from '@/lib/openkuasa/finance/contacts';

const ACTIONS: ContactActions = {
  create: createContactAction,
  update: updateContactAction,
  setActive: setContactActiveAction,
  remove: deleteContactAction,
};

export default async function CustomersSuppliersScreen({ ctx }: { ctx: FinanceWriteContext }) {
  const [contacts, invoices] = await Promise.all([
    listContacts(ctx),
    listInvoiceBalances(ctx),
  ]);
  const canEdit = true;
  return <ContactsView view={contactsView(contacts.filter((c) => c.is_customer), [], invoices)} actions={canEdit ? ACTIONS : undefined} />;
}
