// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/reach/supabase.ts (createSupabaseReachData: appointments, forms
// and form submissions) at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: reads ok_appointments / ok_forms /
// ok_form_submissions (migration 055) by account_id. Campaigns, leads,
// creatives and ad settings are Minda Flow's (ADR-002), so those methods
// answer empty here.
import type { SupabaseClient } from "@supabase/supabase-js";

import { FORM_SUBMISSION_COLUMNS, type FormSubmissionRow, SUBMISSIONS_SHOWN, mapFormSubmission } from "./form-submissions";
import { FORM_COLUMNS } from "./forms";
import type { Appointment, Form, FormSubmission, ReachData } from "./types";

const PAGE_SIZE = 1000;
const MAX_TIME_PAGES = 20;

export function createCrmReachData(client: SupabaseClient, accountId: string): ReachData & {
  listFormSubmissions(formId: string, limit?: number): Promise<FormSubmission[]>;
  listFormSubmissionTimes(sinceIso: string): Promise<string[]>;
} {
  async function rows<T>(table: string, columns: string, order: { col: string; asc: boolean }): Promise<T[]> {
    const { data, error } = await client
      .from(table)
      .select(columns)
      .eq("account_id", accountId)
      .order(order.col, { ascending: order.asc });
    if (error) throw error;
    return (data ?? []) as T[];
  }

  return {
    listCampaigns: async () => [],
    listLeads: async () => [],
    listCreatives: async () => [],
    getAdSettings: async () => null,
    listBroadcasts: async () => [],
    listAutomations: async () => [],
    listAppointments: () =>
      rows<Appointment>("ok_appointments", "id,contact_name,kind,scheduled_at,via,status,created_at", {
        col: "scheduled_at",
        asc: true,
      }),
    listForms: () => rows<Form>("ok_forms", FORM_COLUMNS, { col: "created_at", asc: false }),
    listFormSubmissions: async (formId, limit = SUBMISSIONS_SHOWN) => {
      const { data, error } = await client
        .from("ok_form_submissions")
        .select(FORM_SUBMISSION_COLUMNS)
        .eq("account_id", accountId)
        .eq("form_id", formId)
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return ((data ?? []) as unknown as FormSubmissionRow[]).map(mapFormSubmission);
    },
    listFormSubmissionTimes: async (sinceIso) => {
      const times: string[] = [];
      for (let page = 0; page < MAX_TIME_PAGES; page += 1) {
        const { data, error } = await client
          .from("ok_form_submissions")
          .select("created_at")
          .eq("account_id", accountId)
          .gte("created_at", sinceIso)
          .order("created_at", { ascending: false })
          .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
        if (error) throw error;
        const batch = (data ?? []) as { created_at: string }[];
        for (const row of batch) times.push(row.created_at);
        if (batch.length < PAGE_SIZE) break;
      }
      return times;
    },
  };
}
