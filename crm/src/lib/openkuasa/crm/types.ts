// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa) at
// 316dd985fb6f4c0f377722c09985c3df4ff35434:
//   src/lib/crm/contacts.ts   -> CrmContact, CrmContactsResult
//   src/lib/crm/follow-ups.ts -> CrmFollowUp
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: types only, gathered into one module
// so the copied Contacts screen and the CRM data layer share one contract.

export type CrmContact = {
  id: string;
  email: string;
  company: string;
  first: string;
  last: string;
  phone: string;
  country: string;
  status: string | null;
  score: number;
  pic: string | null;
  lastInteraction: string | null;
  /** Free-form labels. Absent on sample rows. */
  tags?: string[];
  /** Raw values keyed by the form's field names, for prefilling the edit form. */
  form?: Record<string, string>;
};

export type CrmContactsResult = {
  contacts: CrmContact[];
  total: number;
};

// ---- Write contract (P4). Copied from OpenKuasa src/lib/crm/form-state.ts
// and src/lib/crm/notes.ts at the same revision; modified for PTMO CRM on
// 2026-11-16: types only.

/** A note on a contact, as the pop-up lists it. */
export type RecordNote = {
  id: string;
  body: string;
  /** True for a note an agent proposed and a person approved. Always false in CRM. */
  fromAgent: boolean;
  /** ISO timestamp. */
  createdAt: string;
};

/** What a form action hands back to the form that called it. */
export type CrmFormState =
  | {
      ok: true;
      message?: string;
      /** The id of what was created, when the form needs it. */
      id?: string;
    }
  | { ok: false; error: string; values: Record<string, string> }
  | undefined;

/** Hands back a contact's notes for its pop-up, or null when they cannot be had. */
export type CrmNotesLoader = (id: string) => Promise<RecordNote[] | null>;

export type CrmFormAction = (prev: CrmFormState, formData: FormData) => Promise<CrmFormState>;

/** The writes the Contacts page offers. Absent for people who can only read. */
export type CrmContactActions = {
  /** Creates a contact, or updates one when the form carries `contactId`. */
  save: CrmFormAction;
  remove: CrmFormAction;
  addFollowUp: CrmFormAction;
  completeFollowUp: CrmFormAction;
  /** Takes `payload`: JSON of `{ table, mapping }` from the import card. */
  importContacts: CrmFormAction;
  /** Takes a contact's id; read-only. */
  notes: CrmNotesLoader;
};

/** A reminder to get back to a contact, as the screen shows it. */
export type CrmFollowUp = {
  id: string;
  contactId: string;
  title: string;
  /** Formatted for display, e.g. '12 Oct 2026'; null when no due date. */
  due: string | null;
  /** True when the due date is before today (UTC date comparison). */
  overdue: boolean;
};
