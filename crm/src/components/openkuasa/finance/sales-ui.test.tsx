import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { buildBillings } from '@/lib/openkuasa/crm/billings';
import { contactsView, type FinanceContact } from '@/lib/openkuasa/finance/contacts';
import { type FinanceAccount, recordPaymentInInput } from '@/lib/openkuasa/finance/money';
import { invoicesView } from '@/lib/openkuasa/finance/sales-views';
import BillingsScreen from '@/screens/openkuasa/crm/billings';
import { ContactsView } from './contacts-view';
import { InvoiceFormCard } from './invoice-form-card';
import { InvoicesView } from './invoices-view';
import { QuotationFormCard } from './quotation-form-card';
import { ReceiptFormCard } from './receipt-form-card';
import { chooseCustomer, newReceiptForm, receiptFormError, receiptPayload, toggleInvoice, type ReceivableInvoice } from './receipt-form';

vi.mock('@/components/openkuasa/charts', () => ({
  AreaTrend: () => null, BarGroup: () => null, DonutStat: () => null, RadialGauge: () => null,
}));
vi.mock('@/components/openkuasa/ui/animated-icon', () => ({ AnimatedIcon: () => null }));
const customerId = '11111111-1111-4111-8111-111111111111';
const invoiceId = '22222222-2222-4222-8222-222222222222';
const bankId = '33333333-3333-4333-8333-333333333333';
const invoice2Id = '44444444-4444-4444-8444-444444444444';
const customer: FinanceContact = {
  id: customerId, name: 'Aina Trading', is_customer: true, is_supplier: false,
  active: true, email: null, phone: null, ssm_no: null, tin: null, payment_terms_days: 30, default_currency: null,
};
const account: FinanceAccount = { id: bankId, name: 'Main Bank', kind: 'bank', bank_name: null, currency: 'MYR' };
const receivable: ReceivableInvoice[] = [{
  id: invoiceId, invoice_no: 'INV-1', customer_id: customerId, customer_name: customer.name,
  due_date: '2026-11-16', overdue: false, balance: 100, held: 20, payable: 80,
  currency: 'MYR', fx_rate_text: '1.0000000000', balance_myr: 100,
}];
const save = vi.fn(async () => ({ ok: true as const, data: { id: invoiceId, invoice_no: 'INV-1', quotation_no: 'QUO-1' } }));
const actions = { save, saveAndPost: save };

describe('sales UI scope', () => {
  it('keeps the invoice and quotation editor in ringgit without FX or supply-date inputs', () => {
    for (const Component of [InvoiceFormCard, QuotationFormCard]) {
      const html = renderToStaticMarkup(<Component customers={[customer]} products={[]} today="2026-11-16" actions={actions} onClose={() => {}} />);
      expect(html).toContain('Lines');
      expect(html).toContain('Save draft');
      expect(html).toContain('RM');
      expect(html).not.toMatch(/Currency|Exchange rate|Date of supply|Bank Negara|e-Invois/);
    }
  });

  it('links the no-customer form state to Customers in the preview', () => {
    const html = renderToStaticMarkup(<InvoiceFormCard customers={[]} products={[]} today="2026-11-16" actions={actions} onClose={() => {}} />);
    expect(html).toContain('href="/preview/openkuasa/customers"');
    expect(html).not.toMatch(/Suppliers|href="\/finance\//);
  });

  it('omits supplier filters, supplier balances and e-Invoice from the lists', () => {
    const customers = renderToStaticMarkup(<ContactsView view={contactsView([customer], [], [])} />);
    expect(customers).toContain('Aina Trading');
    expect(customers).toContain('Receivable');
    expect(customers).not.toMatch(/Supplier|Payable|procurement/);
    const invoices = renderToStaticMarkup(<InvoicesView rows={[]} view={invoicesView([], [], '2026-11-16')} />);
    expect(invoices).toContain('No invoices yet.');
    expect(invoices).not.toMatch(/e-Invois|Rimba|Bendahara/);
  });

  it('shows live empty Billings and links invoice management inside the preview', () => {
    const html = renderToStaticMarkup(<BillingsScreen model={buildBillings([], new Date('2026-11-16T08:00:00Z'))} />);
    expect(html).toContain('No invoices posted yet');
    expect(html).toContain('href="/preview/openkuasa/invoices"');
    expect(html).not.toMatch(/Bendahara|Kasturi|Rimba/);
  });

  it('renders the source payment allocation card with the bank and ringgit amount', () => {
    const html = renderToStaticMarkup(<ReceiptFormCard receivable={receivable} accounts={[account]} today="2026-11-16"
      preselect={{ customerId, invoiceId }} record={save} onClose={() => {}} />);
    expect(html).toContain('INV-1');
    expect(html).toContain('value="80.00"');
    expect(html).toContain('Record payment');
    expect(html).not.toMatch(/Exchange rate|Bank Negara|Schedule for later/);
  });
});

describe('copied receipt form rules against the CRM contract', () => {
  it('allocates only the amount left after held payments and produces a valid MYR payload', () => {
    const form = newReceiptForm(receivable, [account], '2026-11-16', { customerId, invoiceId });
    expect(form.amounts).toEqual({ [invoiceId]: '80.00' });
    expect(receiptFormError(form, receivable)).toBeNull();
    const payload = receiptPayload(form);
    expect(recordPaymentInInput.safeParse(payload).success).toBe(true);
    expect(payload).toMatchObject({ account_id: bankId, allocations: [{ invoice_id: invoiceId, amount: 80 }] });
    expect(payload).not.toHaveProperty('fx_rate');
    expect(payload).not.toHaveProperty('amount_myr');
    expect(receiptFormError({ ...form, amounts: { [invoiceId]: '80.01' } }, receivable)).not.toBeNull();
  });

  it('can split one receipt across invoices but clears the split when the customer changes', () => {
    const second = { ...receivable[0], id: invoice2Id, invoice_no: 'INV-2', payable: 50 };
    const form = toggleInvoice(newReceiptForm(receivable, [account], '2026-11-16', { customerId, invoiceId }), second, true);
    expect(receiptPayload(form).allocations).toEqual([{ invoice_id: invoiceId, amount: 80 }, { invoice_id: invoice2Id, amount: 50 }]);
    expect(chooseCustomer(form, 'another-customer').amounts).toEqual({});
  });
});
