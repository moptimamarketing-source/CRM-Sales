import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';
import { buildBillings } from '@/lib/openkuasa/crm/billings';
import BillingsPage from './billings/page';
import ProductsPage from './products/page';
import CustomersPage from './customers/page';
import QuotationsPage from './quotations/page';
import InvoicesPage from './invoices/page';
import CreditNotesPage from './credit-notes/page';
import PaymentsInPage from './payments-in/page';
import RefundsPage from './refunds/page';
const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  loadCrmBillings: vi.fn(),
  listContacts: vi.fn(),
  listInvoiceBalances: vi.fn(),
  listProducts: vi.fn(),
  listInvoices: vi.fn(),
  listQuotations: vi.fn(),
  listCreditNotes: vi.fn(),
  listAccounts: vi.fn(),
  listPaymentsIn: vi.fn(),
  listRefunds: vi.fn(),
  createContactAction: vi.fn(),
  updateContactAction: vi.fn(),
  setContactActiveAction: vi.fn(),
  deleteContactAction: vi.fn(),
  createProductAction: vi.fn(),
  updateProductAction: vi.fn(),
  setProductActiveAction: vi.fn(),
  deleteProductAction: vi.fn(),
  saveInvoiceAction: vi.fn(),
  postInvoiceAction: vi.fn(),
  voidInvoiceAction: vi.fn(),
  deleteInvoiceAction: vi.fn(),
  setEInvoiceAction: vi.fn(),
  saveAndPostInvoiceAction: vi.fn(),
  getInvoiceAction: vi.fn(),
  saveQuotationAction: vi.fn(),
  sendQuotationAction: vi.fn(),
  acceptQuotationAction: vi.fn(),
  declineQuotationAction: vi.fn(),
  deleteQuotationAction: vi.fn(),
  convertQuotationAction: vi.fn(),
  saveAndSendQuotationAction: vi.fn(),
  getQuotationAction: vi.fn(),
  saveCreditNoteAction: vi.fn(),
  issueCreditNoteAction: vi.fn(),
  voidCreditNoteAction: vi.fn(),
  deleteCreditNoteAction: vi.fn(),
  saveAndIssueCreditNoteAction: vi.fn(),
  recordRefundAction: vi.fn(),
  markRefundPaidAction: vi.fn(),
  voidRefundAction: vi.fn(),
  deleteRefundAction: vi.fn(),
  recordPaymentInAction: vi.fn(),
  voidPaymentInAction: vi.fn(),
}));
vi.mock('@/lib/openkuasa/crm/preview-access', () => ({ requireOpenKuasaPreviewAccess: mocks.access }));
vi.mock('@/lib/openkuasa/finance/contacts', async (original) => ({
  ...(await original<typeof import('@/lib/openkuasa/finance/contacts')>()),
  listContacts: mocks.listContacts,
  listInvoiceBalances: mocks.listInvoiceBalances,
}));
vi.mock('@/lib/openkuasa/finance/products', async (original) => ({
  ...(await original<typeof import('@/lib/openkuasa/finance/products')>()),
  listProducts: mocks.listProducts,
}));
vi.mock('@/lib/openkuasa/finance/invoices', async (original) => ({
  ...(await original<typeof import('@/lib/openkuasa/finance/invoices')>()),
  listInvoices: mocks.listInvoices,
}));
vi.mock('@/lib/openkuasa/finance/quotations', async (original) => ({
  ...(await original<typeof import('@/lib/openkuasa/finance/quotations')>()),
  listQuotations: mocks.listQuotations,
}));
vi.mock('@/lib/openkuasa/finance/credit-notes', async (original) => ({
  ...(await original<typeof import('@/lib/openkuasa/finance/credit-notes')>()),
  listCreditNotes: mocks.listCreditNotes,
}));
vi.mock('@/lib/openkuasa/finance/money', async (original) => ({
  ...(await original<typeof import('@/lib/openkuasa/finance/money')>()),
  listAccounts: mocks.listAccounts,
  listPaymentsIn: mocks.listPaymentsIn,
}));
vi.mock('@/lib/openkuasa/finance/refunds', async (original) => ({
  ...(await original<typeof import('@/lib/openkuasa/finance/refunds')>()),
  listRefunds: mocks.listRefunds,
}));
vi.mock('@/lib/openkuasa/crm/billings', async (original) => ({
  ...(await original<typeof import('@/lib/openkuasa/crm/billings')>()),
  loadCrmBillings: mocks.loadCrmBillings,
}));
vi.mock('./sales/actions', () => ({
  createContactAction: mocks.createContactAction,
  updateContactAction: mocks.updateContactAction,
  setContactActiveAction: mocks.setContactActiveAction,
  deleteContactAction: mocks.deleteContactAction,
  createProductAction: mocks.createProductAction,
  updateProductAction: mocks.updateProductAction,
  setProductActiveAction: mocks.setProductActiveAction,
  deleteProductAction: mocks.deleteProductAction,
  saveInvoiceAction: mocks.saveInvoiceAction,
  postInvoiceAction: mocks.postInvoiceAction,
  voidInvoiceAction: mocks.voidInvoiceAction,
  deleteInvoiceAction: mocks.deleteInvoiceAction,
  setEInvoiceAction: mocks.setEInvoiceAction,
  saveAndPostInvoiceAction: mocks.saveAndPostInvoiceAction,
  getInvoiceAction: mocks.getInvoiceAction,
  saveQuotationAction: mocks.saveQuotationAction,
  sendQuotationAction: mocks.sendQuotationAction,
  acceptQuotationAction: mocks.acceptQuotationAction,
  declineQuotationAction: mocks.declineQuotationAction,
  deleteQuotationAction: mocks.deleteQuotationAction,
  convertQuotationAction: mocks.convertQuotationAction,
  saveAndSendQuotationAction: mocks.saveAndSendQuotationAction,
  getQuotationAction: mocks.getQuotationAction,
  saveCreditNoteAction: mocks.saveCreditNoteAction,
  issueCreditNoteAction: mocks.issueCreditNoteAction,
  voidCreditNoteAction: mocks.voidCreditNoteAction,
  deleteCreditNoteAction: mocks.deleteCreditNoteAction,
  saveAndIssueCreditNoteAction: mocks.saveAndIssueCreditNoteAction,
  recordRefundAction: mocks.recordRefundAction,
  markRefundPaidAction: mocks.markRefundPaidAction,
  voidRefundAction: mocks.voidRefundAction,
  deleteRefundAction: mocks.deleteRefundAction,
  recordPaymentInAction: mocks.recordPaymentInAction,
  voidPaymentInAction: mocks.voidPaymentInAction,
}));

