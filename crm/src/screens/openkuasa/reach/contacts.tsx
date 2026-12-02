// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/reach/contacts.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: live CRM data only; live P5 lead scores and follow-ups with CRM write actions and original writer forms/import.

'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ScreenContainer } from '@/components/openkuasa/bento/bento';
import { PageHeader } from '@/components/openkuasa/bento/bento';
import {
  BentoGrid,
  BentoCard,
  BentoStat,
} from '@/components/openkuasa/bento/bento';
import { Button } from '@/components/openkuasa/ui/button';
import { Checkbox } from '@/components/openkuasa/ui/checkbox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/openkuasa/ui/table';
import {
  DEFAULT_FILTERS,
  filterContacts,
  filterOptions,
  type ContactFilters,
} from '@/lib/openkuasa/crm/contact-filters';
import type {
  CrmContact,
  CrmFollowUp,
  CrmContactActions,
} from '@/lib/openkuasa/crm/types';
import { useHiddenColumns } from '@/screens/openkuasa/crm/contact-columns';
import {
  ContactFormCard,
  ContactFollowUps,
  DeleteContactRow,
  ContactRowMenu,
  ContactTags,
} from '@/screens/openkuasa/crm/contact-parts';
import {
  AddContactButton,
  AddContactMenu,
  ColumnsMenu,
  ContactFilterPanel,
  ContactsToolbar,
} from '@/screens/openkuasa/crm/contact-toolbar';

import { ContactImportCard } from '@/screens/openkuasa/crm/contact-import';

type Contact = CrmContact;

function LeadScore({ value }: { value: number }) {
  const tone =
    value >= 75
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
      : value >= 40
        ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
        : 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400';
  return (
    <span
      className={cn(
        'grid size-7 shrink-0 place-items-center rounded-full border text-xs font-bold',
        tone
      )}
      title={`Lead score ${value}`}
    >
      {value}
    </span>
  );
}

function StatusPill({ status }: { status: string | null }) {
  if (!status) return <span className="text-muted-foreground text-sm">—</span>;
  return (
    <span className="bg-primary/10 text-primary inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium">
      {status}
    </span>
  );
}

/** `?contact=<id>` on the Contacts URL opens the page on that one contact. */
export const CONTACT_PARAM = 'contact';

/** Rows put on screen at a time; "Show more" adds another lot. */
const PAGE_SIZE = 50;

type ContactsScreenProps = {
  contacts: Contact[];
  totalContacts: number;
  followUps: Record<string, CrmFollowUp[]>;
  actions?: CrmContactActions;
  openContact?: Contact | null;
  openId?: string | null;
};

