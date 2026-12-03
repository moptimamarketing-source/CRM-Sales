import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';
import { BroadcastsView } from '@/screens/openkuasa/crm/broadcasts';
import type { Broadcast } from '@/lib/openkuasa/crm/broadcasts';
import BroadcastsPage from './page';

const mocks = vi.hoisted(() => ({
  access: vi.fn(), broadcasts: vi.fn(), audience: vi.fn(), optOuts: vi.fn(), key: vi.fn(),
  profile: vi.fn(), from: vi.fn(), eq: vi.fn(), dryRun: vi.fn(),
  save: vi.fn(), remove: vi.fn(), saveKey: vi.fn(), removeKey: vi.fn(),
  send: vi.fn(), test: vi.fn(), resume: vi.fn(),
}));
vi.mock('@/lib/openkuasa/crm/preview-access', () => ({ requireOpenKuasaPreviewAccess: mocks.access }));
vi.mock('@/lib/openkuasa/crm/broadcasts', async (original) => ({
  ...(await original<typeof import('@/lib/openkuasa/crm/broadcasts')>()),
  listBroadcasts: mocks.broadcasts, listAudienceContacts: mocks.audience, listEmailOptOuts: mocks.optOuts,
}));
vi.mock('@/lib/openkuasa/crm/email-key', () => ({ getEmailKeyStatus: mocks.key }));
vi.mock('@/lib/openkuasa/crm/email-provider', () => ({ isEmailDryRun: mocks.dryRun }));
vi.mock('./actions', () => ({
  saveBroadcastAction: mocks.save, deleteBroadcastAction: mocks.remove,
  saveEmailSettingsAction: mocks.saveKey, removeEmailSettingsAction: mocks.removeKey,
  sendBroadcastAction: mocks.send, sendTestAction: mocks.test, resumeBroadcastAction: mocks.resume,
}));

const ctx = { supabase: { from: mocks.from }, accountId: 'account', userId: 'user' };
const broadcast: Broadcast = {
  id: 'draft', name: 'News', subject: 'Hello', body: 'News today', audience: { statuses: [], tags: [] },
  status: 'draft', revision: 3, updatedDay: '2026-11-16', sentDay: null, sentCount: 0, failedCount: 0,
  sendingStartedAt: null, resumedAt: null,
};
const broadcasts: Broadcast[] = [
  broadcast,
  { ...broadcast, id: 'ready', status: 'sending', sendingStartedAt: '2026-11-16T00:00:00Z' },
  { ...broadcast, id: 'wait', status: 'sending', sendingStartedAt: '2026-11-16T07:59:00Z' },
  { ...broadcast, id: 'old', status: 'sent', failedCount: 1, sendingStartedAt: '2026-11-14T00:00:00Z' },
];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-16T08:00:00Z'));
  mocks.access.mockResolvedValue(ctx);
  mocks.broadcasts.mockResolvedValue(broadcasts);
  mocks.audience.mockResolvedValue({ contacts: [], complete: false });
  mocks.optOuts.mockResolvedValue(['out@example.com']);
  mocks.key.mockResolvedValue({ keyHint: '…test', senderName: 'Pilot', senderEmail: 'pilot@example.com' });
  mocks.from.mockReturnValue({ select: () => ({ eq: mocks.eq }) });
  mocks.eq.mockReturnValue({ maybeSingle: mocks.profile });
  mocks.profile.mockResolvedValue({ data: { email: 'admin@example.com' }, error: null });
});
afterEach(() => vi.useRealTimers());

describe('broadcast preview page', () => {
  it.each([true, false])('wires all admin actions, profile email and server retry states (dry run %s)', async (dryRun) => {
    mocks.dryRun.mockReturnValue(dryRun);
    const page = await BroadcastsPage();
    expect(page.type).toBe(BroadcastsView);
    expect(page.props).toMatchObject({
      broadcasts, contactsComplete: false, optOuts: ['out@example.com'], testAddress: 'admin@example.com',
      actions: { save: mocks.save, remove: mocks.remove },
      keyActions: { save: mocks.saveKey, remove: mocks.removeKey },
      sendActions: { send: mocks.send, test: mocks.test, resume: mocks.resume },
      retry: { draft: 'none', ready: 'ready', wait: 'wait', old: 'too-old' }, emailDryRun: dryRun,
    });
    expect(mocks.eq).toHaveBeenCalledWith('user_id', ctx.userId);
    expect(mocks.broadcasts).toHaveBeenCalledWith(ctx.supabase, ctx.accountId);
    expect(mocks.audience).toHaveBeenCalledWith(ctx.supabase, ctx.accountId);
    expect(mocks.optOuts).toHaveBeenCalledWith(ctx.supabase, ctx.accountId);
    expect(mocks.key).toHaveBeenCalledWith(ctx.supabase);
    expect(mocks.access.mock.invocationCallOrder[0]).toBeLessThan(mocks.broadcasts.mock.invocationCallOrder[0]);
  });

  it('does not read data after denied access', async () => {
    mocks.access.mockRejectedValueOnce(new Error('not found'));
    await expect(BroadcastsPage()).rejects.toThrow('not found');
    for (const read of [mocks.broadcasts, mocks.audience, mocks.optOuts, mocks.key, mocks.from]) {
      expect(read).not.toHaveBeenCalled();
    }
  });

  it.each(['broadcasts', 'audience', 'optOuts', 'key', 'profile'] as const)('shows load failure without private details when %s fails', async (read) => {
    const error = { code: '42501', message: 'private recipient details' };
    if (read === 'profile') mocks.profile.mockResolvedValueOnce({ data: null, error });
    else mocks[read].mockRejectedValueOnce(error);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await BroadcastsPage()).type).toBe(CouldntLoad);
      expect(log).toHaveBeenCalledExactlyOnceWith('[openkuasa/broadcasts] could not load broadcasts', '42501');
    } finally { log.mockRestore(); }
  });
});
