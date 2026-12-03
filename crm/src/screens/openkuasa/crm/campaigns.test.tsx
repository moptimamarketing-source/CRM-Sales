import { useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Broadcast, AudienceContact } from './broadcast-preview';
import type { Automation, AutomationStats } from './automation-preview';
import { BroadcastsView } from './broadcasts';
import { AutomationsView } from './automations';

vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>();
  return { ...react, useState: vi.fn(react.useState) };
});
vi.mock('@/components/openkuasa/ui/animated-icon', () => ({ AnimatedIcon: () => null }));
vi.mock('@/components/openkuasa/charts', () => ({ BarGroup: () => null }));

const action = async () => ({ ok: true as const });
const emailKey = { keyHint: '…test', senderEmail: 'pilot@example.com', senderName: 'Pilot' };
const contact: AudienceContact = { id: 'contact', name: 'Aina', email: 'aina@example.com', company: '', status: 'lead', tags: [] };
const broadcast: Broadcast = {
  id: 'broadcast', name: 'News', subject: 'Hello', body: 'News today', audience: { statuses: [], tags: [] },
  status: 'draft', revision: 3, updatedDay: '2026-11-16', sentDay: null, sentCount: 0, failedCount: 0,
  sendingStartedAt: null, resumedAt: null,
};
const broadcastProps = {
  broadcasts: [broadcast], contacts: [contact], contactsComplete: true, optOuts: [], emailKey,
  testAddress: 'admin@example.com', actions: { save: action, remove: action },
  keyActions: { save: action, remove: action }, sendActions: { send: action, test: action, resume: action },
  emailDryRun: true,
};
const automation: Automation = {
  id: 'automation', name: 'Follow up', trigger: 'form_submitted', stageId: null, formId: null, anyForm: true,
  action: 'add_follow_up', title: 'Call back', dueDays: 2, tag: '', status: null, enabled: true,
  pausedReason: null, runs: 0, lastRunDay: null,
};
const stats: AutomationStats = {
  total: 1, active: 1, runsThisMonth: 0, successRate: null,
  trend: [{ week: '2026-11-16', label: '16 Nov', runs: 0, failed: 0 }],
};

describe('copied broadcast and automation UI', () => {
  it.each([true, false])('shows the pilot notice only when emailDryRun is %s', (emailDryRun) => {
    const html = renderToStaticMarkup(<BroadcastsView {...broadcastProps} emailDryRun={emailDryRun} />);
    expect(html.includes('Mod pilot: emel tidak dihantar (dry run)')).toBe(emailDryRun);
    for (const label of ['Send News', 'Edit News', 'Delete News', 'Email settings']) expect(html).toContain(label);
  });

  it('keeps send confirmation tied to the displayed revision and signed-in test address', () => {
    for (const value of [false, null, null, broadcast.id]) vi.mocked(useState).mockReturnValueOnce([value, vi.fn()]);
    const html = renderToStaticMarkup(<BroadcastsView {...broadcastProps} />);
    expect(html).toContain('name="revision" value="3"');
    expect(html).toContain('Send a test to admin@example.com');
    expect(html).toContain('Send to 1 recipient');
    expect(html).toContain('A send cannot be undone');
  });

  it('keeps interrupted sends resumable only for the server-provided ready state', () => {
    const interrupted = { ...broadcast, status: 'sending' as const };
    for (const retry of ['ready', 'wait', 'too-old'] as const) {
      const html = renderToStaticMarkup(<BroadcastsView {...broadcastProps} broadcasts={[interrupted]} retry={{ broadcast: retry }} />);
      expect(html.includes('Finish sending News')).toBe(retry === 'ready');
      expect(html).not.toContain('aria-label="Edit News"');
      expect(html).not.toContain('aria-label="Delete News"');
    }
  });

  it('preserves the empty broadcast state and uses preview contact links', () => {
    const html = renderToStaticMarkup(<BroadcastsView {...broadcastProps} broadcasts={[]} contacts={[]} emailKey={null} />);
    expect(html).toContain('No broadcasts yet, and no contacts to write to.');
    expect(html).toContain('href="/preview/openkuasa/contacts"');
  });

  it('keeps the source form trigger and Any lead form option with forms=[]', () => {
    vi.mocked(useState).mockReturnValueOnce([false, vi.fn()]).mockReturnValueOnce([automation, vi.fn()]);
    const html = renderToStaticMarkup(
      <AutomationsView automations={[automation]} stages={[]} forms={[]} recent={[]} stats={stats} runsComplete
        actions={{ save: action, switch: action, remove: action }} />
    );
    expect(html).toContain('value="form_submitted" selected=""');
    expect(html).toContain('<option value="any" selected="">Any lead form</option>');
    expect(html).toContain('name="formId"');
    expect(html).toContain('Save changes');
    expect(html).toContain('aria-checked="true"');
    expect(html).not.toMatch(/Kasturi|disabled=""/);
  });
});
