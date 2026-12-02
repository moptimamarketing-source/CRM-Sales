"use server";

// ============================================================
// Server actions behind the copied OpenKuasa sales screens (Products,
// Customers, Quotations, Invoices, Credit Notes, Payments In, Refunds).
//
// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/app/(app)/finance/actions.ts (run, saveThenPost, documentInStatus,
// draftForEditing and the contact, product, invoice, quotation, credit
// note, refund and payment-in actions) at
// 316dd985fb6f4c0f377722c09985c3df4ff35434, licensed under AGPL-3.0-only
// (see LICENSE and NOTICE). Modified for PTMO CRM on 2026-11-16:
//   * access is requireOpenKuasaPreviewAccess (owner/admin), so every
//     preview user may sign off; the workspace is the CRM account;
//   * the paths refreshed are the preview routes;
//   * no supplier, bill, ledger, banking, cash receipt, FX or e-Invoice
//     submission actions (migration 056 has no ledger).
// ============================================================

import { revalidatePath } from "next/cache";
import type { ZodType } from "zod";

import { requireOpenKuasaPreviewAccess } from "@/lib/openkuasa/crm/preview-access";
import {
  createContact,
  createContactInput,
  deleteContact,
  deleteContactInput,
  setContactActive,
  setContactActiveInput,
  updateContact,
  updateContactInput,
} from "@/lib/openkuasa/finance/contacts";
import {
  type SaveAndIssueCreditNoteResult,
  creditNoteIdInput,
  deleteCreditNote,
  issueCreditNote,
  saveCreditNote,
  saveCreditNoteInput,
  voidCreditNote,
} from "@/lib/openkuasa/finance/credit-notes";
import {
  INVOICE_MESSAGES,
  type InvoiceDetail,
  type SaveAndPostInvoiceResult,
  deleteInvoice,
  getInvoice,
  invoiceIdInput,
  postInvoice,
  saveInvoice,
  saveInvoiceInput,
  setEInvoice,
  setEInvoiceInput,
  voidInvoice,
} from "@/lib/openkuasa/finance/invoices";
import { markPaymentPaidInput, paymentIdInput, recordPaymentIn, recordPaymentInInput, voidPaymentIn } from "@/lib/openkuasa/finance/money";
import {
  createProduct,
  createProductInput,
  deleteProduct,
  deleteProductInput,
  setProductActive,
  setProductActiveInput,
  updateProduct,
  updateProductInput,
} from "@/lib/openkuasa/finance/products";
import {
  QUOTATION_MESSAGES,
  type QuotationDetail,
  type SaveAndSendQuotationResult,
  acceptQuotation,
  convertQuotation,
  convertQuotationInput,
  declineQuotation,
  deleteQuotation,
  getQuotation,
  quotationIdInput,
  saveQuotation,
  saveQuotationInput,
  sendQuotation,
} from "@/lib/openkuasa/finance/quotations";
import { deleteRefund, markRefundPaid, recordRefund, recordRefundInput, voidRefund } from "@/lib/openkuasa/finance/refunds";
import type { FinResult, FinanceWriteContext } from "@/lib/openkuasa/finance/result";

const READ_FAILED = "That could not be loaded. Please try again.";

const BASE = "/preview/openkuasa";
const CONTACT_PATHS = [`${BASE}/customers`, `${BASE}/invoices`, `${BASE}/quotations`, `${BASE}/credit-notes`, `${BASE}/payments-in`, `${BASE}/refunds`];
const PRODUCT_PATHS = [`${BASE}/products`];
const SALES_PATHS = [`${BASE}/invoices`, `${BASE}/payments-in`, `${BASE}/customers`, `${BASE}/quotations`, `${BASE}/credit-notes`, `${BASE}/refunds`, `${BASE}/billings`];
const QUOTATION_PATHS = [`${BASE}/quotations`];
const CONVERT_PATHS = [`${BASE}/quotations`, `${BASE}/invoices`, `${BASE}/billings`];
const CREDIT_PATHS = [`${BASE}/invoices`, `${BASE}/payments-in`, `${BASE}/customers`, `${BASE}/credit-notes`, `${BASE}/refunds`, `${BASE}/billings`];
const CREDIT_NOTE_DRAFT_PATHS = [`${BASE}/credit-notes`];

