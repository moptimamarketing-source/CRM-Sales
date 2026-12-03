import { createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { CrmContact, CrmFormAction } from '@/lib/openkuasa/crm/types';
import { RecordNotes } from '@/components/openkuasa/crm/record-notes';
import {
  ContactFollowUps,
  ContactFormCard,
  DeleteContactRow,
} from './contact-parts';

vi.mock('@/components/openkuasa/ui/animated-icon', () => ({
  AnimatedIcon: () => null,
}));

const action = vi.fn<CrmFormAction>(async () => ({ ok: true }));
const contact: CrmContact = {
  id: '11111111-1111-4111-8111-111111111111',
  first: 'Aina',
  last: 'Test',
  phone: '+60120001001',
  email: '',
  company: '',
  country: 'MY',
  status: 'Qualified',
  score: 82,
  pic: null,
  lastInteraction: null,
  tags: ['trial'],
  form: {
    firstName: 'Aina',
    lastName: 'Test',
    phone: '+60120001001',
    email: '',
    tags: 'trial',
    country: 'MY',
    status: 'qualified',
    leadScore: '82',
  },
};

function form(editing: CrmContact | null) {
  return renderToStaticMarkup(
    <ContactFormCard
      action={action}
      editing={editing}
      firstFieldRef={createRef<HTMLInputElement>()}
      onClose={() => {}}
      onSaved={() => {}}
    />
  );
}

describe('Contacts write UI boundaries', () => {
  it('requires first name and phone, leaves email optional, and enables lead fields', () => {
    const html = form(null);
    const inputs = html.match(/<input\b[^>]*>/g) ?? [];
    for (const name of ['firstName', 'phone']) {
      expect(
        inputs.find((input) => input.includes(`name="${name}"`))
      ).toContain('required=""');
    }
    expect(
      inputs.find((input) => input.includes('name="email"'))
    ).not.toContain('required=');
    const country = inputs.find((input) => input.includes('name="country"'));
    expect(country).toContain('value=""');
    expect(country).toContain('maxLength="2"');
    expect(country).toContain('pattern="[A-Za-z]{2}"');
    expect(country).not.toMatch(/disabled=|readOnly=|required=/);
    const score = inputs.find((input) => input.includes('name="leadScore"'));
    expect(score).toContain('type="number"');
    expect(score).toContain('min="0"');
    expect(score).toContain('max="100"');
    expect(score).toContain('value="0"');
    expect(score).not.toMatch(/disabled=|readOnly=/);
    expect(html).toContain('name="status"');
    expect(html).toContain(
      '<option value="lead" selected="">New lead</option>'
    );
    expect(html).not.toContain('<option value="archived">');
    expect(html).not.toContain('billingCustomerId');
    expect(html).toContain('Save contact');
    expect(html).not.toContain('name="contactId"');
  });

  it('prefills an edit with its contact id, phone, tags and lead fields', () => {
    const html = form(contact);
    expect(html).toContain('Edit contact');
    expect(html).toContain(`name="contactId" value="${contact.id}"`);
    expect(html).toContain('value="+60120001001"');
    expect(html).toContain('value="trial"');
    expect(html).toContain('value="MY"');
    expect(html).toContain('value="82"');
    expect(html).toContain(
      '<option value="qualified" selected="">Qualified</option>'
    );
    expect(
      html.match(
        /<option value="(lead|contacted|qualified|customer|archived)"/g
      )
    ).toHaveLength(5);
    expect(html).toContain('Save changes');
  });

  it('keeps an inferred display country blank in the edit form', () => {
    const html = form({ ...contact, form: { ...contact.form, country: '' } });
    const country = html
      .match(/<input\b[^>]*>/g)
      ?.find((input) => input.includes('name="country"'));
    expect(country).toContain('value=""');
  });

  it('posts the selected contact id only after the delete confirmation', () => {
    const html = renderToStaticMarkup(
      <table>
        <tbody>
          <DeleteContactRow
            contact={contact}
            action={action}
            colSpan={10}
            onClose={() => {}}
          />
        </tbody>
      </table>
    );
    expect(html).toContain(`name="contactId" value="${contact.id}"`);
    expect(html).toContain('This cannot be undone.');
    expect(html).toContain('Delete contact');
    expect(html).toContain('Cancel');
    expect(action).not.toHaveBeenCalled();
  });

  it('enables follow-up add and complete with the correct record id', () => {
    const html = renderToStaticMarkup(
      <ContactFollowUps
        contactId={contact.id}
        add={action}
        complete={action}
        adding={false}
        onAdd={() => {}}
        onClose={() => {}}
        items={[
          {
            id: 'follow-up',
            contactId: contact.id,
            title: 'Call back',
            due: '15 Nov 2026',
            overdue: true,
          },
        ]}
      />
    );
    const buttons = html.match(/<button\b[^>]*>/g) ?? [];
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      expect(button).not.toContain('disabled=');
    }
    expect(html).toContain('name="followUpId" value="follow-up"');
    expect(html).toContain('Overdue · 15 Nov 2026');
    expect(html).toContain('+ Add follow-up');
    expect(html).not.toContain('follow-ups-unavailable');
    expect(action).not.toHaveBeenCalled();
  });

  it('adds a follow-up with a required title, optional due date and contact id', () => {
    const html = renderToStaticMarkup(
      <ContactFollowUps
        contactId={contact.id}
        items={[]}
        add={action}
        complete={action}
        adding
        onAdd={() => {}}
        onClose={() => {}}
      />
    );
    const inputs = html.match(/<input\b[^>]*>/g) ?? [];
    const title = inputs.find((input) => input.includes('name="title"'));
    expect(title).toContain('required=""');
    expect(title).toContain('maxLength="200"');
    const dueDate = inputs.find((input) => input.includes('name="dueDate"'));
    expect(dueDate).toContain('type="date"');
    expect(dueDate).not.toContain('required=');
    expect(html).toContain(`name="contactId" value="${contact.id}"`);
    expect(html).toContain('Save');
    expect(html).toContain('Cancel');
  });

  it('shows reminders without write controls when actions are absent', () => {
    const html = renderToStaticMarkup(
      <ContactFollowUps
        contactId={contact.id}
        items={[
          {
            id: 'follow-up',
            contactId: contact.id,
            title: 'Call back',
            due: null,
            overdue: false,
          },
        ]}
        adding={false}
        onAdd={() => {}}
        onClose={() => {}}
      />
    );
    expect(html).toContain('Call back');
    expect(html).not.toContain('<button');
    expect(html).not.toContain('<form');
  });

  it('renders notes as escaped text and dates in Kuala Lumpur', () => {
    const html = renderToStaticMarkup(
      <RecordNotes
        notes={[
          {
            id: 'note',
            body: '<script>alert(1)</script>\nSecond line',
            fromAgent: false,
            createdAt: '2026-11-15T16:30:00Z',
          },
        ]}
      />
    );
    expect(html).toContain('16 Nov 2026');
    expect(html).toContain(
      '&lt;script&gt;alert(1)&lt;/script&gt;\nSecond line'
    );
    expect(html).not.toContain('<script>');
  });
});