const ctx = { supabase: {}, accountId: 'account' };
const readers = [mocks.loadCrmBillings, mocks.listContacts, mocks.listInvoiceBalances, mocks.listProducts, mocks.listInvoices, mocks.listQuotations, mocks.listCreditNotes, mocks.listAccounts, mocks.listPaymentsIn, mocks.listRefunds];
const routes = [
  { name: 'billings', run: BillingsPage, read: mocks.loadCrmBillings },
  { name: 'products', run: ProductsPage, read: mocks.listProducts },
  { name: 'customers', run: CustomersPage, read: mocks.listContacts },
  { name: 'quotations', run: QuotationsPage, read: mocks.listQuotations },
  { name: 'invoices', run: InvoicesPage, read: mocks.listInvoices },
  { name: 'credit-notes', run: CreditNotesPage, read: mocks.listCreditNotes },
  { name: 'payments-in', run: PaymentsInPage, read: mocks.listPaymentsIn },
  { name: 'refunds', run: RefundsPage, read: mocks.listRefunds },
];
const customer = { id: 'customer', name: 'Aina', is_customer: true, is_supplier: false, active: true, payment_terms_days: 30 };
const supplier = { ...customer, id: 'supplier', name: 'Supplier only', is_customer: false, is_supplier: true };
const archived = { ...customer, id: 'archived', active: false };

beforeEach(() => {
  mocks.access.mockResolvedValue(ctx);
  for (const read of readers) read.mockResolvedValue([]);
  mocks.loadCrmBillings.mockResolvedValue(buildBillings([], new Date('2026-11-16T08:00:00Z')));
});

