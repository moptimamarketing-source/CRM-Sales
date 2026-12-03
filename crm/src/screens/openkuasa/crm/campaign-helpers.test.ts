import { describe, expect, it } from 'vitest';
import * as browser from './broadcast-preview';
import * as server from '@/lib/openkuasa/crm/broadcasts';
import * as browserAutomations from './automation-preview';
import * as serverAutomations from '@/lib/openkuasa/crm/automations';

describe('browser helpers agree with CRM contracts', () => {
  it('uses the same audience exclusions, deduplication and CSV escaping', () => {
    const contact: browser.AudienceContact = { id: 'one', name: '=SUM(A1)', email: 'aina@example.com', company: 'A, B', status: 'lead', tags: ['VIP'] };
    const contacts = [
      contact,
      { ...contact, id: 'duplicate', email: 'AINA@example.com' },
      { ...contact, id: 'archived', email: 'archive@example.com', status: 'archived' },
      { ...contact, id: 'opt-out', email: 'out@example.com' },
      { ...contact, id: 'no-email', email: '' },
      { ...contact, id: 'other-tag', email: 'other@example.com', tags: ['Other'] },
    ];
    const audience: browser.BroadcastAudience = { statuses: ['lead'], tags: ['vip'] };
    const optedOut = new Set(['out@example.com']);
    const recipients = browser.audienceFor(contacts, audience, optedOut);
    expect(recipients).toEqual([contact]);
    expect(recipients).toEqual(server.audienceFor(contacts, audience, optedOut));
    expect(browser.recipientsCsv(recipients)).toEqual(server.recipientsCsv(recipients));
    expect(browser.recipientsCsv(recipients)).toContain("'=SUM(A1)");
    expect(browser.audienceTagOptions(contacts)).toEqual(server.audienceTagOptions(contacts));
    expect(browser.audienceSummary(audience)).toEqual(server.audienceSummary(audience));
  });

  it('keeps broadcast limits and statuses in sync', () => {
    for (const key of ['BROADCAST_NAME_MAX', 'BROADCAST_SUBJECT_MAX', 'BROADCAST_BODY_MAX', 'BROADCAST_RECIPIENTS_MAX', 'AUDIENCE_CONTACTS_MAX', 'AUDIENCE_STATUSES'] as const) {
      expect(browser[key]).toEqual(server[key]);
    }
  });

  it('keeps automation options and missing-form descriptions in sync', () => {
    for (const key of ['AUTOMATION_TRIGGERS', 'AUTOMATION_ACTIONS', 'AUTOMATION_STATUSES', 'AUTOMATION_NAME_MAX', 'AUTOMATION_TITLE_MAX', 'AUTOMATION_DUE_DAYS_MAX', 'AUTOMATION_DAILY_CAP', 'ANY_FORM'] as const) {
      expect(browserAutomations[key]).toEqual(serverAutomations[key]);
    }
    for (const anyForm of [true, false]) {
      const trigger = { trigger: 'form_submitted' as const, stageId: null, formId: null, anyForm };
      expect(browserAutomations.describeTrigger(trigger, [], [])).toEqual(serverAutomations.describeTrigger(trigger, [], []));
    }
  });
});
