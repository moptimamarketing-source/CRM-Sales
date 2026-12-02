// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/finance/quotations.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use the guarded CRM account context and sales actions; omit sample data, AI notes, FX lookup and e-Invoice.

import type { FinanceWriteContext } from '@/lib/openkuasa/finance/result';
import {
  acceptQuotationAction,
  convertQuotationAction,
  declineQuotationAction,
  deleteQuotationAction,
  getQuotationAction,
  saveAndSendQuotationAction,
  saveQuotationAction,
  sendQuotationAction,
} from '@/app/(dashboard)/preview/openkuasa/sales/actions';
import { type QuotationActions, QuotationsView } from '@/components/openkuasa/finance/quotations-view';
import { listContacts } from '@/lib/openkuasa/finance/contacts';
import { listProducts } from '@/lib/openkuasa/finance/products';
import { listQuotations } from '@/lib/openkuasa/finance/quotations';
import { quotationsView } from '@/lib/openkuasa/finance/sales-followon-views';
import { todayUtc } from '@/lib/openkuasa/finance/view-helpers';

const ACTIONS: QuotationActions = {
  save: saveQuotationAction,
  saveAndPost: saveAndSendQuotationAction,
  send: sendQuotationAction,
  accept: acceptQuotationAction,
  decline: declineQuotationAction,
  remove: deleteQuotationAction,
  get: getQuotationAction,
  convert: convertQuotationAction,
};

export default async function QuotationsScreen({ ctx }: { ctx: FinanceWriteContext }) {
  const canEdit = true;
  // The form offers customers and products; a viewer has no form, so neither is read for them.
  const [rows, contacts, products] = await Promise.all([
    listQuotations(ctx),
    canEdit ? listContacts(ctx) : [],
    canEdit ? listProducts(ctx) : [],
  ]);
  return (
    <QuotationsView
      rows={rows}
      view={quotationsView(rows, todayUtc())}
      writer={
        canEdit
          ? {
              actions: ACTIONS,
              customers: contacts.filter((c) => c.is_customer && c.active),
              products: products.filter((p) => p.active),
            }
          : undefined
      }
    />
  );
}
