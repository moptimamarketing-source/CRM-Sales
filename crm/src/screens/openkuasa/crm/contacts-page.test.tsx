import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ContactsPage from '@/app/(dashboard)/preview/openkuasa/contacts/page';
import ContactsScreen from '@/screens/openkuasa/reach/contacts';
import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  contacts: vi.fn(),
  contact: vi.fn(),
  followUps: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  addFollowUp: vi.fn(),
  completeFollowUp: vi.fn(),
  importContacts: vi.fn(),
  notes: vi.fn(),
}));

vi.mock('@/lib/openkuasa/crm/preview-access', () => ({
  requireOpenKuasaPreviewAccess: mocks.access,
}));
vi.mock('@/lib/openkuasa/crm/contacts', () => ({
  listCrmContacts: mocks.contacts,
  getCrmContact: mocks.contact,
}));
vi.mock('@/lib/openkuasa/crm/follow-ups', () => ({
  listOpenFollowUps: mocks.followUps,
}));
vi.mock('@/app/(dashboard)/preview/openkuasa/contacts/actions', () => ({
  saveContactAction: mocks.save,
  removeContactAction: mocks.remove,
  addFollowUpAction: mocks.addFollowUp,
  completeFollowUpAction: mocks.completeFollowUp,
  importContactsAction: mocks.importContacts,
  contactNotesAction: mocks.notes,
}));
vi.mock('@/screens/openkuasa/reach/contacts', () => ({ default: () => null }));
vi.mock('@/components/openkuasa/crm/couldnt-load', () => ({
  CouldntLoad: () => null,
}));

const ctx = { supabase: {}, accountId: 'account-id' };
const contact = { id: '11111111-1111-4111-8111-111111111111' };
const followUps = {
  [contact.id]: [
    {
      id: 'follow-up',
      contactId: contact.id,
      title: 'Call back',
      due: null,
      overdue: false,
    },
  ],
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue(ctx);
  mocks.contacts.mockResolvedValue({ contacts: [contact], total: 26 });
  mocks.followUps.mockResolvedValue(followUps);
});

afterEach(() => vi.restoreAllMocks());

describe('Preview contacts page data wiring', () => {
  it('gates access before fetching contacts or follow-ups', async () => {
    mocks.access.mockRejectedValue(new Error('access denied'));
    await expect(
      ContactsPage({ searchParams: Promise.resolve({}) })
    ).rejects.toThrow('access denied');
    expect(mocks.contacts).not.toHaveBeenCalled();
    expect(mocks.followUps).not.toHaveBeenCalled();
    expect(mocks.contact).not.toHaveBeenCalled();
  });

  it('passes account-scoped open follow-ups and live write actions to the screen', async () => {
    const page = await ContactsPage({ searchParams: Promise.resolve({}) });
    expect(mocks.contacts).toHaveBeenCalledWith(
      ctx.supabase,
      ctx.accountId,
      500
    );
    expect(mocks.followUps).toHaveBeenCalledWith(
      ctx.supabase,
      ctx.accountId,
      500
    );
    expect(page.type).toBe(ContactsScreen);
    expect(page.props).toMatchObject({
      contacts: [contact],
      totalContacts: 26,
      followUps,
      actions: {
        addFollowUp: mocks.addFollowUp,
        completeFollowUp: mocks.completeFollowUp,
        save: mocks.save,
      },
    });
  });

  it.each([
    [
      {
        code: '42501',
        message: 'Private contact data',
        details: 'Private details',
      },
      '42501',
    ],
    [new Error('Private contact data'), 'unknown'],
  ])(
    'keeps contacts visible on a follow-up read failure and logs only its code',
    async (error, code) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      mocks.followUps.mockRejectedValue(error);
      const page = await ContactsPage({ searchParams: Promise.resolve({}) });
      expect(page.type).toBe(ContactsScreen);
      expect(page.props).toMatchObject({
        contacts: [contact],
        totalContacts: 26,
        followUps: {},
      });
      expect(log).toHaveBeenCalledExactlyOnceWith(
        '[openkuasa/contacts] could not load follow-ups',
        code
      );
    }
  );

  it('still renders the load failure when contacts cannot be read', async () => {
    mocks.contacts.mockRejectedValue(new Error('contact read failed'));
    const page = await ContactsPage({ searchParams: Promise.resolve({}) });
    expect(page.type).toBe(CouldntLoad);
  });

  it('retains link-opened editing for a contact outside the loaded list', async () => {
    const linked = { id: '22222222-2222-4222-8222-222222222222' };
    mocks.contact.mockResolvedValue(linked);
    const page = await ContactsPage({
      searchParams: Promise.resolve({ open: linked.id }),
    });
    expect(mocks.contact).toHaveBeenCalledWith(
      ctx.supabase,
      ctx.accountId,
      linked.id
    );
    expect(page.props).toMatchObject({
      openId: linked.id,
      openContact: linked,
      followUps,
    });
  });
});
