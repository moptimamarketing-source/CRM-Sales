// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/components/finance/quotation-form-card.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use scoped preview UI and CRM finance contracts; omit FX lookup; keep the source MYR document workflow and preview links.

'use client';

import { DocumentFormCard } from '@/components/openkuasa/finance/document-form-card';
import type { FinanceContact } from '@/lib/openkuasa/finance/contacts';
import { withCurrentParty } from '@/lib/openkuasa/finance/document-form';
import type { FinanceProduct } from '@/lib/openkuasa/finance/products';
import { QUOTATION_FORM_KIND, newQuotationForm, quotationFormFromDetail } from '@/lib/openkuasa/finance/quotation-form';
import type { QuotationDetail, SaveAndSendQuotationResult } from '@/lib/openkuasa/finance/quotations';
import type { FinResult } from '@/lib/openkuasa/finance/result';

export type QuotationFormActions = {
  save: (input: unknown) => Promise<FinResult<{ id: string }>>;
  /** Saves the draft, then marks it as sent. The shared card calls its second button's action `saveAndPost`. */
  saveAndPost: (input: unknown) => Promise<SaveAndSendQuotationResult>;
};

/**
 * A new quotation, or a draft being changed (`editing`). The card itself is
 * the one bills and invoices use; the rules are in
 * src/lib/finance/quotation-form.ts.
 */
export function QuotationFormCard({
  editing,
  customers,
  products,
  today,
  actions,
  onClose,
}: {
  /** The draft being changed, with its lines; absent for a new quotation. */
  editing?: QuotationDetail;
  /** Active customers, by name. */
  customers: FinanceContact[];
  /** Active products and services. */
  products: FinanceProduct[];
  /** The default quotation date, YYYY-MM-DD. */
  today: string;
  actions: QuotationFormActions;
  onClose: () => void;
}) {
  return (
    <DocumentFormCard
      kind={QUOTATION_FORM_KIND}
      initial={() => (editing ? quotationFormFromDetail(editing) : newQuotationForm(today, 'new-0'))}
      // A customer archived since the draft was saved is still this quotation's customer.
      parties={withCurrentParty(customers, editing && { id: editing.customer_id, name: editing.customer_name })}
      products={products}
      actions={actions}
      onClose={onClose}
    />
  );
}
