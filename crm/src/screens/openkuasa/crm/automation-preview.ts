// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/automations.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: copy only browser choices, labels and display helpers; import the CRM contracts as types so server writes stay out of the client bundle.

import type { Automation, AutomationAction, AutomationChoice, AutomationTrigger, AutomationStatus } from '@/lib/openkuasa/crm/automations';
export type { Automation, AutomationAction, AutomationChoice, AutomationRun, AutomationStats, AutomationTrigger, AutomationStatus } from '@/lib/openkuasa/crm/automations';

/**
 * Kasturi's automations: "when this happens, do that". One trigger, one
 * action. The database runs them itself, the moment the event happens (see
 * the `kasturi_automations` migration); this file is how the screen lists,
 * adds and changes them, and reads what they have done. Nothing here runs one.
 */

export const AUTOMATION_TRIGGERS = ['contact_created', 'form_submitted', 'deal_stage', 'deal_won', 'deal_lost'] as const;

export const AUTOMATION_ACTIONS = ['add_follow_up', 'add_tag', 'set_status'] as const;

/** The statuses an automation can set. It never archives a contact. */
export const AUTOMATION_STATUSES = ['lead', 'contacted', 'qualified', 'customer'] as const;

export const TRIGGER_LABELS: Record<AutomationTrigger, string> = {
  contact_created: 'A contact is created',
  form_submitted: 'A lead form is submitted',
  deal_stage: 'A deal arrives in a stage',
  deal_won: 'A deal is won',
  deal_lost: 'A deal is lost',
};

export const ACTION_LABELS: Record<AutomationAction, string> = {
  add_follow_up: 'Add a follow-up',
  add_tag: 'Add a tag',
  set_status: 'Set the contact’s status',
};

export const STATUS_LABELS: Record<AutomationStatus, string> = {
  lead: 'New lead',
  contacted: 'Contacted',
  qualified: 'Qualified',
  customer: 'Customer',
};

/** The same limits as the table's check constraints. */
export const AUTOMATION_NAME_MAX = 120;

export const AUTOMATION_TITLE_MAX = 200;

export const AUTOMATION_DUE_DAYS_MAX = 365;

/** How many runs in one day switch an automation off. The database enforces it. */
export const AUTOMATION_DAILY_CAP = 1000;

/** The form's "Any lead form" choice. */
export const ANY_FORM = 'any';

/**
 * What sets an automation off, in words: 'A deal arrives in Proposal'. Says
 * so when the stage or form it named has been deleted, since it then never runs.
 */
export function describeTrigger(
  automation: Pick<Automation, 'trigger' | 'stageId' | 'formId' | 'anyForm'>,
  stages: AutomationChoice[],
  forms: AutomationChoice[],
): { text: string; broken: boolean } {
  if (automation.trigger === 'deal_stage') {
    const stage = stages.find((choice) => choice.id === automation.stageId);
    return stage
      ? { text: `A deal arrives in ${stage.label}`, broken: false }
      : { text: 'A deal arrives in a stage that was deleted', broken: true };
  }
  if (automation.trigger === 'form_submitted') {
    if (automation.anyForm) return { text: 'Any lead form is submitted', broken: false };
    const form = forms.find((choice) => choice.id === automation.formId);
    return form
      ? { text: `“${form.label}” is submitted`, broken: false }
      : { text: 'A lead form that was deleted is submitted', broken: true };
  }
  return { text: TRIGGER_LABELS[automation.trigger], broken: false };
}

/** What an automation does, in words: 'Add follow-up “Chase the quote”, due in 2 days'. */
export function describeAction(automation: Pick<Automation, 'action' | 'title' | 'dueDays' | 'tag' | 'status'>): string {
  if (automation.action === 'add_follow_up') {
    const due =
      automation.dueDays === null
        ? 'no due date'
        : automation.dueDays === 0
          ? 'due the same day'
          : `due in ${automation.dueDays} ${automation.dueDays === 1 ? 'day' : 'days'}`;
    return `Add follow-up “${automation.title}”, ${due}`;
  }
  if (automation.action === 'add_tag') return `Add the tag “${automation.tag}”`;
  return `Set status to ${automation.status ? STATUS_LABELS[automation.status] : 'a status'}`;
}
