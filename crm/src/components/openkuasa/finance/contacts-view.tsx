// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/components/finance/contacts-view.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use scoped preview UI and CRM finance contracts; show customers only; omit supplier roles, balances, columns, filters and panels, and the currency picker.

'use client';

import { type FormEvent, useId, useState } from 'react';
import { Archive, ArchiveRestore, Pencil, PieChart, Plus, Search, Trash2, Users } from 'lucide-react';
import { BentoCard, BentoGrid, BentoStat } from '@/components/openkuasa/bento/bento';
import { DonutStat, type Slice } from '@/components/openkuasa/charts';
import { ConfirmRow } from '@/components/openkuasa/finance/confirm-row';
import { RowMenu } from '@/components/openkuasa/finance/row-menu';
import { useFinanceAction } from '@/components/openkuasa/finance/use-finance-action';
import { PageHeader } from '@/components/openkuasa/bento/bento';
import { ScreenContainer } from '@/components/openkuasa/bento/bento';
import { NoMatchesRow } from '@/components/openkuasa/screen/table-filter';
import { Button } from '@/components/openkuasa/ui/button';
import { Input } from '@/components/openkuasa/ui/input';
import { Label } from '@/components/openkuasa/ui/label';
import { LiveDot } from '@/components/openkuasa/ui/live-dot';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/openkuasa/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/openkuasa/ui/table';
import {
  CONTACT_LIMIT,
  CONTACT_NAME_MAX,
  type ContactRow,
  type ContactsViewData,
  type FinanceContact,
} from '@/lib/openkuasa/finance/contacts';
import { rm, rmShort } from '@/lib/openkuasa/finance/format';
import type { FinResult } from '@/lib/openkuasa/finance/result';
import { cn } from '@/lib/utils';

export type ContactActions = {
  create: (input: unknown) => Promise<FinResult<FinanceContact>>;
  update: (input: unknown) => Promise<FinResult<FinanceContact>>;
  setActive: (input: unknown) => Promise<FinResult<FinanceContact>>;
  remove: (input: unknown) => Promise<FinResult<{ id: string }>>;
};


type Filter = 'active' | 'archived';

function matches(row: ContactRow, filter: Filter) {
  if (filter === 'archived') return !row.active;
  if (!row.active) return false;
  return true;
}

