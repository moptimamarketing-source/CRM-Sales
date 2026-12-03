// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/finance/credit-notes.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use the guarded CRM account context and sales actions; omit sample data, AI notes, FX lookup and e-Invoice.

import type { FinanceWriteContext } from '@/lib/openkuasa/finance/result';
import {
  deleteCreditNoteAction,
  issueCreditNoteAction,
  recordRefundAction,
  saveAndIssueCreditNoteAction,
  saveCreditNoteAction,
  voidCreditNoteAction,
} from '@/app/(dashboard)/preview/openkuasa/sales/actions';
import { type CreditNoteActions, CreditNotesView } from '@/components/openkuasa/finance/credit-notes-view';
import { listCreditNotes } from '@/lib/openkuasa/finance/credit-notes';
import { listInvoices } from '@/lib/openkuasa/finance/invoices';
import { listAccounts } from '@/lib/openkuasa/finance/money';
import { listRefunds } from '@/lib/openkuasa/finance/refunds';
import { creditNotesView } from '@/lib/openkuasa/finance/sales-followon-views';
import { todayUtc } from '@/lib/openkuasa/finance/view-helpers';

const ACTIONS: CreditNoteActions = {
  save: saveCreditNoteAction,
  saveAndIssue: saveAndIssueCreditNoteAction,
  issue: issueCreditNoteAction,
  voidNote: voidCreditNoteAction,
  remove: deleteCreditNoteAction,
  recordRefund: recordRefundAction,
};

export default async function CreditNotesScreen({ ctx }: { ctx: FinanceWriteContext }) {
  const canEdit = true;
  // The credit note form offers posted invoices; the refund form, opened from a credit note's row, needs the
  // invoices' credit, the refunds that are pending and the accounts. A viewer has no form, so none is read for them.
  const [rows, invoices, refunds, accounts] = await Promise.all([
    listCreditNotes(ctx),
    canEdit ? listInvoices(ctx) : [],
    canEdit ? listRefunds(ctx) : [],
    // Active bank and cash accounts; the pilot stores ringgit only.
    canEdit ? listAccounts(ctx) : [],
  ]);
  return (
    <CreditNotesView
      rows={rows}
      view={creditNotesView(rows, todayUtc())}
      writer={canEdit ? { actions: ACTIONS, invoices, refunds, accounts } : undefined}
    />
  );
}
