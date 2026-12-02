// Integration check for the copied sales documents (migrations 056, 057)
// against the isolated local stack: quotation -> invoice -> payment ->
// credit note -> refund, through OpenKuasa's own data functions, then the
// Billings figures. Skipped unless OKPILOT_SUPABASE_URL and
// OKPILOT_SUPABASE_ANON_KEY are set. Rows are left with a unique name.

import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { loadCrmBillings } from "../crm/billings";
import { createContact } from "./contacts";
import { issueCreditNote, saveCreditNote } from "./credit-notes";
import { postInvoice } from "./invoices";
import { recordPaymentIn } from "./money";
import { createProduct } from "./products";
import { acceptQuotation, convertQuotation, saveQuotation, sendQuotation } from "./quotations";
import { recordRefund } from "./refunds";

const URL = process.env.OKPILOT_SUPABASE_URL;
const ANON = process.env.OKPILOT_SUPABASE_ANON_KEY;
const STAMP = String(Date.now()).slice(-6);

async function signedIn(email: string) {
  const client = createClient(URL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password: process.env.OKPILOT_PASSWORD! });
  if (error || !data.user) throw new Error(`sign-in failed for ${email}`);
  const { data: profile } = await client.from("profiles").select("account_id").eq("user_id", data.user.id).single();
  return { client, orgId: profile!.account_id as string };
}

function ok<T>(result: { ok: true; data: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

describe.skipIf(!URL || !ANON || !process.env.OKPILOT_PASSWORD)("Sales documents against the local pilot stack", () => {
  it("runs quotation to refund and shows it on Billings", async () => {
    const ctx = await signedIn("admin@okpilot.test");
    const today = new Date().toISOString().slice(0, 10);
    const customer = ok(await createContact(ctx, { name: `Tadika Ujian ${STAMP}`, is_customer: true, is_supplier: false, email: "t@ujian.test" }));
    const product = ok(await createProduct(ctx, { name: `Pakej ${STAMP}`, type: "service", price: 3600 }));

    const quote = ok(
      await saveQuotation(ctx, {
        customer_id: customer.id,
        quote_date: today,
        valid_until: today,
        lines: [{ product_id: product.id, description: "Pakej setahun", quantity: 2, unit_price: 3600 }],
      }),
    );
    expect(ok(await sendQuotation(ctx, { id: quote.id })).quotation_no).toMatch(/^QT-/);
    ok(await acceptQuotation(ctx, { id: quote.id }));
    const converted = ok(await convertQuotation(ctx, { id: quote.id, invoice_date: today }));
    const posted = ok(await postInvoice(ctx, { id: converted.invoice_id }));
    expect(posted.invoice_no).toMatch(/^INV-/);

    const { data: bank } = await ctx.client.from("finance_accounts").select("id").eq("org_id", ctx.orgId).eq("kind", "bank").single();
    ok(
      await recordPaymentIn(ctx, {
        account_id: bank!.id,
        txn_date: today,
        method: "fpx",
        allocations: [{ invoice_id: converted.invoice_id, amount: 7200 }],
      }),
    );
    const note = ok(await saveCreditNote(ctx, { invoice_id: converted.invoice_id, credit_date: today, reason: "goodwill", amount: 200 }));
    expect(ok(await issueCreditNote(ctx, { id: note.id })).credit_note_no).toMatch(/^CN-/);
    ok(
      await recordRefund(ctx, {
        credit_note_id: note.id,
        account_id: bank!.id,
        txn_date: today,
        method: "fpx",
        reason: "other",
        amount: 200,
      }),
    );

    const { data: totals } = await ctx.client.from("finance_invoice_totals").select("total,paid,credited,refunded,balance,display_status").eq("id", converted.invoice_id).single();
    expect(totals).toMatchObject({ total: 7200, paid: 7200, credited: 200, refunded: 200, balance: 0, display_status: "paid" });

    const billings = await loadCrmBillings(ctx.client, ctx.orgId, new Date());
    expect(billings.total).toBeGreaterThanOrEqual(1);
    expect(billings.recent.some((row) => row.id === converted.invoice_id)).toBe(true);

    const other = await signedIn("other@okpilot.test");
    const { data: theirs } = await other.client.from("finance_invoices").select("id").eq("org_id", ctx.orgId);
    expect(theirs).toEqual([]);
  });
});
