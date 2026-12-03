"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import type { Contact, Deal, ContactNote, Tag } from "@/types";
import {
  Phone,
  Mail,
  Copy,
  Check,
  User,
  Tag as TagIcon,
  DollarSign,
  StickyNote,
  Plus,
  Flag,
} from "lucide-react";
import { toast } from "sonner";
import type { LeadStagesState } from "@/hooks/use-lead-stages";
import {
  activeMentionQuery,
  findMentionedUserIds,
  mentionSuggestions,
  type MentionPerson,
} from "@/lib/inbox/sales-inbox";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { format } from "date-fns";
import { useTranslations } from "next-intl";

interface ContactSidebarProps {
  contact: Contact | null;
  /** The open thread, linked to a lead created from this panel. */
  conversationId?: string | null;
  /** Lead stage per contact; see useLeadStages. */
  leadStages?: LeadStagesState;
}

export function ContactSidebar({
  contact,
  conversationId = null,
  leadStages,
}: ContactSidebarProps) {
  const tSidebar = useTranslations("Inbox.sidebar");
  const [people, setPeople] = useState<MentionPerson[]>([]);
  const [stageBusy, setStageBusy] = useState(false);

  // Teammates for "@Name" in notes — the same profiles list the assign
  // dropdown uses (RLS keeps it to the active zone).
  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("profiles")
      .select("user_id, full_name")
      .order("full_name")
      .then(({ data }) => {
        if (!cancelled && data) setPeople(data as MentionPerson[]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const { accountId } = useAuth();
  const [copied, setCopied] = useState(false);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [notes, setNotes] = useState<ContactNote[]>([]);
  const [tags, setTags] = useState<(Tag & { contact_tag_id: string })[]>([]);
  const [newNote, setNewNote] = useState("");
  const [addingNote, setAddingNote] = useState(false);

  const fetchContactData = useCallback(async () => {
    if (!contact) return;

    const supabase = createClient();

    // Fetch deals, notes, and tags in parallel
    const [dealsRes, notesRes, tagsRes] = await Promise.all([
      supabase
        .from("deals")
        .select("*, stage:pipeline_stages(*)")
        .eq("contact_id", contact.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("contact_notes")
        .select("*")
        .eq("contact_id", contact.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("contact_tags")
        .select("id, tag_id, tags(*)")
        .eq("contact_id", contact.id),
    ]);

    if (dealsRes.data) setDeals(dealsRes.data);
    if (notesRes.data) setNotes(notesRes.data);
    if (tagsRes.data) {
      const mapped = tagsRes.data
        .filter((ct: Record<string, unknown>) => ct.tags)
        .map((ct: Record<string, unknown>) => ({
          ...(ct.tags as Tag),
          contact_tag_id: ct.id as string,
        }));
      setTags(mapped);
    }
  }, [contact]);

  // Load on contact change. setContactData/setTags run inside async
  // Supabase callbacks, not synchronously in the effect body.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchContactData();
  }, [fetchContactData]);

  const handleCopyPhone = useCallback(async () => {
    if (!contact?.phone) return;
    await navigator.clipboard.writeText(contact.phone);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    // Dep is the whole `contact` object (not `contact?.phone`) so the
    // React Compiler's inference agrees with the manual dep list —
    // fixes the `preserve-manual-memoization` lint error.
  }, [contact]);

  const handleAddNote = useCallback(async () => {
    if (!contact || !newNote.trim()) return;
    if (!accountId) return;
    setAddingNote(true);

    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;

    const text = newNote.trim();
    const mentioned = findMentionedUserIds(text, people).filter(
      (id) => id !== user?.id,
    );
    const { data, error } = await supabase
      .from("contact_notes")
      .insert({
        contact_id: contact.id,
        account_id: accountId,
        user_id: user?.id,
        note_text: text,
        mentioned_user_ids: mentioned,
      })
      .select()
      .single();

    if (!error && data) {
      setNotes((prev) => [data, ...prev]);
      setNewNote("");
      if (mentioned.length > 0) {
        toast.success(tSidebar("mentionSent", { count: mentioned.length }));
      }
    } else if (error) {
      toast.error(tSidebar("noteFailed"));
    }
    setAddingNote(false);
  }, [contact, newNote, accountId, people, tSidebar]);

  // "@partial" being typed at the end of the note → name suggestions.
  const mentionQuery = activeMentionQuery(newNote);
  const suggestions = useMemo(
    () =>
      mentionQuery === null ? [] : mentionSuggestions(mentionQuery, people),
    [mentionQuery, people],
  );
  const pickMention = useCallback(
    (person: MentionPerson) => {
      if (mentionQuery === null || !person.full_name) return;
      setNewNote(
        (prev) =>
          `${prev.slice(0, prev.length - mentionQuery.length)}${person.full_name} `,
      );
    },
    [mentionQuery],
  );

  const lead = contact ? leadStages?.leads.get(contact.id) : undefined;
  const hasLeadPipeline =
    !!leadStages?.pipelineId && leadStages.stages.length > 0;

  const handleStageChange = useCallback(
    async (stageId: string) => {
      if (!contact || !leadStages) return;
      setStageBusy(true);
      const ok = await leadStages.setStage(contact.id, stageId);
      setStageBusy(false);
      if (ok) toast.success(tSidebar("stageSaved"));
      else toast.error(tSidebar("stageFailed"));
    },
    [contact, leadStages, tSidebar],
  );

  const handleMakeLead = useCallback(async () => {
    if (!contact || !leadStages) return;
    setStageBusy(true);
    const ok = await leadStages.createLead(contact, conversationId);
    setStageBusy(false);
    if (ok) toast.success(tSidebar("leadCreated"));
    else toast.error(tSidebar("stageFailed"));
  }, [contact, conversationId, leadStages, tSidebar]);

  if (!contact) {
    // Says what THIS panel is missing, not what the thread pane already
    // says. Both used to render Inbox.messageThread.selectConversation,
    // so an empty inbox told the agent to pick a conversation twice on
    // one screen — once as the thread pane's full empty state, once as a
    // bare line over here.
    //
    // Blanking the panel instead would read as broken: it is desktop
    // only and only rendered when the agent has deliberately opened it,
    // so an empty box is a panel they asked for and did not get.
    return (
      <div className="flex h-full w-70 flex-col items-center justify-center gap-2 border-l border-border bg-card px-4 text-center">
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-muted">
          <User className="h-4 w-4 text-muted-foreground" />
        </div>
        <p className="text-sm text-muted-foreground">
          {tSidebar("noContact")}
        </p>
      </div>
    );
  }

  const displayName = contact.name || contact.phone;
  const initials = displayName.charAt(0).toUpperCase();

  return (
    <div className="flex h-full w-70 flex-col border-l border-border bg-card">
      <ScrollArea className="flex-1">
        <div className="p-4">
          {/* Contact Info */}
          <div className="flex flex-col items-center text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted text-lg font-semibold text-foreground">
              {contact.avatar_url ? (
                <img
                  src={contact.avatar_url}
                  alt={displayName}
                  className="h-16 w-16 rounded-full object-cover"
                />
              ) : (
                initials
              )}
            </div>
            <h3 className="mt-3 text-sm font-semibold text-foreground">
              {displayName}
            </h3>
            {contact.company && (
              <p className="text-xs text-muted-foreground">{contact.company}</p>
            )}
          </div>

          {/* Phone */}
          <div className="mt-4 space-y-2">
            <button
              onClick={handleCopyPhone}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted"
            >
              <Phone className="h-4 w-4 text-muted-foreground" />
              <span className="flex-1 text-left">{contact.phone}</span>
              {copied ? (
                <Check className="h-3 w-3 text-primary-readable" />
              ) : (
                <Copy className="h-3 w-3 text-muted-foreground" />
              )}
            </button>

            {contact.email && (
              <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground">
                <Mail className="h-4 w-4 text-muted-foreground" />
                <span className="truncate">{contact.email}</span>
              </div>
            )}
          </div>

          {/* Lead stage — respond.io's Lifecycle, changed right here
              instead of on the Lead Sales page. Hidden until the account
              has a Lead Sales pipeline. */}
          {hasLeadPipeline && leadStages && (
            <>
              <div className="my-4 border-t border-border" />
              <div>
                <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  <Flag className="h-3 w-3" />
                  {tSidebar("leadStage")}
                </div>
                <div className="mt-2 px-1">
                  {lead ? (
                    <select
                      value={lead.stage.id}
                      disabled={stageBusy}
                      onChange={(e) => handleStageChange(e.target.value)}
                      aria-label={tSidebar("leadStage")}
                      className="h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
                      style={{ color: lead.stage.color }}
                    >
                      {leadStages.stages.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full"
                      disabled={stageBusy}
                      onClick={handleMakeLead}
                    >
                      <Plus className="h-3 w-3" />
                      {tSidebar("makeLead")}
                    </Button>
                  )}
                </div>
              </div>
            </>
          )}

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Tags */}
          <div>
            <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <TagIcon className="h-3 w-3" />
              {tSidebar("tags")}
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {tags.length === 0 ? (
                <p className="px-1 text-xs text-muted-foreground">{tSidebar("noTags")}</p>
              ) : (
                tags.map((tag) => (
                  <span
                    key={tag.contact_tag_id}
                    className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: `${tag.color}20`,
                      color: tag.color,
                    }}
                  >
                    {tag.name}
                  </span>
                ))
              )}
            </div>
          </div>

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Active Deals */}
          <div>
            <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <DollarSign className="h-3 w-3" />
              {tSidebar("deals")}
            </div>
            <div className="mt-2 space-y-2">
              {deals.length === 0 ? (
                <p className="px-1 text-xs text-muted-foreground">{tSidebar("noDeals")}</p>
              ) : (
                deals.map((deal) => (
                  <div
                    key={deal.id}
                    className="rounded-lg bg-muted px-3 py-2"
                  >
                    <p className="text-sm font-medium text-foreground">
                      {deal.title}
                    </p>
                    <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                      <span>
                        {deal.currency ?? "$"}
                        {deal.value.toLocaleString()}
                      </span>
                      {deal.stage && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[10px]"
                          style={{
                            backgroundColor: `${deal.stage.color}20`,
                            color: deal.stage.color,
                          }}
                        >
                          {deal.stage.name}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Notes */}
          <div>
            <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <StickyNote className="h-3 w-3" />
              {tSidebar("notes")}
            </div>
            <div className="mt-2">
              <div className="relative flex gap-2">
                <textarea
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder={tSidebar("addNotePlaceholder")}
                  rows={2}
                  className="flex-1 resize-none rounded-lg border border-border bg-muted px-3 py-2 text-xs text-foreground placeholder-muted-foreground outline-none focus:border-primary/50"
                />
                <Button
                  size="sm"
                  className="h-auto bg-primary px-2 hover:bg-primary/90"
                  onClick={handleAddNote}
                  disabled={!newNote.trim() || addingNote}
                >
                  <Plus className="h-3 w-3" />
                </Button>
                {suggestions.length > 0 && (
                  <div
                    role="listbox"
                    aria-label={tSidebar("mentionHint")}
                    className="absolute left-0 top-full z-10 mt-1 w-full rounded-lg border border-border bg-popover py-1 shadow-md"
                  >
                    {suggestions.map((p) => (
                      <button
                        key={p.user_id}
                        type="button"
                        role="option"
                        aria-selected={false}
                        onClick={() => pickMention(p)}
                        className="block w-full px-3 py-1.5 text-left text-xs text-popover-foreground hover:bg-muted"
                      >
                        @{p.full_name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <p className="mt-1 px-1 text-[10px] text-muted-foreground">
                {tSidebar("mentionHint")}
              </p>

              <div className="mt-2 space-y-2">
                {notes.map((note) => (
                  <div
                    key={note.id}
                    className="rounded-lg bg-muted px-3 py-2"
                  >
                    <p className="whitespace-pre-wrap text-xs text-muted-foreground">
                      {note.note_text}
                    </p>
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      {format(new Date(note.created_at), "MMM d, yyyy HH:mm")}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </ScrollArea>
    </div>
  );
}
