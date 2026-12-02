// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/broadcasts.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: copy only browser audience, CSV and display helpers; import the CRM contracts as types so server writes stay out of the client bundle.

import type { AudienceContact, AudienceStatus, BroadcastAudience, BroadcastStatus } from '@/lib/openkuasa/crm/broadcasts';
export type { AudienceContact, AudienceStatus, Broadcast, BroadcastAudience, BroadcastStatus, RetryState } from '@/lib/openkuasa/crm/broadcasts';

/**
 * Kasturi's broadcasts: a message written once for a chosen set of contacts.
 * Here a broadcast is the message and the rule for who it is for; the
 * recipients are worked out from the workspace's contacts each time. Nothing
 * in this file sends anything: that is `./broadcast-send`.
 */

/** The same limits as the table's check constraints. */
export const BROADCAST_NAME_MAX = 120;

export const BROADCAST_SUBJECT_MAX = 200;

export const BROADCAST_BODY_MAX = 10000;

/** The most recipients one broadcast can be sent to. Checked by the server at send time. */
export const BROADCAST_RECIPIENTS_MAX = 500;

/** How many contacts an audience is worked out over. */
export const AUDIENCE_CONTACTS_MAX = 5000;

/** The contact statuses an audience can be narrowed to. Archived contacts are never in one. */
export const AUDIENCE_STATUSES = ['lead', 'contacted', 'qualified', 'customer'] as const;

export const AUDIENCE_STATUS_LABELS: Record<AudienceStatus, string> = {
  lead: 'New leads',
  contacted: 'Contacted',
  qualified: 'Qualified',
  customer: 'Customers',
};

export const BROADCAST_STATUS_LABELS: Record<BroadcastStatus, string> = {
  draft: 'Draft',
  sending: 'Sending',
  sent: 'Sent',
};

/** The shape the Contacts page asks of an email. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** One line of text: runs of spaces and line breaks become one space. */
function oneLine(value: string) {
  return value.replace(/\s+/g, ' ').trim();
}

/** Tags as typed or ticked, with blanks and repeats (ignoring case) dropped. */
function uniqueTags(values: string[]): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const value of values) {
    const tag = oneLine(value);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
  }
  return tags;
}

/**
 * The contacts a broadcast is for, by name. Never an archived contact, never
 * one without a usable email, and never an address in `optedOut` (lower-case
 * addresses that have unsubscribed). When two contacts share an email, only
 * the first (in the order given) is kept, so nobody gets the message twice.
 */
export function audienceFor(
  contacts: AudienceContact[],
  audience: BroadcastAudience,
  optedOut: ReadonlySet<string> = new Set(),
): AudienceContact[] {
  const statuses = new Set<string>(audience.statuses);
  const tags = new Set(audience.tags.map((tag) => tag.toLowerCase()));
  const emails = new Set<string>();
  const recipients: AudienceContact[] = [];
  for (const contact of contacts) {
    const email = contact.email.trim().toLowerCase();
    if (contact.status === 'archived' || !EMAIL.test(email) || optedOut.has(email)) continue;
    if (statuses.size > 0 && !statuses.has(contact.status)) continue;
    if (tags.size > 0 && !contact.tags.some((tag) => tags.has(tag.toLowerCase()))) continue;
    if (emails.has(email)) continue;
    emails.add(email);
    recipients.push(contact);
  }
  return recipients.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** 'Customers, Qualified · tagged vip or wholesale', or 'All contacts'. */
export function audienceSummary(audience: BroadcastAudience): string {
  const who =
    audience.statuses.length > 0
      ? audience.statuses.map((status) => AUDIENCE_STATUS_LABELS[status]).join(', ')
      : 'All contacts';
  return audience.tags.length > 0 ? `${who} · tagged ${audience.tags.join(' or ')}` : who;
}

/** Every tag in use on a contact that could be in an audience, by name; the first spelling is kept. */
export function audienceTagOptions(contacts: AudienceContact[]): string[] {
  return uniqueTags(contacts.filter((contact) => contact.status !== 'archived').flatMap((contact) => contact.tags)).sort(
    (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }),
  );
}

/**
 * One CSV cell. A value that a spreadsheet would run as a formula is made
 * plain text first: names and companies come from public forms.
 */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** The recipients as a CSV file: name, email, company, status, tags. */
export function recipientsCsv(recipients: AudienceContact[]): string {
  const rows = recipients.map((contact) =>
    [contact.name, contact.email, contact.company, contact.status, contact.tags.join('; ')].map(cell).join(','),
  );
  return ['name,email,company,status,tags', ...rows].join('\r\n');
}