describe('sales preview routes', () => {
  it.each(routes)('guards $name before any data read', async ({ run }) => {
    mocks.access.mockRejectedValueOnce(new Error('not found'));
    await expect(run()).rejects.toThrow('not found');
    for (const read of readers) expect(read).not.toHaveBeenCalled();
  });

  it.each(routes)('loads $name for the guarded account without sample fallback', async ({ run, name, read }) => {
    const page = await run();
    expect(page.type).not.toBe(CouldntLoad);
    expect(mocks.access.mock.invocationCallOrder[0]).toBeLessThan(read.mock.invocationCallOrder[0]);
    if (name === 'billings') {
      expect(read).toHaveBeenCalledWith(ctx.supabase, ctx.accountId, expect.any(Date));
    } else {
      expect(read).toHaveBeenCalledWith({ client: ctx.supabase, orgId: ctx.accountId });
    }
  });

  it.each(routes)('shows CouldntLoad when $name fails, logging only its code', async ({ run, read }) => {
    read.mockRejectedValueOnce({ code: '42501', message: 'private customer details' });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await run()).type).toBe(CouldntLoad);
      expect(log.mock.calls).toEqual([[expect.any(String), '42501']]);
    } finally { log.mockRestore(); }
  });

  it('loads customers only, including archived customers, without a supplier read', async () => {
    mocks.listContacts.mockResolvedValue([customer, supplier, archived]);
    const page = await CustomersPage();
    expect(page.props.view.rows.map((r: { id: string }) => r.id)).toEqual(['customer', 'archived']);
    expect(page.props.actions).toEqual({ create: mocks.createContactAction, update: mocks.updateContactAction,
      setActive: mocks.setContactActiveAction, remove: mocks.deleteContactAction });
  });

  it('passes the invoice writer active customers/products, bank/cash accounts and every sales action', async () => {
    const activeProduct = { id: 'active', active: true };
    const accounts = [{ id: 'bank', name: 'Main Bank', currency: 'MYR' }, { id: 'cash', name: 'Cash in hand', currency: 'MYR' }];
    mocks.listContacts.mockResolvedValue([customer, supplier, archived]);
    mocks.listProducts.mockResolvedValue([activeProduct, { id: 'old', active: false }]);
    mocks.listAccounts.mockResolvedValue(accounts);
    const page = await InvoicesPage();
    expect(page.props.writer).toEqual({
      customers: [customer], products: [activeProduct], accounts, payments: [], followOn: { creditNotes: [], refunds: [] },
      actions: { save: mocks.saveInvoiceAction, saveAndPost: mocks.saveAndPostInvoiceAction,
        post: mocks.postInvoiceAction, voidInvoice: mocks.voidInvoiceAction, remove: mocks.deleteInvoiceAction,
        get: mocks.getInvoiceAction, recordPayment: mocks.recordPaymentInAction, recordRefund: mocks.recordRefundAction,
        creditNote: { save: mocks.saveCreditNoteAction, saveAndIssue: mocks.saveAndIssueCreditNoteAction } },
    });
  });

  it('keeps invoices visible but removes refund choices if the follow-on read fails', async () => {
    mocks.listRefunds.mockRejectedValueOnce({ code: '42P01', message: 'private details' });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const page = await InvoicesPage();
      expect(page.type).not.toBe(CouldntLoad);
      expect(page.props.writer.followOn).toBeNull();
      expect(log.mock.calls).toEqual([['[openkuasa/invoices] follow-on read failed:', '42P01']]);
    } finally { log.mockRestore(); }
  });

  it('wires quotation conversion, credit issue, payment void and refund scheduling actions', async () => {
    const quotations = await QuotationsPage();
    expect(quotations.props.writer.actions).toEqual({ save: mocks.saveQuotationAction, saveAndPost: mocks.saveAndSendQuotationAction,
      send: mocks.sendQuotationAction, accept: mocks.acceptQuotationAction, decline: mocks.declineQuotationAction,
      remove: mocks.deleteQuotationAction, get: mocks.getQuotationAction, convert: mocks.convertQuotationAction });
    const credits = await CreditNotesPage();
    expect(credits.props.writer.actions).toEqual({ save: mocks.saveCreditNoteAction, saveAndIssue: mocks.saveAndIssueCreditNoteAction,
      issue: mocks.issueCreditNoteAction, voidNote: mocks.voidCreditNoteAction, remove: mocks.deleteCreditNoteAction, recordRefund: mocks.recordRefundAction });
    const payments = await PaymentsInPage();
    expect(payments.props.writer.actions).toEqual({ record: mocks.recordPaymentInAction, voidPayment: mocks.voidPaymentInAction });
    const refunds = await RefundsPage();
    expect(refunds.props.writer.actions).toEqual({ record: mocks.recordRefundAction, markPaid: mocks.markRefundPaidAction,
      voidRefund: mocks.voidRefundAction, remove: mocks.deleteRefundAction });
    const products = await ProductsPage();
    expect(products.props.actions).toEqual({ create: mocks.createProductAction, update: mocks.updateProductAction,
      setActive: mocks.setProductActiveAction, remove: mocks.deleteProductAction });
  });
});
