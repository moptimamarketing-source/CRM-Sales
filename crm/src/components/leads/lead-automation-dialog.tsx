"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DEFAULT_LEAD_AUTOMATION,
  MAX_COLD_DAYS,
  MAX_FOLLOW_UP_DAYS,
  leadAutomationFromRow,
  parseSweepResult,
  validateLeadAutomation,
  type LeadAutomationSettings,
} from "@/lib/leads/automation";

interface LeadAutomationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  supabase: SupabaseClient;
  accountId: string;
  userId: string | null;
  /** Called after a manual sweep changed something, so the list reloads. */
  onSwept?: () => void;
}

/**
 * Admin settings for the lead rules in migration 059 (respond.io-style
 * lifecycle automation): new chats and forms become leads, and silent
 * leads get a follow-up task and later move to the cold stage.
 * "Check now" runs the same sweep the scheduler runs, for this account.
 */
export function LeadAutomationDialog({
  open,
  onOpenChange,
  supabase,
  accountId,
  userId,
  onSwept,
}: LeadAutomationDialogProps) {
  const t = useTranslations("Leads.automation");
  const [settings, setSettings] = useState<LeadAutomationSettings>(DEFAULT_LEAD_AUTOMATION);
  const [followUp, setFollowUp] = useState(String(DEFAULT_LEAD_AUTOMATION.silent_follow_up_days));
  const [cold, setCold] = useState(String(DEFAULT_LEAD_AUTOMATION.silent_cold_days));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sweeping, setSweeping] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    supabase
      .from("crm_settings")
      .select("auto_create_leads, silent_follow_up_days, silent_cold_days")
      .eq("account_id", accountId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        const s = leadAutomationFromRow(data as Partial<LeadAutomationSettings> | null);
        setSettings(s);
        setFollowUp(String(s.silent_follow_up_days));
        setCold(String(s.silent_cold_days));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, supabase, accountId]);

  const draft = {
    silent_follow_up_days: followUp.trim() === "" ? NaN : Number(followUp),
    silent_cold_days: cold.trim() === "" ? NaN : Number(cold),
  };
  const problem = validateLeadAutomation(draft);

  async function save() {
    if (problem) return;
    setSaving(true);
    const { error } = await supabase.from("crm_settings").upsert({
      account_id: accountId,
      auto_create_leads: settings.auto_create_leads,
      ...draft,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    });
    setSaving(false);
    if (error) {
      toast.error(t("saveFailed"));
      return;
    }
    toast.success(t("saved"));
    onOpenChange(false);
  }

  async function sweepNow() {
    setSweeping(true);
    try {
      const res = await fetch("/api/leads/sweep", { method: "POST" });
      if (!res.ok) throw new Error(String(res.status));
      const r = parseSweepResult(await res.json());
      toast.success(
        t("sweepDone", {
          notified: r.follow_ups_notified,
          created: r.silent_follow_ups_created,
          cold: r.leads_moved_cold,
        }),
      );
      if (r.silent_follow_ups_created > 0 || r.leads_moved_cold > 0) onSwept?.();
    } catch {
      toast.error(t("sweepFailed"));
    } finally {
      setSweeping(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4" aria-busy={loading}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <Label htmlFor="lead-auto-create">{t("autoCreate")}</Label>
              <p className="mt-0.5 text-xs text-muted-foreground">{t("autoCreateHint")}</p>
            </div>
            <Switch
              id="lead-auto-create"
              checked={settings.auto_create_leads}
              disabled={loading}
              onCheckedChange={(v: boolean) => setSettings((s) => ({ ...s, auto_create_leads: v }))}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="lead-follow-up-days">{t("followUpDays")}</Label>
            <Input
              id="lead-follow-up-days"
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_FOLLOW_UP_DAYS}
              value={followUp}
              disabled={loading}
              onChange={(e) => setFollowUp(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t("followUpDaysHint")}</p>
          </div>

          <div className="space-y-1">
            <Label htmlFor="lead-cold-days">{t("coldDays")}</Label>
            <Input
              id="lead-cold-days"
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_COLD_DAYS}
              value={cold}
              disabled={loading}
              onChange={(e) => setCold(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t("coldDaysHint")}</p>
          </div>

          {problem ? (
            <p role="alert" className="text-sm text-destructive">
              {t(`error.${problem}`, { maxFollowUp: MAX_FOLLOW_UP_DAYS, maxCold: MAX_COLD_DAYS })}
            </p>
          ) : null}

          <p className="text-xs text-muted-foreground">{t("ownerHint")}</p>
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="outline" size="sm" onClick={sweepNow} disabled={sweeping || loading}>
            {t("sweepNow")}
          </Button>
          <Button size="sm" onClick={save} disabled={saving || loading || !!problem}>
            {t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
