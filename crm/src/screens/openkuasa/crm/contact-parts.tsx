// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/crm/contact-parts.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: restore editable lead fields and follow-up forms; keep CRM phone/email rules, blank country and no billing.

'use client';

import { type RefObject } from 'react';
import Link from 'next/link';
import {
  CalendarClock,
  Check,
  FileText,
  Handshake,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { BentoCard } from '@/components/openkuasa/bento/bento';
import { LoadedRecordNotes } from '@/components/openkuasa/crm/record-notes';
import { Button } from '@/components/openkuasa/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/openkuasa/ui/dropdown-menu';
import { Input } from '@/components/openkuasa/ui/input';
import { Label } from '@/components/openkuasa/ui/label';
import { TableCell, TableRow } from '@/components/openkuasa/ui/table';
import type {
  CrmContact,
  CrmFollowUp,
  CrmFormAction,
  CrmNotesLoader,
} from '@/lib/openkuasa/crm/types';
import { SELECT_CLASS, useCrmForm } from './crm-form';
import { cn } from '@/lib/utils';

/** The card above the table: adds a contact, or edits the one picked from a row. */
export function ContactFormCard({
  action,
  editing,
  loadNotes,
  onSaved,
  onClose,
  firstFieldRef,
}: {
  action: CrmFormAction;
  /** The contact being edited; null to add a new one. */
  editing: CrmContact | null;
  /** Reads the notes of the contact being edited when its card opens. Absent: no notes are shown. */
  loadNotes?: CrmNotesLoader;
  /** Called after a save has gone through. */
  onSaved: () => void;
  /** Cancel when editing, Close when adding. */
  onClose: () => void;
  firstFieldRef: RefObject<HTMLInputElement | null>;
}) {
  const { formAction, pending, error, values } = useCrmForm(action, onSaved);
  const v = values ?? editing?.form ?? {};
  return (
    <BentoCard
      title={editing ? 'Edit contact' : 'Add contact'}
      subtitle={
        editing
          ? `Changing ${editing.email || editing.first}`
          : 'Create a CRM contact for this workspace'
      }
      // The card's icon chip only draws icons from the animated set.
      icon={editing ? FileText : Plus}
      className="col-span-2 md:col-span-12"
    >
      <form action={formAction} className="grid gap-3 md:grid-cols-12">
        {editing ? (
          <input type="hidden" name="contactId" value={editing.id} />
        ) : null}
        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor="firstName">
            First name <span className="text-destructive">*</span>
          </Label>
          <Input
            ref={firstFieldRef}
            id="firstName"
            name="firstName"
            placeholder="Aisyah"
            defaultValue={v.firstName}
            required
          />
        </div>
        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor="lastName">Last name</Label>
          <Input
            id="lastName"
            name="lastName"
            placeholder="Rahim"
            defaultValue={v.lastName}
          />
        </div>
        <div className="space-y-1.5 md:col-span-3">
          <Label htmlFor="email">Email (optional)</Label>
          <Input
            id="email"
            name="email"
            type="email"
            placeholder="aisyah@example.com"
            defaultValue={v.email}
          />
        </div>
        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor="phone">
            Phone <span className="text-destructive">*</span>
          </Label>
          <Input
            required
            type="tel"
            id="phone"
            name="phone"
            placeholder="+60123456789"
            defaultValue={v.phone}
          />
        </div>
        <div className="space-y-1.5 md:col-span-3">
          <Label htmlFor="company">Company</Label>
          <Input
            id="company"
            name="company"
            placeholder="Rimba Ventures"
            defaultValue={v.company}
          />
        </div>
        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor="country">Country code</Label>
          <Input
            id="country"
            name="country"
            defaultValue={v.country ?? ''}
            maxLength={2}
            pattern="[A-Za-z]{2}"
            title="Two-letter country code, such as MY"
            className="uppercase"
          />
        </div>
        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor="status">Status</Label>
          <select
            id="status"
            name="status"
            defaultValue={v.status || 'lead'}
            className={SELECT_CLASS}
          >
            <option value="lead">New lead</option>
            <option value="contacted">Contacted</option>
            <option value="qualified">Qualified</option>
            <option value="customer">Customer</option>
            {/* Archiving is something you do to a contact you already have. */}
            {editing ? <option value="archived">Archived</option> : null}
          </select>
        </div>
        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor="leadScore">Lead score</Label>
          <Input
            id="leadScore"
            name="leadScore"
            type="number"
            min="0"
            max="100"
            defaultValue={v.leadScore || '0'}
          />
        </div>
        <div className="space-y-1.5 md:col-span-6">
          <Label htmlFor="tags">Tags</Label>
          <Input
            id="tags"
            name="tags"
            placeholder="vip, wholesale, penang"
            defaultValue={v.tags}
            aria-describedby="tags-hint"
          />
          <p id="tags-hint" className="sr-only">
            Separate tags with commas.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3 md:col-span-12">
          <Button type="submit" className="w-full md:w-auto" disabled={pending}>
            {editing ? (
              <Check className="size-4" />
            ) : (
              <Plus className="size-4" />
            )}
            {pending ? 'Saving…' : editing ? 'Save changes' : 'Save contact'}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={pending}
          >
            {editing ? 'Cancel' : 'Close'}
          </Button>
          {error ? (
            <p role="alert" className="text-destructive pb-2 text-sm">
              {error}
            </p>
          ) : null}
        </div>
      </form>
      {editing && loadNotes ? (
        <LoadedRecordNotes recordId={editing.id} load={loadNotes} />
      ) : null}
    </BentoCard>
  );
}

/** A contact's tags, shown under their email. */
export function ContactTags({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return (
    <ul className="mt-0.5 flex flex-wrap gap-1" aria-label="Tags">
      {tags.map((tag) => (
        <li
          key={tag}
          className="bg-muted text-muted-foreground rounded-full px-1.5 py-px text-[0.7rem] font-medium"
        >
          {tag}
        </li>
      ))}
    </ul>
  );
}

/** The "⋯" menu at the end of a contact's row. */
export function ContactRowMenu({
  label,
  dealHref,
  onEdit,
  onDelete,
  onFollowUp,
  onClosed,
}: {
  label: string;
  /** Where Create deal goes: the Deals page, its form open for this contact. */
  dealHref?: string;
  onEdit?: () => void;
  onDelete?: () => void;
  onFollowUp?: () => void;
  /** Called once the menu has gone, when focus is free to move. */
  onClosed?: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Actions for ${label}`}
        className="text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring grid size-8 place-items-center rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none md:opacity-0 md:group-focus-within/contact:opacity-100 md:group-hover/contact:opacity-100 md:data-[state=open]:opacity-100"
      >
        <MoreHorizontal className="size-4" />
      </DropdownMenuTrigger>
      {/* Focus goes to what the choice opened, not back to this button. */}
      <DropdownMenuContent
        align="end"
        className="w-36"
        onCloseAutoFocus={(event) => {
          if (onClosed) {
            event.preventDefault();
            onClosed();
          }
        }}
      >
        {dealHref ? (
          <DropdownMenuItem asChild>
            <Link href={dealHref}>
              <Handshake />
              Create deal
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem disabled>
          <FileText />
          Invoice link
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!onFollowUp} onSelect={onFollowUp}>
          <CalendarClock />
          Follow-up
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!onEdit} onSelect={onEdit}>
          <Pencil />
          Edit
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          disabled={!onDelete}
          onSelect={onDelete}
        >
          <Trash2 />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Replaces a contact's row while asking whether to really delete it. */
export function DeleteContactRow({
  contact,
  action,
  colSpan,
  onClose,
}: {
  contact: CrmContact;
  action: CrmFormAction;
  colSpan: number;
  onClose: () => void;
}) {
  const { formAction, pending, error } = useCrmForm(action, onClose);
  const name = contact.email || `${contact.first} ${contact.last}`.trim();

  return (
    <TableRow className="bg-destructive/5 hover:bg-destructive/5">
      <TableCell colSpan={colSpan}>
        <form
          action={formAction}
          className="flex flex-wrap items-center gap-3 py-1"
        >
          <input type="hidden" name="contactId" value={contact.id} />
          <p className="min-w-0 flex-1 text-sm">
            Delete <span className="font-medium">{name}</span>? This cannot be
            undone.
          </p>
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
          <Button
            type="submit"
            variant="destructive"
            size="sm"
            disabled={pending}
          >
            <Trash2 className="size-4" />
            {pending ? 'Deleting…' : 'Delete contact'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={pending}
          >
            Cancel
          </Button>
        </form>
      </TableCell>
    </TableRow>
  );
}

function FollowUpItem({
  item,
  complete,
}: {
  item: CrmFollowUp;
  complete?: CrmFormAction;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
      <span className="min-w-0 truncate">{item.title}</span>
      {item.due ? (
        <span
          className={cn(
            'text-muted-foreground',
            item.overdue && 'text-destructive font-medium'
          )}
        >
          {item.overdue ? `Overdue · ${item.due}` : item.due}
        </span>
      ) : null}
      {complete ? (
        <CompleteFollowUp id={item.id} title={item.title} action={complete} />
      ) : null}
    </li>
  );
}

function CompleteFollowUp({
  id,
  title,
  action,
}: {
  id: string;
  title: string;
  action: CrmFormAction;
}) {
  const { formAction, pending, error } = useCrmForm(action);
  return (
    <form action={formAction} className="inline-flex items-center gap-2">
      <input type="hidden" name="followUpId" value={id} />
      <button
        type="submit"
        disabled={pending}
        aria-label={`Mark "${title}" as done`}
        className="text-primary font-medium tracking-wide uppercase hover:underline disabled:opacity-50"
      >
        {pending ? 'Saving…' : 'Done'}
      </button>
      {error ? (
        <span role="alert" className="text-destructive">
          {error}
        </span>
      ) : null}
    </form>
  );
}

function AddFollowUpForm({
  contactId,
  action,
  onClose,
  firstFieldRef,
}: {
  contactId: string;
  action: CrmFormAction;
  onClose: () => void;
  firstFieldRef?: RefObject<HTMLInputElement | null>;
}) {
  const { formAction, pending, error, values } = useCrmForm(action, onClose);
  return (
    <form
      action={formAction}
      className="mt-1.5 flex flex-wrap items-center gap-2"
    >
      <input type="hidden" name="contactId" value={contactId} />
      <Input
        ref={firstFieldRef}
        name="title"
        aria-label="What to follow up on"
        placeholder="Call back about the quote"
        defaultValue={values?.title}
        maxLength={200}
        required
        autoFocus
        className="h-8 w-56"
      />
      <Input
        name="dueDate"
        type="date"
        aria-label="Due date"
        defaultValue={values?.dueDate}
        className="h-8 w-40"
      />
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? 'Saving…' : 'Save'}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onClose}
        disabled={pending}
      >
        Cancel
      </Button>
      {error ? (
        <p role="alert" className="text-destructive w-full text-xs">
          {error}
        </p>
      ) : null}
    </form>
  );
}

/** A contact's open follow-ups, with the form to add one, under their email. */
export function ContactFollowUps({
  contactId,
  items,
  add,
  complete,
  adding,
  onAdd,
  onClose,
  firstFieldRef,
}: {
  contactId: string;
  items: CrmFollowUp[];
  /** Absent for people who can only read. */
  add?: CrmFormAction;
  complete?: CrmFormAction;
  adding: boolean;
  onAdd: () => void;
  onClose: () => void;
  firstFieldRef?: RefObject<HTMLInputElement | null>;
}) {
  return (
    <>
      {items.length > 0 ? (
        <ul className="mt-0.5 space-y-0.5">
          {items.map((item) => (
            <FollowUpItem key={item.id} item={item} complete={complete} />
          ))}
        </ul>
      ) : null}
      {add ? (
        adding ? (
          <AddFollowUpForm
            contactId={contactId}
            action={add}
            onClose={onClose}
            firstFieldRef={firstFieldRef}
          />
        ) : (
          <button
            type="button"
            onClick={onAdd}
            className="text-primary text-xs font-medium tracking-wide uppercase hover:underline"
          >
            + Add follow-up
          </button>
        )
      ) : null}
    </>
  );
}
