import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';
import { AutomationsView } from '@/screens/openkuasa/crm/automations';
import { runsSince } from '@/lib/openkuasa/crm/automations';
import AutomationsPage from './page';

const mocks = vi.hoisted(() => ({
  access: vi.fn(), reach: vi.fn(), forms: vi.fn(), automations: vi.fn(), pipelines: vi.fn(), runs: vi.fn(), recent: vi.fn(),
  save: vi.fn(), switch: vi.fn(), remove: vi.fn(),
}));
vi.mock('@/lib/openkuasa/crm/preview-access', () => ({ requireOpenKuasaPreviewAccess: mocks.access }));
vi.mock('@/lib/openkuasa/crm/automations', async (original) => ({
  ...(await original<typeof import('@/lib/openkuasa/crm/automations')>()),
  listAutomations: mocks.automations, listRunsSince: mocks.runs, listRecentRuns: mocks.recent,
}));
vi.mock('@/lib/openkuasa/crm/deals', async (original) => ({
  ...(await original<typeof import('@/lib/openkuasa/crm/deals')>()),
  listCrmPipelines: mocks.pipelines,
}));
vi.mock('@/lib/openkuasa/reach/data', () => ({ createCrmReachData: mocks.reach }));
vi.mock('./actions', () => ({
  saveAutomationAction: mocks.save, switchAutomationAction: mocks.switch, deleteAutomationAction: mocks.remove,
}));

const ctx = { supabase: {}, accountId: 'account' };
const now = new Date('2026-11-16T08:00:00Z');
const automations = [{ id: 'automation', name: 'Follow up', enabled: true }];
const pipeline = { id: 'pipeline', name: 'Sales', stages: [{ id: 'stage', name: 'Qualified' }] };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  mocks.access.mockResolvedValue(ctx);
  mocks.automations.mockResolvedValue(automations);
  mocks.pipelines.mockResolvedValue([pipeline]);
  mocks.runs.mockResolvedValue({ runs: [{ status: 'done', at: now.toISOString() }], complete: false });
  mocks.recent.mockResolvedValue([]);
  mocks.reach.mockReturnValue({ listForms: mocks.forms });
  mocks.forms.mockResolvedValue([{ id: 'form', name: 'Enquiry', status: 'active' }]);
});
afterEach(() => vi.useRealTimers());

describe('automation preview page', () => {
  it.each([false, true])('loads live runs, supplies real form choices and labels stages (multiple pipelines %s)', async (many) => {
    if (many) mocks.pipelines.mockResolvedValueOnce([pipeline, { id: 'other', name: 'Renewals', stages: [] }]);
    const page = await AutomationsPage();
    expect(page.type).toBe(AutomationsView);
    expect(page.props).toMatchObject({
      automations, forms: [{ id: 'form', label: 'Enquiry' }], recent: [], runsComplete: false,
      stages: [{ id: 'stage', label: many ? 'Qualified (Sales)' : 'Qualified' }],
      stats: { total: 1, active: 1, runsThisMonth: 1, successRate: 100 },
      actions: { save: mocks.save, switch: mocks.switch, remove: mocks.remove },
    });
    expect(mocks.reach).toHaveBeenCalledWith(ctx.supabase, ctx.accountId);
    expect(mocks.runs).toHaveBeenCalledWith(ctx.supabase, ctx.accountId, runsSince(now));
    expect(mocks.recent).toHaveBeenCalledWith(ctx.supabase, ctx.accountId, automations);
    expect(mocks.access.mock.invocationCallOrder[0]).toBeLessThan(mocks.automations.mock.invocationCallOrder[0]);
  });

  it('does not read data after denied access', async () => {
    mocks.access.mockRejectedValueOnce(new Error('not found'));
    await expect(AutomationsPage()).rejects.toThrow('not found');
    for (const read of [mocks.automations, mocks.pipelines, mocks.runs, mocks.recent, mocks.reach, mocks.forms]) expect(read).not.toHaveBeenCalled();
  });

  it.each(['automations', 'pipelines', 'runs', 'recent', 'forms'] as const)('shows load failure when %s cannot be read', async (read) => {
    mocks[read].mockRejectedValueOnce({ code: '42P01', message: 'private details' });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await AutomationsPage()).type).toBe(CouldntLoad);
      expect(log).toHaveBeenCalledExactlyOnceWith('[openkuasa/automations] could not load automations', '42P01');
    } finally { log.mockRestore(); }
  });
});
