"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { BarChart3, Check, MessageSquare, Plus, Search, Settings2, Zap } from "lucide-react";
import { toast } from "sonner";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useCan } from "@/hooks/use-can";
import { relativeTime } from "@/lib/time/relative";
import {
  DEFAULT_LEAD_STAGES,
  LEAD_PIPELINE_NAME,
  defaultLeadStageRows,
  findLeadPipeline,
} from "@/lib/leads/stages";
import {
  FOLLOW_UP_PRESET_DAYS,
  followUpDueAt,
  followUpState,
  nextOpenFollowUps,
  type FollowUpState,
} from "@/lib/leads/follow-up";
import { Input } from "@/components/ui/input";
import { LeadAutomationDialog } from "@/components/leads/lead-automation-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { PageSkeleton, CardGridSkeleton } from "../page-skeletons";

/**
 * Lead Sales — the Sales team's lead list.
 *
 * One row per lead: who the parent is, which stage the lead is at, who
 * owns it, and when the next follow-up is due. Built on tables that
 * already exist, so no new migration:
 *
 *   lead        = a row in `deals` under the pipeline named "Lead Sales"
 *   stage       = `pipeline_stages` of that pipeline (editable by admin
 *                 in Pipeline → Settings, so the list is not hard-coded)
 *   owner       = `deals.assigned_to` → profiles.id
 *   follow-up   = open rows in `contact_follow_ups` for the lead's contact
 *   last chat   = the contact's latest conversation (opens in Inbox)
 */

const ALL = "__all__";
const NO_OWNER = "__none__";

interface StageRow {
  id: string;
  name: string;
  color: string;
  position: number;
}

interface PersonRow {
  id: string;
  user_id: string;
  full_name: string | null;
  email: string | null;
}

interface LeadRow {
  id: string;
  title: string;
  stage_id: string;
  contact_id: string | null;
  conversation_id: string | null;
  assigned_to: string | null;
  created_at: string;
  contact: { id: string; name: string | null; phone: string } | null;
}

interface FollowUp {
  id: string;
  contact_id: string;
  due_at: string | null;
  completed_at: string | null;
  title: string;
}

interface ConversationRow {
  id: string;
  contact_id: string;
  last_message_text: string | null;
  last_message_at: string | null;
}

interface ContactOption {
  id: string;
  name: string | null;
  phone: string;
}

const FU_CLASS: Record<FollowUpState, string> = {
  overdue: "border-destructive/70 bg-destructive/10 text-destructive",
  today: "border-warning/70 bg-warning/10 text-warning",
  upcoming: "border-info/70 bg-info/10 text-info",
  none: "border-border bg-muted text-muted-foreground",
};

