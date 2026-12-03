// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/components/finance/receipt-form-card.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use scoped preview UI and CRM finance contracts; omit FX lookup; keep the source MYR document workflow and preview links.

'use client';

import { AllocationFormCard, type RecordPayment } from '@/components/openkuasa/finance/allocation-form-card';
import type { FinanceAccount } from '@/lib/openkuasa/finance/money';
import { PAYMENT_IN_KIND, type ReceivableInvoice, currencyListNotes } from '@/components/openkuasa/finance/receipt-form';

/**
 * Records a payment received from one customer, split across their open
 * invoices. It is posted at once: there is no scheduling. Used on Payments
 * In, and on Invoices from an invoice's Record payment choice (`preselect`).
 * The card itself is the one payments out use; the rules are in
 * src/lib/finance/receipt-form.ts.
 */
export function ReceiptFormCard({
  receivable,
  accounts,
  today,
  preselect,
  record,
  onClose,
}: {
  /** Every invoice that can still take a payment, from `receivableInvoices`. */
  receivable: ReceivableInvoice[];
  accounts: FinanceAccount[];
  /** The default payment date, YYYY-MM-DD. */
  today: string;
  /** Opened from an invoice row: that customer chosen and that invoice ticked. */
  preselect?: { customerId: string; invoiceId: string };
  record: RecordPayment;
  onClose: () => void;
}) {
  return (
    <AllocationFormCard
      kind={PAYMENT_IN_KIND}
      documents={receivable}
      accounts={accounts}
      today={today}
      preselect={preselect ? { partyId: preselect.customerId, documentId: preselect.invoiceId } : undefined}
      notes={(form) => currencyListNotes(form, receivable)}
      record={record}
      onClose={onClose}
    />
  );
}
