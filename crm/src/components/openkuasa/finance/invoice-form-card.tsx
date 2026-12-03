// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/components/finance/invoice-form-card.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use scoped preview UI and CRM finance contracts; omit FX lookup; keep the source MYR document workflow and preview links.

'use client';

import { DocumentFormCard } from '@/components/openkuasa/finance/document-form-card';
import type { FinanceContact } from '@/lib/openkuasa/finance/contacts';
import { withCurrentParty } from '@/lib/openkuasa/finance/document-form';
import { INVOICE_FORM_KIND, invoiceFormFromDetail, newInvoiceForm } from '@/lib/openkuasa/finance/invoice-form';
import type { InvoiceDetail, SaveAndPostInvoiceResult } from '@/lib/openkuasa/finance/invoices';
import type { FinanceProduct } from '@/lib/openkuasa/finance/products';
import type { FinResult } from '@/lib/openkuasa/finance/result';

export type InvoiceFormActions = {
  save: (input: unknown) => Promise<FinResult<{ id: string }>>;
  saveAndPost: (input: unknown) => Promise<SaveAndPostInvoiceResult>;
};

/**
 * A new invoice, or a draft being changed (`editing`). The card itself is the
 * one bills use; the rules are in src/lib/finance/invoice-form.ts.
 */
export function InvoiceFormCard({
  editing,
  customers,
  products,
  today,
  actions,
  onClose,
}: {
  /** The draft being changed, with its lines; absent for a new invoice. */
  editing?: InvoiceDetail;
  /** Active customers, by name. */
  customers: FinanceContact[];
  /** Active products and services. */
  products: FinanceProduct[];
  /** The default invoice date, YYYY-MM-DD. */
  today: string;
  actions: InvoiceFormActions;
  onClose: () => void;
}) {
  return (
    <DocumentFormCard
      kind={INVOICE_FORM_KIND}
      initial={() => (editing ? invoiceFormFromDetail(editing) : newInvoiceForm(today, 'new-0'))}
      // A customer archived since the draft was saved is still this invoice's customer.
      parties={withCurrentParty(customers, editing && { id: editing.customer_id, name: editing.customer_name })}
      products={products}
      actions={actions}
      onClose={onClose}
    />
  );
}
