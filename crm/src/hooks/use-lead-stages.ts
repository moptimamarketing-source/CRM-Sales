"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { findLeadPipeline } from "@/lib/leads/stages";
import {
  leadByContact,
  type ContactLead,
  type LeadDeal,
  type LeadStage,
} from "@/lib/inbox/sales-inbox";

/**
 * Lead stage per contact for the Inbox (Fasa 1: respond.io "Lifecycle"
 * in the inbox). Reads the same tables as the Lead Sales page:
 *
 *   lead  = a row in `deals` under the pipeline named "Lead Sales"
 *   stage = `pipeline_stages` of that pipeline
 *
 * Loaded once by the Inbox page and passed to the list and the contact
 * panel, so a stage changed in the panel shows on the list row at once.
 * When the account has no Lead Sales pipeline yet, `pipelineId` is null
 * and the Inbox simply shows no stage controls.
 */
export interface LeadStagesState {
  pipelineId: string | null;
  stages: LeadStage[];
  leads: ReadonlyMap<string, ContactLead>;
  /** Move the contact's lead to another stage. Resolves to true on success. */
  setStage: (contactId: string, stageId: string) => Promise<boolean>;
  /** Make the contact a lead at the first stage. Resolves to true on success. */
  createLead: (
    contact: { id: string; name?: string | null; phone: string },
    conversationId: string | null,
  ) => Promise<boolean>;
}

export function useLeadStages(): LeadStagesState {
  const supabase = useMemo(() => createClient(), []);
  const { user, accountId } = useAuth();
  const [pipelineId, setPipelineId] = useState<string | null>(null);
  const [stages, setStages] = useState<LeadStage[]>([]);
  const [deals, setDeals] = useState<LeadDeal[]>([]);

  const load = useCallback(async () => {
    const { data: pipelines, error } = await supabase
      .from("pipelines")
      .select("id,name")
      .order("created_at");
    if (error) {
      console.error("Failed to fetch pipelines:", error.message);
      return;
    }
    const pipeline = findLeadPipeline(pipelines ?? []);
    setPipelineId(pipeline?.id ?? null);
    if (!pipeline) {
      setStages([]);
      setDeals([]);
      return;
    }
    const [s, d] = await Promise.all([
      supabase
        .from("pipeline_stages")
        .select("id,name,color,position")
        .eq("pipeline_id", pipeline.id)
        .order("position"),
      supabase
        .from("deals")
        .select("id,contact_id,stage_id,created_at")
        .eq("pipeline_id", pipeline.id),
    ]);
    if (s.error || d.error) {
      console.error("Failed to fetch lead stages:", (s.error ?? d.error)?.message);
      return;
    }
    setStages((s.data ?? []) as LeadStage[]);
    setDeals((d.data ?? []) as LeadDeal[]);
  }, [supabase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const leads = useMemo(() => leadByContact(deals, stages), [deals, stages]);

  const setStage = useCallback(
    async (contactId: string, stageId: string) => {
      const lead = leads.get(contactId);
      if (!lead) return false;
      // Optimistic: the row and the panel move together.
      setDeals((prev) =>
        prev.map((d) => (d.id === lead.dealId ? { ...d, stage_id: stageId } : d)),
      );
      const { error } = await supabase
        .from("deals")
        .update({ stage_id: stageId })
        .eq("id", lead.dealId);
      if (error) {
        await load();
        return false;
      }
      return true;
    },
    [leads, load, supabase],
  );

  const createLead = useCallback(
    async (
      contact: { id: string; name?: string | null; phone: string },
      conversationId: string | null,
    ) => {
      const first = stages[0];
      if (!first || !pipelineId || !user || !accountId) return false;
      const { data, error } = await supabase
        .from("deals")
        .insert({
          user_id: user.id,
          account_id: accountId,
          pipeline_id: pipelineId,
          stage_id: first.id,
          contact_id: contact.id,
          conversation_id: conversationId,
          title: contact.name || contact.phone,
          value: 0,
          currency: "MYR",
        })
        .select("id,contact_id,stage_id,created_at")
        .single();
      if (error || !data) return false;
      setDeals((prev) => [data as LeadDeal, ...prev]);
      return true;
    },
    [accountId, pipelineId, stages, supabase, user],
  );

  return { pipelineId, stages, leads, setStage, createLead };
}
