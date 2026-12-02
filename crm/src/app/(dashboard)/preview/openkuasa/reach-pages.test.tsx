import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CouldntLoad } from '@/components/openkuasa/crm/couldnt-load';
import { buildCalendar } from '@/lib/openkuasa/crm/calendar';
import LeadFormsScreen from '@/screens/openkuasa/reach/lead-forms';
import AppointmentsScreen from '@/screens/openkuasa/reach/appointments';
import CalendarView from '@/screens/openkuasa/crm/calendar-page';
import LeadFormsPage from './lead-forms/page';
import AppointmentsPage from './appointments/page';
import CalendarPage from './calendar/page';

const mocks = vi.hoisted(() => ({
  access: vi.fn(), reach: vi.fn(), forms: vi.fn(), times: vi.fn(), appointments: vi.fn(), calendar: vi.fn(),
  create: vi.fn(), update: vi.fn(), status: vi.fn(), remove: vi.fn(), submissions: vi.fn(), deleteSubmission: vi.fn(),
}));
vi.mock('@/lib/openkuasa/crm/preview-access', () => ({ requireOpenKuasaPreviewAccess: mocks.access }));
vi.mock('@/lib/openkuasa/reach/data', () => ({ createCrmReachData: mocks.reach }));
vi.mock('@/lib/openkuasa/crm/calendar', async (original) => ({
  ...(await original<typeof import('@/lib/openkuasa/crm/calendar')>()), loadCrmCalendar: mocks.calendar,
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host: 'localhost:3100' }) }));
vi.mock('./lead-forms/actions', () => ({
  createFormAction: mocks.create, updateFormAction: mocks.update, setFormStatusAction: mocks.status,
  deleteFormAction: mocks.remove, listFormSubmissionsAction: mocks.submissions, deleteFormSubmissionAction: mocks.deleteSubmission,
  createAppointmentAction: vi.fn(), updateAppointmentAction: vi.fn(), setAppointmentStatusAction: vi.fn(), deleteAppointmentAction: vi.fn(),
}));

const ctx = { supabase: {}, accountId: 'account' };
const forms = [{ id: 'form', name: 'Enquiry', status: 'active' }];
const now = new Date('2026-11-16T08:00:00Z');
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  mocks.access.mockResolvedValue(ctx);
  mocks.reach.mockReturnValue({ listForms: mocks.forms, listFormSubmissionTimes: mocks.times, listAppointments: mocks.appointments });
  mocks.forms.mockResolvedValue(forms);
  mocks.times.mockResolvedValue(['2026-11-15T23:00:00Z', '2026-11-15T12:00:00Z']);
  mocks.appointments.mockResolvedValue([]);
  mocks.calendar.mockImplementation((_client, _account, month, date) => buildCalendar({ appointments: [], followUps: [], deals: [] }, month, date));
});
afterEach(() => vi.useRealTimers());

describe('new protected preview routes', () => {
  it('loads live lead forms, Malaysia-day figures and every form/submission action', async () => {
    const page = await LeadFormsPage();
    expect(page.type).toBe(LeadFormsScreen);
    expect(page.props).toMatchObject({
      forms, publicOrigin: 'http://localhost:3100', figures: { today: 1 },
      actions: { create: mocks.create, update: mocks.update, setStatus: mocks.status, remove: mocks.remove },
      submissions: { list: mocks.submissions, remove: mocks.deleteSubmission },
    });
    expect(page.props.figures.trend).toHaveLength(14);
    expect(mocks.reach).toHaveBeenCalledWith(ctx.supabase, ctx.accountId);
    expect(mocks.access.mock.invocationCallOrder[0]).toBeLessThan(mocks.reach.mock.invocationCallOrder[0]);
  });

  it('retains the form-only view when submission figures fail', async () => {
    mocks.times.mockRejectedValueOnce({ code: '42P01', message: 'private details' });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const page = await LeadFormsPage();
      expect(page.type).toBe(LeadFormsScreen);
      expect(page.props.forms).toBe(forms);
      expect(page.props.figures).toBeNull();
      expect(log).toHaveBeenCalledExactlyOnceWith('[openkuasa/lead-forms] reading submissions failed:', '42P01');
    } finally { log.mockRestore(); }
  });

  it('passes actual appointments to the copied screen', async () => {
    const appointments = [{ id: 'appointment', contact_name: 'Aina' }];
    mocks.appointments.mockResolvedValueOnce(appointments);
    const page = await AppointmentsPage();
    expect(page.type).toBe(AppointmentsScreen);
    expect(page.props.appointments).toBe(appointments);
    expect(mocks.reach).toHaveBeenCalledWith(ctx.supabase, ctx.accountId);
  });

  it.each([
    { query: '2027-02', expected: '2027-02' },
    { query: ['2026-12', '2027-01'], expected: '2026-12' },
    { query: '2026-13', expected: '2026-11' },
    { query: undefined, expected: '2026-11' },
  ])('uses the source month parsing for $query', async ({ query, expected }) => {
    const page = await CalendarPage({ searchParams: Promise.resolve({ month: query }) });
    expect(page.type).toBe(CalendarView);
    expect(page.props.model.month).toBe(expected);
    expect(mocks.calendar).toHaveBeenCalledWith(ctx.supabase, ctx.accountId, expected, now);
  });

  const routes = [
    { name: 'forms', run: () => LeadFormsPage(), read: mocks.forms },
    { name: 'appointments', run: () => AppointmentsPage(), read: mocks.appointments },
    { name: 'calendar', run: () => CalendarPage({ searchParams: Promise.resolve({}) }), read: mocks.calendar },
  ];
  it.each(routes)('guards $name before any data read', async ({ run }) => {
    mocks.access.mockRejectedValueOnce(new Error('not found'));
    await expect(run()).rejects.toThrow('not found');
    expect(mocks.reach).not.toHaveBeenCalled();
    expect(mocks.calendar).not.toHaveBeenCalled();
  });
  it.each(routes)('shows CouldntLoad instead of samples when $name fails', async ({ run, read }) => {
    read.mockRejectedValueOnce({ code: '42501', message: 'private details' });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await run()).type).toBe(CouldntLoad);
      expect(log.mock.calls).toEqual([[expect.any(String), '42501']]);
    } finally { log.mockRestore(); }
  });
});