export default function LeadsPage() {
  const t = useTranslations("Leads");
  const tRel = useTranslations("RelativeTime");
  const locale = useLocale();
  const supabase = useMemo(() => createClient(), []);
  const { user, accountId } = useAuth();
  const canEditSettings = useCan("edit-settings");
  const canWrite = useCan("send-messages");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [pipelineId, setPipelineId] = useState<string | null>(null);
  const [stages, setStages] = useState<StageRow[]>([]);
  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [people, setPeople] = useState<PersonRow[]>([]);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [contacts, setContacts] = useState<ContactOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [automationOpen, setAutomationOpen] = useState(false);

  const [q, setQ] = useState("");
  const [stage, setStage] = useState<string>(ALL);
  const [owner, setOwner] = useState<string>(ALL);
  const [fu, setFu] = useState<string>(ALL);
  const [addContactId, setAddContactId] = useState("");

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const { data: pipelines, error } = await supabase
        .from("pipelines")
        .select("id,name")
        .order("created_at");
      if (error) throw error;
      const pipeline = findLeadPipeline(pipelines ?? []);
      setPipelineId(pipeline?.id ?? null);
      if (!pipeline) return;

      const [s, d, p, c] = await Promise.all([
        supabase
          .from("pipeline_stages")
          .select("id,name,color,position")
          .eq("pipeline_id", pipeline.id)
          .order("position"),
        supabase
          .from("deals")
          .select(
            "id,title,stage_id,contact_id,conversation_id,assigned_to,created_at,contact:contacts(id,name,phone)",
          )
          .eq("pipeline_id", pipeline.id)
          .order("created_at", { ascending: false }),
        supabase.from("profiles").select("id,user_id,full_name,email"),
        supabase.from("contacts").select("id,name,phone").order("name").limit(500),
      ]);
      if (s.error || d.error) throw s.error ?? d.error;

      const leadRows = (d.data ?? []) as unknown as LeadRow[];
      setStages((s.data ?? []) as StageRow[]);
      setLeads(leadRows);
      setPeople((p.data ?? []) as PersonRow[]);
      setContacts((c.data ?? []) as ContactOption[]);

      const contactIds = leadRows
        .map((l) => l.contact_id)
        .filter((id): id is string => !!id);
      if (contactIds.length === 0) {
        setFollowUps([]);
        setConversations([]);
        return;
      }
      const [f, conv] = await Promise.all([
        supabase
          .from("contact_follow_ups")
          .select("id,contact_id,due_at,completed_at,title")
          .in("contact_id", contactIds)
          .is("completed_at", null),
        supabase
          .from("conversations")
          .select("id,contact_id,last_message_text,last_message_at")
          .in("contact_id", contactIds)
          .order("last_message_at", { ascending: false }),
      ]);
      setFollowUps((f.data ?? []) as FollowUp[]);
      setConversations((conv.data ?? []) as ConversationRow[]);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  const nextFu = useMemo(() => nextOpenFollowUps(followUps), [followUps]);

  // Latest conversation per contact (rows already arrive newest first).
  const latestConv = useMemo(() => {
    const m = new Map<string, ConversationRow>();
    for (const c of conversations) if (!m.has(c.contact_id)) m.set(c.contact_id, c);
    return m;
  }, [conversations]);

  const personName = useCallback(
    (profileId: string | null) => {
      if (!profileId) return null;
      const p = people.find((x) => x.id === profileId);
      return p ? p.full_name || p.email || null : null;
    },
    [people],
  );

  const now = new Date();

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return leads.filter((l) => {
      if (stage !== ALL && l.stage_id !== stage) return false;
      if (owner === NO_OWNER && l.assigned_to) return false;
      if (owner !== ALL && owner !== NO_OWNER && l.assigned_to !== owner) return false;
      if (fu !== ALL) {
        const due = l.contact_id ? nextFu.get(l.contact_id)?.due_at : null;
        if (followUpState(due ?? null) !== fu) return false;
      }
      if (needle) {
        const hay = `${l.contact?.name ?? ""} ${l.contact?.phone ?? ""} ${l.title}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [leads, q, stage, owner, fu, nextFu]);

  const stageCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of leads) m.set(l.stage_id, (m.get(l.stage_id) ?? 0) + 1);
    return m;
  }, [leads]);

  const overdueCount = useMemo(
    () =>
      leads.filter(
        (l) =>
          l.contact_id &&
          followUpState(nextFu.get(l.contact_id)?.due_at ?? null) === "overdue",
      ).length,
    [leads, nextFu],
  );

  const leadContactIds = useMemo(
    () => new Set(leads.map((l) => l.contact_id).filter(Boolean)),
    [leads],
  );
  const addableContacts = contacts.filter((c) => !leadContactIds.has(c.id));

  // ---------------------------------------------------------------
  // Writes. Each one is a single row change; on failure the toast
  // says so and the list is reloaded from the database.
  // ---------------------------------------------------------------

  async function run(fn: () => PromiseLike<{ error: unknown }>, ok: string) {
    setBusy(true);
    const { error } = await fn();
    setBusy(false);
    if (error) {
      toast.error(t("saveFailed"));
    } else {
      toast.success(ok);
    }
    await load();
  }

  async function createPipeline() {
    if (!user || !accountId) return;
    setBusy(true);
    const { data, error } = await supabase
      .from("pipelines")
      .insert({ user_id: user.id, account_id: accountId, name: LEAD_PIPELINE_NAME })
      .select("id")
      .single();
    if (!error && data) {
      await supabase.from("pipeline_stages").insert(defaultLeadStageRows(data.id));
    }
    setBusy(false);
    if (error) toast.error(t("saveFailed"));
    await load();
  }

  function changeStage(lead: LeadRow, stageId: string) {
    return run(
      () => supabase.from("deals").update({ stage_id: stageId }).eq("id", lead.id),
      t("stageSaved"),
    );
  }

  function changeOwner(lead: LeadRow, profileId: string) {
    return run(
      () =>
        supabase
          .from("deals")
          .update({ assigned_to: profileId || null })
          .eq("id", lead.id),
      t("ownerSaved"),
    );
  }

  function setFollowUp(lead: LeadRow, days: number) {
    if (!lead.contact_id || !accountId) return;
    const ownerUserId =
      people.find((p) => p.id === lead.assigned_to)?.user_id ?? user?.id ?? null;
    return run(
      () =>
        supabase.from("contact_follow_ups").insert({
          account_id: accountId,
          contact_id: lead.contact_id,
          title: t("followUpTitle"),
          due_at: followUpDueAt(days),
          owner_user_id: ownerUserId,
          created_by: user?.id ?? null,
        }),
      t("followUpSaved"),
    );
  }

  function completeFollowUp(id: string) {
    return run(
      () =>
        supabase
          .from("contact_follow_ups")
          .update({ completed_at: new Date().toISOString() })
          .eq("id", id),
      t("followUpDone"),
    );
  }

  function addLead() {
    const contact = contacts.find((c) => c.id === addContactId);
    const first = stages[0];
    if (!contact || !first || !pipelineId || !user || !accountId) return;
    setAddContactId("");
    return run(
      () =>
        supabase.from("deals").insert({
          user_id: user.id,
          account_id: accountId,
          pipeline_id: pipelineId,
          stage_id: first.id,
          contact_id: contact.id,
          conversation_id: latestConv.get(contact.id)?.id ?? null,
          title: contact.name || contact.phone,
          value: 0,
          currency: "MYR",
        }),
      t("leadAdded"),
    );
  }

  function formatDue(iso: string) {
    return new Intl.DateTimeFormat(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  }

  if (loading) {
    return (
      <PageSkeleton label={t("title")}>
        <CardGridSkeleton count={6} />
      </PageSkeleton>
    );
  }

  const filtersActive = q.trim() !== "" || stage !== ALL || owner !== ALL || fu !== ALL;

  return (
    <div className="space-y-6 p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>
        </div>
        {pipelineId ? (
          <div className="flex flex-wrap gap-2">
            <Link href="/reports" className={buttonVariants({ variant: "outline", size: "sm" })}>
              <BarChart3 className="size-4" />
              {t("report")}
            </Link>
            {canEditSettings ? (
              <>
                <Button variant="outline" size="sm" onClick={() => setAutomationOpen(true)}>
                  <Zap className="size-4" />
                  {t("automation.open")}
                </Button>
                <Link href="/pipelines" className={buttonVariants({ variant: "outline", size: "sm" })}>
                  <Settings2 className="size-4" />
                  {t("editStages")}
                </Link>
              </>
            ) : null}
          </div>
        ) : null}
      </header>

      {canEditSettings && accountId ? (
        <LeadAutomationDialog
          open={automationOpen}
          onOpenChange={setAutomationOpen}
          supabase={supabase}
          accountId={accountId}
          userId={user?.id ?? null}
          onSwept={load}
        />
      ) : null}

      {loadError ? (
        <div className="rounded-lg border border-destructive/70 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {t("loadFailed")}
        </div>
      ) : null}

      {!pipelineId && !loadError ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <p className="text-sm font-medium text-foreground">{t("setupTitle")}</p>
          <p className="mx-auto mt-1 max-w-xl text-sm text-muted-foreground">
            {t("setupHint", { stages: DEFAULT_LEAD_STAGES.map((s) => s.name).join(" → ") })}
          </p>
          {canEditSettings ? (
            <Button className="mt-4" size="sm" onClick={createPipeline} disabled={busy}>
              {t("setupButton")}
            </Button>
          ) : (
            <p className="mt-3 text-xs text-muted-foreground">{t("setupAdminOnly")}</p>
          )}
        </div>
      ) : null}

      {pipelineId ? (
        <>
          {/* Stage tabs with counts: the funnel at a glance. */}
          <div className="flex flex-wrap gap-2">
            <StageTab
              active={stage === ALL}
              onClick={() => setStage(ALL)}
              label={t("allStages")}
              count={leads.length}
            />
            {stages.map((s) => (
              <StageTab
                key={s.id}
                active={stage === s.id}
                onClick={() => setStage(s.id)}
                label={s.name}
                color={s.color}
                count={stageCounts.get(s.id) ?? 0}
              />
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-56 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t("searchPlaceholder")}
                className="pl-8"
                aria-label={t("searchPlaceholder")}
              />
            </div>
            <PlainSelect
              label={t("filterOwner")}
              value={owner}
              onChange={setOwner}
              options={[
                { value: ALL, label: `${t("filterOwner")}: ${t("all")}` },
                { value: NO_OWNER, label: t("noOwner") },
                ...people.map((p) => ({ value: p.id, label: p.full_name || p.email || p.id })),
              ]}
            />
            <PlainSelect
              label={t("filterFollowUp")}
              value={fu}
              onChange={setFu}
              options={[
                { value: ALL, label: `${t("filterFollowUp")}: ${t("all")}` },
                { value: "overdue", label: t("fuOverdue") },
                { value: "today", label: t("fuToday") },
                { value: "upcoming", label: t("fuUpcoming") },
                { value: "none", label: t("fuNone") },
              ]}
            />
            {filtersActive ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setQ("");
                  setStage(ALL);
                  setOwner(ALL);
                  setFu(ALL);
                }}
              >
                {t("clearFilters")}
              </Button>
            ) : null}
          </div>

          {overdueCount > 0 ? (
            <button
              type="button"
              onClick={() => setFu("overdue")}
              className="w-full rounded-lg border border-destructive/70 bg-destructive/10 px-4 py-2 text-left text-sm text-destructive"
            >
              {t("overdueBanner", { count: overdueCount })}
            </button>
          ) : null}

          {canWrite ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-border p-3">
              <PlainSelect
                label={t("addLeadLabel")}
                value={addContactId}
                onChange={setAddContactId}
                options={[
                  { value: "", label: t("addLeadPick") },
                  ...addableContacts.map((c) => ({
                    value: c.id,
                    label: c.name ? `${c.name} (${c.phone})` : c.phone,
                  })),
                ]}
              />
              <Button size="sm" onClick={addLead} disabled={!addContactId || busy}>
                <Plus className="size-4" />
                {t("addLead")}
              </Button>
              <span className="text-xs text-muted-foreground">{t("addLeadHint")}</span>
            </div>
          ) : null}

          {filtered.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-10 text-center">
              <p className="text-sm font-medium text-foreground">
                {filtersActive ? t("emptyFiltered") : t("empty")}
              </p>
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {filtered.map((lead) => {
                const nf = lead.contact_id ? nextFu.get(lead.contact_id) : undefined;
                const state = followUpState(nf?.due_at ?? null, now);
                const conv =
                  (lead.conversation_id &&
                    conversations.find((c) => c.id === lead.conversation_id)) ||
                  (lead.contact_id ? latestConv.get(lead.contact_id) : undefined);
                const stageRow = stages.find((s) => s.id === lead.stage_id);
                const ownerName = personName(lead.assigned_to);
                return (
                  <li
                    key={lead.id}
                    className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground">
                          {lead.contact?.name || lead.title}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {lead.contact?.phone ?? t("noContact")}
                          {" · "}
                          {t("since", {
                            time: relativeTime(lead.created_at, tRel, { style: "full" }),
                          })}
                        </p>
                      </div>
                      {conv ? (
                        <Link
                          href={`/inbox?c=${conv.id}`}
                          className={buttonVariants({ variant: "ghost", size: "sm" })}
                        >
                          <MessageSquare className="size-4" />
                          {t("openChat")}
                        </Link>
                      ) : null}
                    </div>

                    {conv?.last_message_text ? (
                      <p className="line-clamp-2 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                        “{conv.last_message_text}”
                        {conv.last_message_at
                          ? ` · ${relativeTime(conv.last_message_at, tRel, { style: "terse" })}`
                          : ""}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        aria-hidden
                        className="size-2.5 rounded-full"
                        style={{ backgroundColor: stageRow?.color ?? "#6b7280" }}
                      />
                      <PlainSelect
                        label={t("stage")}
                        value={lead.stage_id}
                        disabled={!canWrite || busy}
                        onChange={(v) => changeStage(lead, v)}
                        options={stages.map((s) => ({ value: s.id, label: s.name }))}
                      />
                      <PlainSelect
                        label={t("owner")}
                        value={lead.assigned_to ?? ""}
                        disabled={!canWrite || busy}
                        onChange={(v) => changeOwner(lead, v)}
                        options={[
                          { value: "", label: t("noOwner") },
                          ...people.map((p) => ({
                            value: p.id,
                            label: p.full_name || p.email || p.id,
                          })),
                        ]}
                      />
                      {!ownerName ? (
                        <span className="text-warning">{t("needsOwner")}</span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 font-medium ${FU_CLASS[state]}`}
                      >
                        {nf?.due_at
                          ? t(
                              state === "overdue"
                                ? "fuLabelOverdue"
                                : state === "today"
                                  ? "fuLabelToday"
                                  : "fuLabelUpcoming",
                              { when: formatDue(nf.due_at) },
                            )
                          : t("fuLabelNone")}
                      </span>
                      {nf && canWrite ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => completeFollowUp(nf.id)}
                        >
                          <Check className="size-4" />
                          {t("markDone")}
                        </Button>
                      ) : null}
                      {canWrite && lead.contact_id ? (
                        <span className="flex items-center gap-1">
                          <span className="text-muted-foreground">{t("setFollowUp")}</span>
                          {FOLLOW_UP_PRESET_DAYS.map((d) => (
                            <Button
                              key={d}
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              onClick={() => setFollowUp(lead, d)}
                            >
                              {t("inDays", { days: d })}
                            </Button>
                          ))}
                        </span>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : null}
    </div>
  );
}

function StageTab({
  active,
  onClick,
  label,
  count,
  color,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
  color?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-foreground hover:bg-muted"
      }`}
    >
      {color ? (
        <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: color }} />
      ) : null}
      {label}
      <span className={active ? "opacity-80" : "text-muted-foreground"}>{count}</span>
    </button>
  );
}

function PlainSelect({
  label,
  value,
  onChange,
  options,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      className="h-8 max-w-64 rounded-lg border border-input bg-transparent px-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
