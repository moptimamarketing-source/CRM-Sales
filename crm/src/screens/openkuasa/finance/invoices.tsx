// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/finance/invoices.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use the guarded CRM account context and sales actions; omit sample data, AI notes, FX lookup and e-Invoice.

import type { FinanceWriteContext } from '@/lib/openkuasa/finance/result';
import {
  deleteInvoiceAction,
  getInvoiceAction,
  postInvoiceAction,
  recordPaymentInAction,
  recordRefundAction,
  saveAndIssueCreditNoteAction,
  saveAndPostInvoiceAction,
  saveCreditNoteAction,
  saveInvoiceAction,
  voidInvoiceAction,
} from '@/app/(dashboard)/preview/openkuasa/sales/actions';
import { type InvoiceActions, InvoicesView, type InvoicesWriter } from '@/components/openkuasa/finance/invoices-view';
import { listContacts } from '@/lib/openkuasa/finance/contacts';
import { listCreditNotes } from '@/lib/openkuasa/finance/credit-notes';
import { listInvoices } from '@/lib/openkuasa/finance/invoices';
import { listAccounts, listPaymentsIn } from '@/lib/openkuasa/finance/money';
import { listProducts } from '@/lib/openkuasa/finance/products';
import { listRefunds } from '@/lib/openkuasa/finance/refunds';
import { invoicesView } from '@/lib/openkuasa/finance/sales-views';
import { todayUtc } from '@/lib/openkuasa/finance/view-helpers';

const ACTIONS: InvoiceActions = {
  save: saveInvoiceAction,
  saveAndPost: saveAndPostInvoiceAction,
  post: postInvoiceAction,
  voidInvoice: voidInvoiceAction,
  remove: deleteInvoiceAction,
  get: getInvoiceAction,
  recordPayment: recordPaymentInAction,
  creditNote: { save: saveCreditNoteAction, saveAndIssue: saveAndIssueCreditNoteAction },
  recordRefund: recordRefundAction,
};

/**
 * The credit notes and the refunds, which only decide whether a row offers "Refund" and feed its card.
 * Null when either cannot be read: the invoices themselves were read, so the page shows without that
 * choice. Empty lists would not do: the menu would offer a refund that no pending refund is counted against.
 * "Credit note" is decided from the invoice rows and stays.
 */
async function readFollowOn(ctx: Parameters<typeof listCreditNotes>[0]): Promise<InvoicesWriter['followOn']> {
  try {
    const [creditNotes, refunds] = await Promise.all([listCreditNotes(ctx), listRefunds(ctx)]);
    return { creditNotes, refunds };
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
    console.error('[openkuasa/invoices] follow-on read failed:', code);
    return null;
  }
}

export default async function InvoicesScreen({ ctx }: { ctx: FinanceWriteContext }) {
  const canEdit = true;
  // The payments feed "Received (MTD)" and the trend for everyone. The forms offer customers, products
  // and accounts, and a row offers a refund by what credit notes and pending refunds leave of a customer's
  // credit; a viewer has no form and no menu, so none of them is read for them. A failure of the last
  // read costs a writer the "Refund" choice it decides, not the page; any other failure is the page's.
  const [rows, payments, contacts, products, accounts, followOn] = await Promise.all([
    listInvoices(ctx),
    listPaymentsIn(ctx),
    canEdit ? listContacts(ctx) : [],
    canEdit ? listProducts(ctx) : [],
    // Active bank and cash accounts; the pilot stores ringgit only.
    canEdit ? listAccounts(ctx) : [],
    canEdit ? readFollowOn(ctx) : null,
  ]);
  return (
    <InvoicesView
      rows={rows}
      view={invoicesView(rows, payments, todayUtc())}
      writer={
        canEdit
          ? {
              actions: ACTIONS,
              customers: contacts.filter((c) => c.is_customer && c.active),
              products: products.filter((p) => p.active),
              accounts,
              payments,
              followOn,
            }
          : undefined
      }
    />
  );
}
