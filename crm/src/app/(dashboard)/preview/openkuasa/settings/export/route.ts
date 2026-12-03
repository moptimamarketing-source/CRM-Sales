// ============================================================
// GET /preview/openkuasa/settings/export — the account's contacts as CSV.
//
// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/app/api/crm/contacts/export/route.ts at
// 316dd985fb6f4c0f377722c09985c3df4ff35434, licensed under AGPL-3.0-only
// (see LICENSE and NOTICE). Modified for PTMO CRM on 2026-11-16: gated by
// requireOpenKuasaPreviewAccess (owner/admin, the same rule as OpenKuasa's
// role check), reads CRM contacts of the active account, and records no
// 'contacts_exported' event because CRM has no activity log table.
// ============================================================

import { requireOpenKuasaPreviewAccess } from "@/lib/openkuasa/crm/preview-access";
import { contactsCsv, listContactsForExport } from "@/lib/openkuasa/crm/settings";

export const dynamic = "force-dynamic";

function klDay(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(date);
}

function errorCode(error: unknown) {
  return error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "unknown";
}

export async function GET() {
  const ctx = await requireOpenKuasaPreviewAccess();

  let csv: string;
  let complete: boolean;
  try {
    const read = await listContactsForExport(ctx.supabase, ctx.accountId);
    csv = contactsCsv(read.contacts);
    complete = read.complete;
  } catch (error) {
    // The code only: a database message can quote a contact's details.
    console.error("[openkuasa/settings/export] could not read the contacts:", errorCode(error));
    return Response.json({ error: "The export is unavailable right now. Please try again." }, { status: 503 });
  }

  // The byte-order mark makes a spreadsheet read names with accents correctly.
  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="contacts-${klDay(new Date())}.csv"`,
      "Cache-Control": "no-store",
      "X-Export-Complete": String(complete),
    },
  });
}
