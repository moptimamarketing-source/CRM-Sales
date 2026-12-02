// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/finance/refunds.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use the guarded CRM account context and sales actions; omit sample data, AI notes, FX lookup and e-Invoice.

import type { FinanceWriteContext } from '@/lib/openkuasa/finance/result';
import {
  deleteRefundAction,
  markRefundPaidAction,
  recordRefundAction,
  voidRefundAction,
} from '@/app/(dashboard)/preview/openkuasa/sales/actions';
import { type RefundActions, RefundsView } from '@/components/openkuasa/finance/refunds-view';
import { listCreditNotes } from '@/lib/openkuasa/finance/credit-notes';
import { listInvoices } from '@/lib/openkuasa/finance/invoices';
import { listAccounts } from '@/lib/openkuasa/finance/money';
import { listRefunds } from '@/lib/openkuasa/finance/refunds';
import { refundsView } from '@/lib/openkuasa/finance/sales-followon-views';
import { todayUtc } from '@/lib/openkuasa/finance/view-helpers';

const ACTIONS: RefundActions = {
  record: recordRefundAction,
  markPaid: markRefundPaidAction,
  voidRefund: voidRefundAction,
  remove: deleteRefundAction,
};

export default async function RefundsScreen({ ctx }: { ctx: FinanceWriteContext }) {
  const canEdit = true;
  // The invoices feed the "In credit" card for everyone. The refund form also offers issued credit notes and
  // accounts; a viewer has no form, so neither is read for them.
  const [rows, invoices, creditNotes, accounts] = await Promise.all([
    listRefunds(ctx),
    listInvoices(ctx),
    canEdit ? listCreditNotes(ctx) : [],
    // Active bank and cash accounts; the pilot stores ringgit only.
    canEdit ? listAccounts(ctx) : [],
  ]);
  return (
    <RefundsView
      rows={rows}
      view={refundsView(rows, invoices, todayUtc())}
      writer={canEdit ? { actions: ACTIONS, invoices, creditNotes, accounts } : undefined}
    />
  );
}