export default function ContactsScreen({
  contacts: rows,
  totalContacts: total,
  followUps,
  actions,
  openContact = null,
  openId = null,
}: ContactsScreenProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<Contact | null>(
    actions && openId
      ? (rows.find((c) => c.id === openId) ?? openContact)
      : null
  );
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [followUpFor, setFollowUpFor] = useState<string | null>(null);
  const followUpFieldRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [adding, setAdding] = useState(false);
  const firstFieldRef = useRef<HTMLInputElement>(null);

  // Filtering, search and the view all work on the contacts already loaded.
  const [filters, setFilterState] = useState<ContactFilters>(DEFAULT_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const { hidden, toggle: toggleColumn } = useHiddenColumns();
  const setFilters = (next: ContactFilters) => {
    setFilterState(next);
    setPageSize(PAGE_SIZE);
  };

  const options = useMemo(() => filterOptions(rows), [rows]);
  const filtered = useMemo(
    () => filterContacts(rows, followUps ?? {}, filters),
    [rows, followUps, filters]
  );
  // A link such as /crm/contacts?contact=<id> opens on that one contact,
  // whatever the view and filters are, so it works for an archived contact too.
  const pathname = usePathname();
  // Once read, the link's contact leaves the address, so a reload does not reopen the card.
  useEffect(() => {
    if (!openId || !pathname) return;
    const params = new URLSearchParams(window.location.search);
    params.delete('open');
    const rest = params.toString();
    window.history.replaceState(
      null,
      '',
      rest ? `${pathname}?${rest}` : pathname
    );
  }, [openId, pathname]);
  const openedId = useSearchParams().get(CONTACT_PARAM);
  const opened = openedId
    ? (rows.find((c) => c.id === openedId) ?? null)
    : null;
  const shown = openedId
    ? opened
      ? [opened]
      : []
    : filtered.slice(0, pageSize);
  // Fewer contacts than were loaded means a view, filter or search is narrowing the list.
  const narrowed = !openedId && filtered.length < rows.length;
  // Reserve the row menu column even while its trigger is hidden at rest.
  const columns = 3 + (7 - hidden.size);

  // A menu holds on to focus until it has closed, so the form is focused then.
  const focusFormOnClose = useRef<'contact' | 'followUp' | null>(null);
  const menuClosed = () => {
    if (!focusFormOnClose.current) return;
    const field =
      focusFormOnClose.current === 'followUp'
        ? followUpFieldRef.current
        : firstFieldRef.current;
    focusFormOnClose.current = null;
    field?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    field?.focus({ preventScroll: true });
  };
  const startAdd = () => {
    setAdding(true);
    setEditing(null);
    setDeletingId(null);
    setFollowUpFor(null);
    setImporting(false);
    focusFormOnClose.current = 'contact';
  };
  const closeForm = () => {
    setAdding(false);
    setEditing(null);
  };
  const startEdit = (contact: Contact) => {
    setEditing(contact);
    setDeletingId(null);
    setFollowUpFor(null);
    setImporting(false);
    focusFormOnClose.current = 'contact';
  };
  // Ticks only count for contacts that are on screen.
  const shownIds = new Set(shown.map((c) => c.id));
  const selectedShown = selected.filter((id) => shownIds.has(id));
  const allChecked = shown.length > 0 && selectedShown.length === shown.length;

  const toggleAll = () => setSelected(allChecked ? [] : shown.map((c) => c.id));
  const toggle = (id: string) =>
    setSelected((s) =>
      s.includes(id) ? s.filter((x) => x !== id) : [...s, id]
    );

  return (
    <ScreenContainer>
      <PageHeader
        className="mb-3"
        title="Contacts"
        subtitle="All your leads and customers in one place."
        actions={
          <>
            <ColumnsMenu hidden={hidden} onToggle={toggleColumn} />
            {actions ? (
              <AddContactMenu
                onAddOne={startAdd}
                onClosed={menuClosed}
                onImport={() => {
                  closeForm();
                  setImporting(true);
                }}
              />
            ) : (
              <AddContactButton />
            )}
          </>
        }
      />

      <BentoGrid>
        {actions && importing ? (
          <ContactImportCard
            action={actions.importContacts}
            onClose={() => setImporting(false)}
          />
        ) : null}
        {actions && (adding || editing) ? (
          <ContactFormCard
            // A fresh form for each contact, and for adding.
            key={editing?.id ?? 'new'}
            action={actions.save}
            editing={editing}
            loadNotes={actions.notes}
            // An edit is finished once saved. After adding, the cleared form
            // stays for the next contact until it is closed.
            onSaved={() => {
              if (editing) closeForm();
            }}
            onClose={closeForm}
            firstFieldRef={firstFieldRef}
          />
        ) : null}

        {/* KPI row */}
        <BentoCard tone="primary" className="col-span-1 md:col-span-3">
          <BentoStat
            label="Total contacts"
            value={total.toLocaleString()}
            onPrimary
          />
        </BentoCard>

        {/* Contacts table */}
        <BentoCard
          title="All contacts"
          subtitle="Most recent first"
          icon={Users}
          flush
          className="col-span-2 md:col-span-12"
        >
          <ContactsToolbar
            filters={filters}
            onChange={setFilters}
            tags={options.tags}
            filterOpen={filterOpen}
            onToggleFilter={() => setFilterOpen((open) => !open)}
          />
          {filterOpen ? (
            <ContactFilterPanel
              filters={filters}
              onChange={setFilters}
              pics={options.pics}
              countries={options.countries}
            />
          ) : null}
          <div className="mt-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead className="w-10">
                    <Checkbox
                      checked={allChecked}
                      onCheckedChange={toggleAll}
                      aria-label="Select all"
                    />
                  </TableHead>
                  <TableHead>Contact</TableHead>
                  {hidden.has('firstName') ? null : (
                    <TableHead>First name</TableHead>
                  )}
                  {hidden.has('lastName') ? null : (
                    <TableHead>Last name</TableHead>
                  )}
                  {hidden.has('phone') ? null : <TableHead>Phone</TableHead>}
                  {hidden.has('country') ? null : (
                    <TableHead>Country</TableHead>
                  )}
                  {hidden.has('status') ? null : <TableHead>Status</TableHead>}
                  {hidden.has('pic') ? null : <TableHead>PIC</TableHead>}
                  {hidden.has('lastInteraction') ? null : (
                    <TableHead>Last interaction</TableHead>
                  )}
                  <TableHead className="w-10">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {openedId ? (
                  <TableRow className="bg-primary/5 hover:bg-primary/5">
                    <TableCell colSpan={columns} className="text-sm">
                      <span role="status">
                        {opened
                          ? 'Showing the contact you opened.'
                          : 'That contact could not be found. It may have been deleted, or it is not among the most recent contacts loaded here.'}
                      </span>{' '}
                      <Link
                        href={pathname}
                        className="text-primary font-medium hover:underline"
                      >
                        Show all contacts
                      </Link>
                    </TableCell>
                  </TableRow>
                ) : null}
                {shown.map((c) =>
                  actions && deletingId === c.id ? (
                    <DeleteContactRow
                      key={c.id}
                      contact={c}
                      action={actions.remove}
                      colSpan={columns}
                      onClose={() => setDeletingId(null)}
                    />
                  ) : (
                    <TableRow
                      key={c.id}
                      className="group/contact"
                      data-state={
                        selected.includes(c.id) || editing?.id === c.id
                          ? 'selected'
                          : undefined
                      }
                    >
                      <TableCell>
                        <Checkbox
                          checked={selected.includes(c.id)}
                          onCheckedChange={() => toggle(c.id)}
                          aria-label={`Select ${c.email}`}
                        />
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <LeadScore value={c.score} />
                          <div className="min-w-0">
                            <p className="truncate font-medium">{c.email}</p>
                            <ContactTags tags={c.tags ?? []} />
                            <ContactFollowUps
                              contactId={c.id}
                              items={followUps[c.id] ?? []}
                              add={actions?.addFollowUp}
                              complete={actions?.completeFollowUp}
                              adding={followUpFor === c.id}
                              onAdd={() => setFollowUpFor(c.id)}
                              onClose={() => setFollowUpFor(null)}
                              firstFieldRef={followUpFieldRef}
                            />
                          </div>
                        </div>
                      </TableCell>
                      {hidden.has('firstName') ? null : (
                        <TableCell className="whitespace-nowrap">
                          {c.first}
                        </TableCell>
                      )}
                      {hidden.has('lastName') ? null : (
                        <TableCell className="whitespace-nowrap">
                          {c.last}
                        </TableCell>
                      )}
                      {hidden.has('phone') ? null : (
                        <TableCell className="whitespace-nowrap tabular-nums">
                          {c.phone}
                        </TableCell>
                      )}
                      {hidden.has('country') ? null : (
                        <TableCell>{c.country}</TableCell>
                      )}
                      {hidden.has('status') ? null : (
                        <TableCell>
                          <StatusPill status={c.status} />
                        </TableCell>
                      )}
                      {hidden.has('pic') ? null : (
                        <TableCell className="whitespace-nowrap">
                          {c.pic ?? '—'}
                        </TableCell>
                      )}
                      {hidden.has('lastInteraction') ? null : (
                        <TableCell className="text-muted-foreground whitespace-nowrap">
                          {c.lastInteraction ?? '—'}
                        </TableCell>
                      )}
                      <TableCell>
                        <ContactRowMenu
                          label={c.email || c.first}
                          dealHref="/pipelines"
                          onEdit={actions ? () => startEdit(c) : undefined}
                          onClosed={actions ? menuClosed : undefined}
                          onFollowUp={
                            actions
                              ? () => {
                                  setFollowUpFor(c.id);
                                  focusFormOnClose.current = 'followUp';
                                }
                              : undefined
                          }
                          onDelete={
                            actions
                              ? () => {
                                  setDeletingId(c.id);
                                  setEditing((e) =>
                                    e?.id === c.id ? null : e
                                  );
                                }
                              : undefined
                          }
                        />
                      </TableCell>
                    </TableRow>
                  )
                )}
                {shown.length === 0 && !openedId ? (
                  <TableRow>
                    <TableCell
                      colSpan={columns}
                      className="text-muted-foreground py-10 text-center"
                    >
                      {rows.length === 0
                        ? 'No contacts yet.'
                        : 'No contacts match. Try another view or clear the filters.'}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
          <div className="text-muted-foreground flex items-center justify-between border-t px-4 py-3 text-sm">
            <span>
              Showing {shown.length} of{' '}
              {(narrowed ? filtered.length : total).toLocaleString()} contacts
              {narrowed ? ` (${total.toLocaleString()} in total)` : ''}
              {total > rows.length
                ? `. Views and filters cover the ${rows.length} most recent.`
                : ''}
            </span>
            <span className="flex items-center gap-3">
              {selectedShown.length > 0 ? (
                <span>{selectedShown.length} selected</span>
              ) : null}
              {!openedId && filtered.length > shown.length ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPageSize((size) => size + PAGE_SIZE)}
                >
                  Show more
                </Button>
              ) : null}
            </span>
          </div>
        </BentoCard>
      </BentoGrid>
    </ScreenContainer>
  );
}
