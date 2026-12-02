import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';
import { CrmSettingsView } from '@/screens/openkuasa/crm/settings';
import SettingsPage, { dynamic } from './page';

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  settings: vi.fn(),
  overview: vi.fn(),
  saveRules: vi.fn(),
}));
vi.mock('@/lib/openkuasa/crm/preview-access', () => ({
  requireOpenKuasaPreviewAccess: mocks.access,
}));
vi.mock('@/lib/openkuasa/crm/settings', () => ({
  EXPORT_CONTACTS_MAX: 50000,
  loadCrmSettings: mocks.settings,
  loadCrmSettingsOverview: mocks.overview,
}));
vi.mock('./actions', () => ({ saveRulesAction: mocks.saveRules }));

const ctx = { supabase: {}, accountId: 'account', account: { name: 'Pilot workspace' } };
const settings = { requireLostReason: true };
const overview = {
  companyName: 'Pilot workspace', registrationNo: '', members: 3, contacts: 26, pipelines: [],
};

beforeEach(() => {
  mocks.access.mockResolvedValue(ctx);
  mocks.settings.mockResolvedValue(settings);
  mocks.overview.mockResolvedValue(overview);
});

describe('CRM settings page', () => {
  it('guards before reading and passes live settings, the rule action and export capability', async () => {
    const page = await SettingsPage();
    expect(dynamic).toBe('force-dynamic');
    expect(mocks.access.mock.invocationCallOrder[0]).toBeLessThan(mocks.settings.mock.invocationCallOrder[0]);
    expect(mocks.access.mock.invocationCallOrder[0]).toBeLessThan(mocks.overview.mock.invocationCallOrder[0]);
    expect(mocks.settings).toHaveBeenCalledWith(ctx.supabase, ctx.accountId);
    expect(mocks.overview).toHaveBeenCalledWith(ctx.supabase, ctx.accountId, ctx.account.name);
    expect(page.type).toBe(CrmSettingsView);
    expect(page.props).toEqual({ settings, overview, saveRules: mocks.saveRules, canExport: true, exportLimit: 50000 });
  });

  it.each(['login redirect', 'not found'])('does no reads after a denied access check: %s', async (message) => {
    const denied = new Error(message);
    mocks.access.mockRejectedValueOnce(denied);
    await expect(SettingsPage()).rejects.toBe(denied);
    expect(mocks.settings).not.toHaveBeenCalled();
    expect(mocks.overview).not.toHaveBeenCalled();
  });

  it.each(['settings', 'overview'] as const)('shows CouldntLoad and logs only a code if %s fails', async (read) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      mocks[read].mockRejectedValueOnce({ code: '42501', message: 'private company details' });
      const page = await SettingsPage();
      expect(page.type).toBe(CouldntLoad);
      expect(page.props.thing).toBe('settings');
      expect(log).toHaveBeenCalledExactlyOnceWith('[openkuasa/settings] could not load settings', '42501');
    } finally {
      log.mockRestore();
    }
  });
});
