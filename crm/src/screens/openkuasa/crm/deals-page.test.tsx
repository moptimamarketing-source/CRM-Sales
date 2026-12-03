import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DealsPage from '@/app/(dashboard)/preview/openkuasa/deals/page';
import DealsScreen from './deals';
import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  pipelines: vi.fn(),
  deals: vi.fn(),
  contacts: vi.fn(),
  deal: vi.fn(),
  requireLostReason: vi.fn(),
  actions: Object.fromEntries(
    [
      'saveDealAction',
      'moveDealAction',
      'markDealLostAction',
      'reopenDealAction',
      'removeDealAction',
      'createPipelineAction',
      'renamePipelineAction',
      'makeDefaultPipelineAction',
      'removePipelineAction',
      'addStageAction',
      'updateStageAction',
      'moveStageAction',
      'removeStageAction',
      'dealNotesAction',
    ].map((name) => [name, vi.fn()])
  ),
}));

vi.mock('@/lib/openkuasa/crm/preview-access', () => ({
  requireOpenKuasaPreviewAccess: mocks.access,
}));
vi.mock('@/lib/openkuasa/crm/deals', () => ({
  listCrmPipelines: mocks.pipelines,
  listCrmDeals: mocks.deals,
  listCrmDealContacts: mocks.contacts,
  getCrmDeal: mocks.deal,
}));
vi.mock('./deals', () => ({ default: () => null }));
vi.mock('@/lib/openkuasa/crm/deal-writes', () => ({
  loadRequireLostReason: mocks.requireLostReason,
}));
vi.mock(
  '@/app/(dashboard)/preview/openkuasa/deals/actions',
  () => mocks.actions
);
vi.mock('@/components/openkuasa/crm/couldnt-load', () => ({
  CouldntLoad: () => null,
}));

const ctx = { supabase: {}, accountId: 'account-id' };
const deal = { id: '11111111-1111-4111-8111-111111111111' };
const linked = { id: '22222222-2222-4222-8222-222222222222' };
const pipelines = [{ id: 'pipeline-id', name: 'Sales pipeline', stages: [] }];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue(ctx);
  mocks.pipelines.mockResolvedValue(pipelines);
  mocks.deals.mockResolvedValue({ deals: [deal], total: 600 });
  mocks.contacts.mockResolvedValue([]);
  mocks.deal.mockResolvedValue(linked);
  mocks.requireLostReason.mockResolvedValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('Deals preview data wiring', () => {
  it('gates access before making any CRM reads', async () => {
    mocks.access.mockRejectedValue(new Error('access denied'));
    await expect(
      DealsPage({ searchParams: Promise.resolve({}) })
    ).rejects.toThrow('access denied');
    for (const read of [
      mocks.pipelines,
      mocks.deals,
      mocks.contacts,
      mocks.deal,
      mocks.requireLostReason,
    ]) {
      expect(read).not.toHaveBeenCalled();
    }
  });

  it('loads the account data and wires every writer action without billing', async () => {
    const page = await DealsPage({ searchParams: Promise.resolve({}) });
    expect(mocks.pipelines).toHaveBeenCalledWith(ctx.supabase, ctx.accountId);
    expect(mocks.deals).toHaveBeenCalledWith(ctx.supabase, ctx.accountId, 500);
    expect(mocks.contacts).toHaveBeenCalledWith(ctx.supabase, ctx.accountId);
    expect(page.type).toBe(DealsScreen);
    expect(page.props).toMatchObject({
      pipelines,
      deals: [deal],
      totalDeals: 600,
      contacts: [],
      requireLostReason: true,
    });
    expect(mocks.requireLostReason).toHaveBeenCalledWith(
      ctx.supabase,
      ctx.accountId
    );
    expect(page.props.actions).toEqual({
      save: mocks.actions.saveDealAction,
      move: mocks.actions.moveDealAction,
      markLost: mocks.actions.markDealLostAction,
      reopen: mocks.actions.reopenDealAction,
      remove: mocks.actions.removeDealAction,
      createPipeline: mocks.actions.createPipelineAction,
      renamePipeline: mocks.actions.renamePipelineAction,
      makeDefaultPipeline: mocks.actions.makeDefaultPipelineAction,
      removePipeline: mocks.actions.removePipelineAction,
      addStage: mocks.actions.addStageAction,
      updateStage: mocks.actions.updateStageAction,
      moveStage: mocks.actions.moveStageAction,
      removeStage: mocks.actions.removeStageAction,
      notes: mocks.actions.dealNotesAction,
    });
    expect(page.props).not.toHaveProperty('invoices');
    expect(Number.isFinite(Date.parse(page.props.now))).toBe(true);
  });

  it('keeps an empty account empty', async () => {
    mocks.pipelines.mockResolvedValue([]);
    mocks.deals.mockResolvedValue({ deals: [], total: 0 });
    const page = await DealsPage({ searchParams: Promise.resolve({}) });
    expect(page.type).toBe(DealsScreen);
    expect(page.props).toMatchObject({
      pipelines: [],
      deals: [],
      totalDeals: 0,
    });
  });

  it.each(['pipelines', 'deals', 'contacts'] as const)(
    'shows CouldntLoad when %s cannot be read, logging only the code',
    async (read) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      mocks[read].mockRejectedValue({
        code: '42501',
        message: 'Private data',
        details: 'Private details',
      });
      const page = await DealsPage({ searchParams: Promise.resolve({}) });
      expect(page.type).toBe(CouldntLoad);
      expect(log).toHaveBeenCalledExactlyOnceWith(
        '[openkuasa/deals] could not load deals',
        '42501'
      );
    }
  );

  it('reads a linked deal outside the loaded 500 using the same account', async () => {
    const page = await DealsPage({
      searchParams: Promise.resolve({ open: linked.id }),
    });
    expect(mocks.deal).toHaveBeenCalledWith(
      ctx.supabase,
      ctx.accountId,
      linked.id
    );
    expect(page.props).toMatchObject({
      openId: linked.id,
      openDeal: linked,
    });
  });

  it('does not fetch a linked deal already loaded', async () => {
    const page = await DealsPage({
      searchParams: Promise.resolve({ open: deal.id }),
    });
    expect(mocks.deal).not.toHaveBeenCalled();
    expect(page.props).toMatchObject({ openId: deal.id, openDeal: null });
  });

  it.each([undefined, 'not-an-id', [linked.id]])(
    'ignores an invalid open parameter %j',
    async (open) => {
      const page = await DealsPage({ searchParams: Promise.resolve({ open }) });
      expect(mocks.deal).not.toHaveBeenCalled();
      expect(page.props).toMatchObject({ openId: null, openDeal: null });
    }
  );

  it('does not invent a deal for an unknown or foreign link', async () => {
    mocks.deal.mockResolvedValue(null);
    const page = await DealsPage({
      searchParams: Promise.resolve({ open: linked.id }),
    });
    expect(page.props).toMatchObject({ deals: [deal], openDeal: null });
  });

  it('keeps deals available when the optional setting read fails, logging only its code', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.requireLostReason.mockRejectedValue({
      code: '42501',
      message: 'Private data',
    });
    const page = await DealsPage({ searchParams: Promise.resolve({}) });
    expect(page.type).toBe(DealsScreen);
    expect(page.props.requireLostReason).toBe(false);
    expect(log).toHaveBeenCalledExactlyOnceWith(
      '[openkuasa/deals] could not load the lost-reason setting',
      '42501'
    );
  });
});
