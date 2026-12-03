import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OverviewPage from '@/app/(dashboard)/preview/openkuasa/overview/page';
import OverviewScreen from './overview';
import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';

const mocks = vi.hoisted(() => ({ access: vi.fn(), overview: vi.fn() }));
vi.mock('@/lib/openkuasa/crm/preview-access', () => ({
  requireOpenKuasaPreviewAccess: mocks.access,
}));
vi.mock('@/lib/openkuasa/crm/overview', () => ({
  loadCrmOverview: mocks.overview,
}));
vi.mock('./overview', () => ({ default: () => null }));
vi.mock('@/components/openkuasa/crm/couldnt-load', () => ({
  CouldntLoad: () => null,
}));

const ctx = { supabase: {}, accountId: 'account-id' };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue(ctx);
});
afterEach(() => vi.restoreAllMocks());

describe('Overview page', () => {
  it('checks preview access before reading account data', async () => {
    mocks.access.mockRejectedValue(new Error('access denied'));
    await expect(OverviewPage()).rejects.toThrow('access denied');
    expect(mocks.overview).not.toHaveBeenCalled();
  });

  it('passes the loaded account model to the dashboard', async () => {
    const model = { isEmpty: true };
    mocks.overview.mockResolvedValue(model);
    const page = await OverviewPage();
    expect(mocks.overview).toHaveBeenCalledWith(
      ctx.supabase,
      ctx.accountId,
      expect.any(Date)
    );
    expect(page.type).toBe(OverviewScreen);
    expect(page.props.model).toBe(model);
  });

  it('renders CouldntLoad instead of sample data on a failed read', async () => {
    mocks.overview.mockRejectedValue({
      code: '42501',
      message: 'Private data',
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const page = await OverviewPage();
    expect(page.type).toBe(CouldntLoad);
    expect(log).toHaveBeenCalledExactlyOnceWith(
      '[openkuasa/overview] could not load overview',
      '42501'
    );
  });
});