async function writeCtx(): Promise<FinanceWriteContext> {
  const ctx = await requireOpenKuasaPreviewAccess();
  return { client: ctx.supabase, orgId: ctx.accountId } as FinanceWriteContext;
}

function refresh(paths: string[]) {
  for (const path of paths) revalidatePath(path);
}

function firstMessage(error: { issues: { message: string }[] }): string {
  return error.issues[0]?.message ?? "That input was not valid.";
}

/** Guard -> parse -> write -> refresh. Preview access is owner/admin, who may sign off. */
async function run<I, O>(
  paths: string[],
  schema: ZodType<I>,
  input: unknown,
  fn: (ctx: FinanceWriteContext, parsed: I) => Promise<FinResult<O>>,
): Promise<FinResult<O>> {
  const ctx = await writeCtx();
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstMessage(parsed.error) };
  const result = await fn(ctx, parsed.data);
  refresh(paths);
  return result;
}

/** Saves a draft, then posts it; when the post is refused the draft stays and its id comes back. */
async function saveThenPost<I, O>(
  paths: string[],
  schema: ZodType<I>,
  input: unknown,
  save: (ctx: FinanceWriteContext, parsed: I) => Promise<FinResult<{ id: string }>>,
  post: (ctx: FinanceWriteContext, saved: { id: string }) => Promise<FinResult<O>>,
): Promise<FinResult<O> & { draftId?: string }> {
  const ctx = await writeCtx();
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstMessage(parsed.error) };
  const saved = await save(ctx, parsed.data);
  if (!saved.ok) {
    refresh(paths);
    return saved;
  }
  const posted = await post(ctx, { id: saved.data.id });
  refresh(paths);
  return posted.ok ? posted : { ok: false, error: posted.error, draftId: saved.data.id };
}

/** One draft with its lines, for an Edit form. */
async function draftForEditing<D extends { display_status?: string; status?: string }>(
  paths: string[],
  schema: ZodType<{ id: string }>,
  input: unknown,
  get: (ctx: FinanceWriteContext, id: string) => Promise<D | null>,
  messages: { gone: string; locked: string },
  label: string,
): Promise<FinResult<D>> {
  const ctx = await writeCtx();
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: messages.gone };
  try {
    const document = await get(ctx, parsed.data.id);
    if (document && (document.display_status ?? document.status) === "draft") return { ok: true, data: document };
    refresh(paths);
    return { ok: false, error: document ? messages.locked : messages.gone };
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "unknown";
    console.error(`[openkuasa/sales] a draft ${label} could not be read:`, code);
    return { ok: false, error: READ_FAILED };
  }
}

/* ---- customers and products ------------------------------------------- */

export async function createContactAction(input: unknown) {
  return run(CONTACT_PATHS, createContactInput, input, createContact);
}
export async function updateContactAction(input: unknown) {
  return run(CONTACT_PATHS, updateContactInput, input, updateContact);
}
export async function setContactActiveAction(input: unknown) {
  return run(CONTACT_PATHS, setContactActiveInput, input, setContactActive);
}
export async function deleteContactAction(input: unknown) {
  return run(CONTACT_PATHS, deleteContactInput, input, deleteContact);
}
export async function createProductAction(input: unknown) {
  return run(PRODUCT_PATHS, createProductInput, input, createProduct);
}
export async function updateProductAction(input: unknown) {
  return run(PRODUCT_PATHS, updateProductInput, input, updateProduct);
}
export async function setProductActiveAction(input: unknown) {
  return run(PRODUCT_PATHS, setProductActiveInput, input, setProductActive);
}
export async function deleteProductAction(input: unknown) {
  return run(PRODUCT_PATHS, deleteProductInput, input, deleteProduct);
}

/* ---- invoices ---------------------------------------------------------- */

