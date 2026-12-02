// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/finance/payments-in.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use the guarded CRM account context and sales actions; omit sample data, AI notes, FX lookup and e-Invoice.

import type { FinanceWriteContext } from '@/lib/openkuasa/finance/result';
import { recordPaymentInAction, voidPaymentInAction } from '@/app/(dashboard)/preview/openkuasa/sales/actions';
import { type PaymentInActions, PaymentsInView } from '@/components/openkuasa/finance/payments-in-view';
import { listInvoices } from '@/lib/openkuasa/finance/invoices';
import { listAccounts, listPaymentsIn } from '@/lib/openkuasa/finance/money';
import { paymentsInView } from '@/lib/openkuasa/finance/sales-views';
import { todayUtc } from '@/lib/openkuasa/finance/view-helpers';

const ACTIONS: PaymentInActions = {
  record: recordPaymentInAction,
  voidPayment: voidPaymentInAction,
};

export default async function PaymentsInScreen({ ctx }: { ctx: FinanceWriteContext }) {
  // Money in is posted the moment it is recorded, and the only other change here is voiding it: both need an
  // owner or admin, so nobody else has anything to do on this screen but read it.
  const canEdit = true;
  // The payment form offers open invoices and accounts; anyone without the form has neither read for them.
  const [rows, invoices, accounts] = await Promise.all([
    listPaymentsIn(ctx),
    canEdit ? listInvoices(ctx) : [],
    // Active bank and cash accounts; the pilot stores ringgit only.
    canEdit ? listAccounts(ctx) : [],
  ]);
  return (
    <PaymentsInView
      rows={rows}
      view={paymentsInView(rows, todayUtc())}
      writer={canEdit ? { actions: ACTIONS, invoices, accounts } : undefined}
    />
  );
}
