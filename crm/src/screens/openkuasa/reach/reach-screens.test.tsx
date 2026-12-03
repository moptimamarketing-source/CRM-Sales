import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Form, Appointment } from '@/lib/openkuasa/reach/types';
import { buildCalendar } from '@/lib/openkuasa/crm/calendar';
import CalendarView from '@/screens/openkuasa/crm/calendar-page';
import LeadFormsScreen from './lead-forms';
import AppointmentsScreen from './appointments';

vi.mock('@/components/openkuasa/charts', () => ({ AreaTrend: () => null, BarGroup: () => null }));
vi.mock('@/components/openkuasa/ui/animated-icon', () => ({ AnimatedIcon: () => null }));
vi.mock('@/app/(dashboard)/preview/openkuasa/lead-forms/actions', () => ({
  createAppointmentAction: vi.fn(), updateAppointmentAction: vi.fn(), setAppointmentStatusAction: vi.fn(), deleteAppointmentAction: vi.fn(),
}));

const form: Form = {
  id: 'form', name: 'Enquiry', category: 'Sales', slug: 'enquiry', channel: null, status: 'active',
  consent_text: 'I agree.', views_count: 10, submissions_count: 2,
  created_at: '2026-11-16T08:00:00Z', updated_at: '2026-11-16T08:00:00Z',
};
const action = async () => ({ ok: true });

describe('copied live Reach screens', () => {
  it('shows real form counts, public links and controls without demo-only charts', () => {
    const html = renderToStaticMarkup(
      <LeadFormsScreen forms={[form, { ...form, id: 'draft', name: 'Draft', status: 'draft' }]} figures={null}
        publicOrigin="https://pilot.example.com"
        actions={{ create: action, update: action, setStatus: action, remove: action }}
        submissions={{ list: async () => ({ ok: true, data: [] }), remove: action }} />
    );
    expect(html).toContain('href="https://pilot.example.com/f/form"');
    expect(html).not.toContain('href="https://pilot.example.com/f/draft"');
    expect(html).toContain('Activate this form to get its link.');
    expect(html).toContain('View submissions for Enquiry');
    expect(html).toContain('Create new form');
    expect(html).toContain('Top forms by contacts');
    expect(html).not.toMatch(/Conversion funnel|Submissions by source|Raya Promo|New today/);
  });

  it('keeps the empty appointment state and source show-rate calculation', () => {
    const empty = renderToStaticMarkup(<AppointmentsScreen appointments={[]} />);
    expect(empty).toContain('No appointments yet');
    expect(empty).toContain('New appointment');
    expect(empty).toContain('—');
    const appointment: Appointment = {
      id: 'one', contact_name: 'Aina', kind: 'Consultation', scheduled_at: '2026-11-16T08:00:00Z',
      via: '', status: 'completed', created_at: '2026-11-16T00:00:00Z',
    };
    const html = renderToStaticMarkup(<AppointmentsScreen appointments={[appointment, { ...appointment, id: 'two', status: 'no_show' }]} />);
    expect(html).toContain('50%');
    expect(html).toContain('Status for Aina');
    expect(html).toContain('Edit');
  });

  it('renders live calendar entries, month links and overflow counts without sample events', () => {
    const model = buildCalendar({
      appointments: [{ id: 'appointment', contactName: 'Aina', kind: 'Consultation', scheduledAt: '2026-11-16T08:00:00Z', status: 'scheduled' }],
      followUps: Array.from({ length: 4 }, (_, n) => ({ id: `follow-${n}`, title: `Call ${n}`, dueDay: '2026-11-16' })),
      deals: [],
    }, '2026-11', new Date('2026-11-16T08:00:00Z'));
    const html = renderToStaticMarkup(<CalendarView model={model} />);
    for (const path of ['calendar?month=2026-10', 'calendar?month=2026-12', 'appointments', 'contacts']) {
      expect(html).toContain(`href="/preview/openkuasa/${path}"`);
    }
    expect(html).toContain('November 2026');
    expect(html).toContain('+2 more');
    expect(html).not.toMatch(/Townhall|New Event|October 2026/);
  });
});
