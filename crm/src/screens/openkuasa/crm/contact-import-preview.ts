// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/import.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: copy browser CSV/mapping helpers; match P5 phone, country, status and score validation without importing server code.

import type {
  ContactFields,
  ImportFieldKey,
  ImportMapping,
  ImportPlan,
} from '@/lib/openkuasa/crm/contact-writes';
import { normalizePhone } from '@/lib/whatsapp/phone-utils';

export type { ImportFieldKey, ImportMapping, ImportPlan };
export const IMPORT_LIMIT = 500;
export class CrmContactFormError extends Error {}

/** The contact fields a column can feed, in display order. */
export const IMPORT_FIELDS: {
  key: ImportFieldKey;
  label: string;
  required: boolean;
}[] = [
  { key: 'firstName', label: 'First name', required: true },
  { key: 'lastName', label: 'Last name', required: false },
  { key: 'email', label: 'Email', required: false },
  { key: 'phone', label: 'Phone', required: true },
  { key: 'company', label: 'Company', required: false },
  { key: 'country', label: 'Country', required: false },
  { key: 'status', label: 'Status', required: false },
  { key: 'leadScore', label: 'Lead score', required: false },
  { key: 'tags', label: 'Tags', required: false },
];

const DELIMITERS = [',', ';', '\t'];

/** The delimiter seen most on the first line, outside quotes; comma on a tie. */
function detectDelimiter(text: string) {
  const counts = new Map<string, number>(DELIMITERS.map((d) => [d, 0]));
  let inQuotes = false;
  for (const char of text) {
    if (char === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (char === '\n' || char === '\r')) break;
    else if (!inQuotes && counts.has(char))
      counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  let best = ',';
  for (const delimiter of DELIMITERS) {
    if ((counts.get(delimiter) ?? 0) > (counts.get(best) ?? 0))
      best = delimiter;
  }
  return best;
}

/** Splits CSV text into rows of cells. */
export function parseCsv(text: string): string[][] {
  const source = text.startsWith('﻿') ? text.slice(1) : text;
  const delimiter = detectDelimiter(source);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const endCell = () => {
    row.push(cell.trim());
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some((value) => value !== '')) rows.push(row);
    row = [];
  };

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inQuotes) {
      if (char !== '"') cell += char;
      else if (source[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else inQuotes = false;
    } else if (char === '"' && cell.trim() === '') {
      // A quote opens a quoted field only at the start of the cell.
      cell = '';
      inQuotes = true;
    } else if (char === delimiter) {
      endCell();
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      endRow();
    } else {
      cell += char;
    }
  }
  endRow();

  return rows;
}

/** Header spellings per field, lower-cased with spaces and punctuation removed. */
const HEADER_ALIASES: Record<ImportFieldKey, string[]> = {
  firstName: ['firstname', 'givenname', 'first'],
  lastName: ['lastname', 'surname', 'familyname', 'last'],
  email: ['email', 'emailaddress'],
  phone: [
    'phone',
    'phonenumber',
    'mobile',
    'mobilenumber',
    'tel',
    'telephone',
    'whatsapp',
  ],
  company: [
    'company',
    'companyname',
    'organisation',
    'organization',
    'business',
  ],
  country: ['country', 'countrycode'],
  status: ['status', 'stage'],
  leadScore: ['leadscore', 'score'],
  tags: ['tags', 'tag', 'labels'],
};

/** Headers that hold a whole name; used for the first name when nothing else matched. */
const FULL_NAME_HEADERS = ['name', 'fullname', 'contactname'];

function normalizeHeader(header: string) {
  return String(header ?? '')
    .toLowerCase()
    .replace(/[\s_.-]/g, '');
}

/** Best guess at which header feeds which field. */
export function guessMapping(headers: string[]): ImportMapping {
  const mapping: ImportMapping = {
    firstName: null,
    lastName: null,
    email: null,
    phone: null,
    company: null,
    country: null,
    status: null,
    leadScore: null,
    tags: null,
  };
  const names = headers.map(normalizeHeader);

  names.forEach((name, index) => {
    const field = IMPORT_FIELDS.find(({ key }) =>
      HEADER_ALIASES[key].includes(name)
    );
    if (field && mapping[field.key] === null) mapping[field.key] = index;
  });

  if (mapping.firstName === null) {
    const index = names.findIndex((name) => FULL_NAME_HEADERS.includes(name));
    if (index !== -1) mapping.firstName = index;
  }

  return mapping;
}

// CRM's validator is in a server-only module. Mirror its pure checks for the
// browser preview; the server validates the payload again before any write.
// The paired tests compare these plans with planContactImport to prevent drift.
const MAX_TAGS = 10;
const MAX_TAG_LENGTH = 30;

// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/contacts.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: adapt form validation to CRM's phone and blank country rules; restore status and score normalization.

function readString(formData: FormData, key: string) {
  return String(formData.get(key) ?? '').trim();
}

const STATUSES = new Set([
  'lead',
  'contacted',
  'qualified',
  'customer',
  'archived',
]);

const STATUS_ALIASES: Record<string, string> = {
  new: 'lead',
  new_lead: 'lead',
  new_leads: 'lead',
  leads: 'lead',
  customers: 'customer',
};

function normalizeStatus(value: string) {
  const status = value.trim().toLowerCase().replace(/\s+/g, '_');
  if (STATUSES.has(status)) return status;
  return STATUS_ALIASES[status] ?? 'lead';
}

function normalizeScore(value: string) {
  if (!value) return 0;
  const score = Number(value);
  if (!Number.isFinite(score)) return 0;
  return Math.min(100, Math.max(0, Math.round(score)));
}

/**
 * Copied from OpenKuasa. Tags are typed as one comma-separated line. Blank
 * entries and repeats (ignoring case) are dropped; the first spelling wins.
 */
export function parseTags(value: string): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const part of value.split(',')) {
    const tag = part.trim().replace(/\s+/g, ' ');
    if (!tag || seen.has(tag.toLowerCase())) continue;
    if (tag.length > MAX_TAG_LENGTH) {
      throw new CrmContactFormError(
        `Keep each tag to ${MAX_TAG_LENGTH} characters or fewer.`
      );
    }
    seen.add(tag.toLowerCase());
    tags.push(tag);
  }
  if (tags.length > MAX_TAGS) {
    throw new CrmContactFormError(`Use at most ${MAX_TAGS} tags per contact.`);
  }
  return tags;
}

/** Validates the add/edit form against CRM's rules. */
function parsePreviewFields(formData: FormData): ContactFields {
  const first = readString(formData, 'firstName');
  const last = readString(formData, 'lastName');
  const email = readString(formData, 'email').toLowerCase();
  const phone = readString(formData, 'phone');
  const company = readString(formData, 'company');
  const country = readString(formData, 'country').toUpperCase();

  if (!first) throw new CrmContactFormError('Enter a first name.');
  if (!phone) throw new CrmContactFormError('Enter a phone number.');
  if (phone.replace(/\D/g, '').length < 6)
    throw new CrmContactFormError('Enter a full phone number.');
  if (email && !/^\S+@\S+\.\S+$/.test(email))
    throw new CrmContactFormError('Enter a valid email.');
  if (country && !/^[A-Z]{2}$/.test(country)) {
    throw new CrmContactFormError('Use a two-letter country code, such as MY.');
  }
  const tags = parseTags(readString(formData, 'tags'));

  return {
    name: [first, last].filter(Boolean).join(' '),
    email: email || null,
    phone,
    company: company || null,
    tags,
    leadStatus: normalizeStatus(readString(formData, 'status')),
    leadScore: normalizeScore(readString(formData, 'leadScore')),
    country: country || null,
  };
}

function cell(row: string[], index: number | null) {
  return index === null ? '' : (row[index] ?? '').trim();
}

/** Validates a table (row 0 = headers) against a mapping. Pure. */
export function planImport(
  table: string[][],
  mapping: ImportMapping
): ImportPlan {
  if (mapping.firstName === null || mapping.phone === null) {
    throw new CrmContactFormError(
      'Choose the columns for first name and phone.'
    );
  }
  const plan: ImportPlan = { rows: [], skipped: [] };
  const seen = new Map<string, number>();

  for (let i = 1; i < table.length; i += 1) {
    const row = table[i] ?? [];
    const line = i + 1;
    if (row.every((c) => !c.trim())) continue;
    if (plan.rows.length >= IMPORT_LIMIT) {
      plan.skipped.push({
        line,
        reason: `Only the first ${IMPORT_LIMIT} contacts are imported at a time.`,
      });
      continue;
    }
    const form = new FormData();
    for (const key of [
      'firstName',
      'lastName',
      'email',
      'phone',
      'company',
      'country',
      'status',
      'leadScore',
      'tags',
    ] as const) {
      form.set(key, cell(row, mapping[key]));
    }
    let fields: ContactFields;
    try {
      fields = parsePreviewFields(form);
    } catch (error) {
      plan.skipped.push({
        line,
        reason:
          error instanceof CrmContactFormError
            ? error.message
            : 'Unreadable row.',
      });
      continue;
    }
    const key = normalizePhone(fields.phone);
    const first = seen.get(key);
    if (first !== undefined) {
      plan.skipped.push({
        line,
        reason: `Same phone number as line ${first}.`,
      });
      continue;
    }
    seen.set(key, line);
    plan.rows.push(fields);
  }
  return plan;
}