export async function saveInvoiceAction(input: unknown) {
  return run(SALES_PATHS, saveInvoiceInput, input, saveInvoice);
}
export async function postInvoiceAction(input: unknown) {
  return run(SALES_PATHS, invoiceIdInput, input, postInvoice);
}
export async function voidInvoiceAction(input: unknown) {
  return run(SALES_PATHS, invoiceIdInput, input, voidInvoice);
}
export async function deleteInvoiceAction(input: unknown) {
  return run(SALES_PATHS, invoiceIdInput, input, deleteInvoice);
}
export async function setEInvoiceAction(input: unknown) {
  return run(SALES_PATHS, setEInvoiceInput, input, setEInvoice);
}
export async function saveAndPostInvoiceAction(input: unknown): Promise<SaveAndPostInvoiceResult> {
  return saveThenPost(SALES_PATHS, saveInvoiceInput, input, saveInvoice, postInvoice);
}
export async function getInvoiceAction(input: unknown): Promise<FinResult<InvoiceDetail>> {
  return draftForEditing(SALES_PATHS, invoiceIdInput, input, getInvoice, INVOICE_MESSAGES, "invoice");
}

/* ---- quotations -------------------------------------------------------- */

export async function saveQuotationAction(input: unknown) {
  return run(QUOTATION_PATHS, saveQuotationInput, input, saveQuotation);
}
export async function sendQuotationAction(input: unknown) {
  return run(QUOTATION_PATHS, quotationIdInput, input, sendQuotation);
}
export async function acceptQuotationAction(input: unknown) {
  return run(QUOTATION_PATHS, quotationIdInput, input, acceptQuotation);
}
export async function declineQuotationAction(input: unknown) {
  return run(QUOTATION_PATHS, quotationIdInput, input, declineQuotation);
}
export async function deleteQuotationAction(input: unknown) {
  return run(QUOTATION_PATHS, quotationIdInput, input, deleteQuotation);
}
export async function convertQuotationAction(input: unknown) {
  return run(CONVERT_PATHS, convertQuotationInput, input, convertQuotation);
}
export async function saveAndSendQuotationAction(input: unknown): Promise<SaveAndSendQuotationResult> {
  return saveThenPost(QUOTATION_PATHS, saveQuotationInput, input, saveQuotation, sendQuotation);
}
export async function getQuotationAction(input: unknown): Promise<FinResult<QuotationDetail>> {
  return draftForEditing(QUOTATION_PATHS, quotationIdInput, input, getQuotation, QUOTATION_MESSAGES, "quotation");
}

/* ---- credit notes ------------------------------------------------------ */

export async function saveCreditNoteAction(input: unknown) {
  return run(CREDIT_NOTE_DRAFT_PATHS, saveCreditNoteInput, input, saveCreditNote);
}
export async function issueCreditNoteAction(input: unknown) {
  return run(CREDIT_PATHS, creditNoteIdInput, input, issueCreditNote);
}
export async function voidCreditNoteAction(input: unknown) {
  return run(CREDIT_PATHS, creditNoteIdInput, input, voidCreditNote);
}
export async function deleteCreditNoteAction(input: unknown) {
  return run(CREDIT_NOTE_DRAFT_PATHS, creditNoteIdInput, input, deleteCreditNote);
}
export async function saveAndIssueCreditNoteAction(input: unknown): Promise<SaveAndIssueCreditNoteResult> {
  return saveThenPost(CREDIT_PATHS, saveCreditNoteInput, input, saveCreditNote, issueCreditNote);
}

/* ---- refunds and payments in ------------------------------------------- */

export async function recordRefundAction(input: unknown) {
  return run(CREDIT_PATHS, recordRefundInput, input, recordRefund);
}
export async function markRefundPaidAction(input: unknown) {
  return run(CREDIT_PATHS, markPaymentPaidInput, input, markRefundPaid);
}
export async function voidRefundAction(input: unknown) {
  return run(CREDIT_PATHS, paymentIdInput, input, voidRefund);
}
export async function deleteRefundAction(input: unknown) {
  return run(CREDIT_PATHS, paymentIdInput, input, deleteRefund);
}
export async function recordPaymentInAction(input: unknown) {
  return run(SALES_PATHS, recordPaymentInInput, input, recordPaymentIn);
}
export async function voidPaymentInAction(input: unknown) {
  return run(SALES_PATHS, paymentIdInput, input, voidPaymentIn);
}