export function ContactsView({ view, actions }: { view: ContactsViewData; actions?: ContactActions }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('active');
  // One thing open at a time: the add card, the edit card, or a delete question.
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ContactRow | null>(null);
  const [deleting, setDeleting] = useState<ContactRow | null>(null);
  const rowAction = useFinanceAction();
  const deleteAction = useFinanceAction();

  const q = query.trim().toLowerCase();
  const rows = view.rows.filter(
    (c) =>
      matches(c, filter) &&
      `${c.name} ${c.email ?? ''} ${c.ssm_no ?? ''} ${c.tin ?? ''}`.toLowerCase().includes(q),
  );
  const columns = actions ? 7 : 6;
  const exposure: Slice[] = [
    { key: 'receivable', label: 'Receivable', value: view.stats.receivable, color: 'var(--chart-1)' },
  ];

  const openAdd = () => {
    setEditing(null);
    setDeleting(null);
    setAdding(true);
  };
  const openEdit = (contact: ContactRow) => {
    setAdding(false);
    setDeleting(null);
    setEditing(contact);
  };
  const openDelete = (contact: ContactRow) => {
    setAdding(false);
    setEditing(null);
    deleteAction.clear();
    setDeleting(contact);
  };

  return (
    <ScreenContainer className="pb-24 sm:pb-24">
      <PageHeader
        title="Customers"
        subtitle="Your contacts for billing."
        actions={
          actions ? (
            <Button size="sm" onClick={openAdd} aria-expanded={adding}>
              <Plus className="size-4" />
              Add Contact
            </Button>
          ) : undefined
        }
      />

      <BentoGrid>
        {actions && (adding || editing) ? (
          <ContactFormCard
            // A different contact gets a fresh form.
            key={editing?.id ?? 'new'}
            editing={editing}
            actions={actions}
            onClose={() => {
              setAdding(false);
              setEditing(null);
            }}
          />
        ) : null}

        <BentoCard tone="primary" className="col-span-1 md:col-span-3">
          <BentoStat label="Customers" value={String(view.stats.customers)} onPrimary />
        </BentoCard>
        <BentoCard className="col-span-1 md:col-span-3">
          <BentoStat label="Receivable" value={rmShort(view.stats.receivable)} delta="from invoices" deltaTone="flat" />
        </BentoCard>

        <BentoCard
          title="Open exposure"
          subtitle="Receivable"
          icon={PieChart}
          className="col-span-2 md:col-span-4"
        >
          <DonutStat
            data={exposure}
            height={240}
            centerValue={rmShort(view.stats.receivable)}
            centerLabel="open"
          />
        </BentoCard>

        <BentoCard
          title="All contacts"
          subtitle="Customers in this workspace"
          icon={Users}
          flush
          className="col-span-2 md:col-span-12"
        >
          <div className="flex flex-wrap items-center gap-2 px-4">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                aria-label="Search contacts by name, email, SSM or TIN"
                placeholder="Search contacts…"
                className="pl-8"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <Select value={filter} onValueChange={(v) => setFilter(v as Filter)}>
              <SelectTrigger className="w-44" aria-label="Show">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="active">All active</SelectItem>
                <SelectItem value="archived">Archived</SelectItem>
              </SelectContent>
            </Select>
            {rowAction.error ? (
              <p role="alert" className="text-sm text-destructive">
                {rowAction.error}
              </p>
            ) : null}
          </div>
          <div className="mt-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>SSM No.</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead className="text-right">Receivable</TableHead>
                  <TableHead>Status</TableHead>
                  {actions ? <TableHead className="w-10"><span className="sr-only">Actions</span></TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 &&
                  (view.rows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={columns} className="py-8 text-center text-muted-foreground">
                        No contacts yet.{actions ? ' Add your first customer.' : ''}
                      </TableCell>
                    </TableRow>
                  ) : (
                    <NoMatchesRow colSpan={columns} />
                  ))}
                {rows.map((c) =>
                  actions && deleting?.id === c.id ? (
                    <ConfirmRow
                      key={c.id}
                      colSpan={columns}
                      label={`Delete ${c.name}`}
                      confirmLabel="Delete contact"
                      pendingLabel="Deleting…"
                      pending={deleteAction.pending}
                      error={deleteAction.error}
                      onConfirm={() => deleteAction.run(() => actions.remove({ id: c.id }), () => setDeleting(null))}
                      onCancel={() => setDeleting(null)}
                    >
                      Delete <span className="font-medium">{c.name}</span>? This cannot be undone. A contact
                      that is on a sales document cannot be deleted; archive it instead.
                    </ConfirmRow>
                  ) : (
                    <TableRow key={c.id} className={cn(!c.active && 'opacity-60')}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                            {c.name.charAt(0).toUpperCase()}
                          </span>
                          <span className="whitespace-nowrap font-medium">{c.name}</span>
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">{c.email ?? '—'}</TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                        {c.ssm_no ?? '—'}
                      </TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">{c.phone ?? '—'}</TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {c.is_customer ? rm(c.receivable) : '—'}
                      </TableCell>
                      <TableCell>
                        <span className="flex items-center gap-2">
                          <LiveDot active={c.active} />
                          <span
                            className={cn(
                              'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium',
                              c.active ? 'bg-emerald-500/15 text-emerald-600' : 'bg-muted text-muted-foreground',
                            )}
                          >
                            {c.active ? 'Active' : 'Archived'}
                          </span>
                        </span>
                      </TableCell>
                      {actions ? (
                        <TableCell>
                          <RowMenu
                            label={c.name}
                            items={[
                              { label: 'Edit', icon: Pencil, opens: true, onSelect: () => openEdit(c) },
                              c.active
                                ? {
                                    label: 'Archive',
                                    icon: Archive,
                                    onSelect: () => rowAction.run(() => actions.setActive({ id: c.id, active: false })),
                                  }
                                : {
                                    label: 'Restore',
                                    icon: ArchiveRestore,
                                    onSelect: () => rowAction.run(() => actions.setActive({ id: c.id, active: true })),
                                  },
                              { label: 'Delete', icon: Trash2, destructive: true, opens: true, onSelect: () => openDelete(c) },
                            ]}
                          />
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ),
                )}
              </TableBody>
            </Table>
          </div>
          <div className="border-t px-4 py-3 text-sm text-muted-foreground">
            Showing {rows.length} of {view.rows.length} contacts
            {view.rows.length >= CONTACT_LIMIT ? ` (the first ${CONTACT_LIMIT} by name)` : ''}
          </div>
        </BentoCard>
      </BentoGrid>
    </ScreenContainer>
  );
}

function ContactFormCard({
  editing,
  actions,
  onClose,
}: {
  /** The contact being edited; null to add a new one. */
  editing: ContactRow | null;
  actions: ContactActions;
  onClose: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(editing?.name ?? '');
  const [email, setEmail] = useState(editing?.email ?? '');
  const [phone, setPhone] = useState(editing?.phone ?? '');
  const [ssm, setSsm] = useState(editing?.ssm_no ?? '');
  const [tin, setTin] = useState(editing?.tin ?? '');
  const [terms, setTerms] = useState(String(editing?.payment_terms_days ?? 30));
  const save = useFinanceAction();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    // Handled here rather than as a form action, so a refused form keeps what was typed.
    event.preventDefault();
    const days = Number(terms);
    if (terms.trim() === '' || !Number.isFinite(days)) {
      save.fail('Payment terms must be between 0 and 365 days.');
      return;
    }
    const fields = {
      name,
      is_customer: true,
      is_supplier: false,
      email,
      phone,
      ssm_no: ssm,
      tin,
      payment_terms_days: days,
      default_currency: null,
    };
    save.run(
      () => (editing ? actions.update({ id: editing.id, ...fields }) : actions.create(fields)),
      onClose,
    );
  };

  return (
    <BentoCard
      title={editing ? 'Edit contact' : 'Add contact'}
      subtitle={editing ? `Changing ${editing.name}` : 'A customer'}
      icon={editing ? Users : Plus}
      className="col-span-2 md:col-span-12"
    >
      <form onSubmit={submit} noValidate className="grid gap-3 md:grid-cols-12">
        <div className="space-y-1.5 md:col-span-5">
          <Label htmlFor={`${id}-name`}>Name</Label>
          <Input
            id={`${id}-name`}
            value={name}
            maxLength={CONTACT_NAME_MAX}
            placeholder="Lim Hardware Sdn Bhd"
            autoComplete="off"
            autoFocus
            data-finance-focus
            required
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="space-y-1.5 md:col-span-4">
          <Label htmlFor={`${id}-email`}>Email</Label>
          <Input
            id={`${id}-email`}
            type="email"
            value={email}
            placeholder="accounts@example.my"
            autoComplete="off"
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="space-y-1.5 md:col-span-3">
          <Label htmlFor={`${id}-phone`}>Phone</Label>
          <Input
            id={`${id}-phone`}
            type="tel"
            value={phone}
            placeholder="+60 12-345 6789"
            autoComplete="off"
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>
        <div className="space-y-1.5 md:col-span-3">
          <Label htmlFor={`${id}-ssm`}>SSM No.</Label>
          <Input id={`${id}-ssm`} value={ssm} placeholder="201901012345" autoComplete="off" onChange={(e) => setSsm(e.target.value)} />
        </div>
        <div className="space-y-1.5 md:col-span-3">
          <Label htmlFor={`${id}-tin`}>Tax number (TIN)</Label>
          <Input id={`${id}-tin`} value={tin} placeholder="C1234567890" autoComplete="off" onChange={(e) => setTin(e.target.value)} />
        </div>
        <div className="space-y-1.5 md:col-span-3">
          <Label htmlFor={`${id}-terms`}>Payment terms (days)</Label>
          <Input
            id={`${id}-terms`}
            type="number"
            inputMode="numeric"
            min={0}
            max={365}
            step={1}
            value={terms}
            onChange={(e) => setTerms(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3 md:col-span-12">
          <Button type="submit" size="sm" disabled={save.pending}>
            {save.pending ? 'Saving…' : editing ? 'Save changes' : 'Add contact'}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          {save.error ? (
            <p role="alert" className="text-sm text-destructive">
              {save.error}
            </p>
          ) : null}
        </div>
      </form>
    </BentoCard>
  );
}
