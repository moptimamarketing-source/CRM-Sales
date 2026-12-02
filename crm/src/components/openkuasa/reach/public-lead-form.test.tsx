import { useActionState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { PublicFormState } from '@/app/f/[formId]/actions';
import { HONEYPOT_FIELD, parseSubmission } from '@/lib/openkuasa/reach/form-submissions';
import { PublicLeadForm } from './public-lead-form';

vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>();
  return { ...react, useActionState: vi.fn(react.useActionState) };
});

function render(state: PublicFormState = undefined, pending = false) {
  vi.mocked(useActionState).mockReturnValueOnce([state, vi.fn(), pending]);
  return renderToStaticMarkup(<PublicLeadForm action={async () => undefined} consentText="I agree to be contacted by Pilot." />);
}

describe('public lead form', () => {
  it('requires phone like name/email, keeps consent and hides the honeypot', () => {
    const html = render();
    for (const field of ['name', 'email', 'phone']) {
      const input = html.match(new RegExp(`<input[^>]*name="${field}"[^>]*>`))?.[0];
      expect(input).toContain('required=""');
    }
    expect(html).toMatch(/>Phone<\/label>/);
    expect(html).toContain('Message <span');
    expect(html).toContain(`name="${HONEYPOT_FIELD}"`);
    expect(html).toMatch(/tabindex="-1"/i);
    expect(html).toContain('I agree to be contacted by Pilot.');
  });

  it('shows the CRM phone error while keeping typed fields and consent', () => {
    const values = { name: 'Aina', email: 'aina@example.com', phone: '', message: 'Call me' };
    const parsed = parseSubmission(values);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) throw new Error('Expected phone validation to fail');
    const html = render({ values, errors: parsed.errors, consented: true });
    expect(html).toContain('Enter your phone number.');
    expect(html).toContain('value="Aina"');
    expect(html.match(/<input[^>]*name="phone"[^>]*>/)?.[0]).toContain('aria-invalid="true"');
    expect(html.match(/<input[^>]*name="consent"[^>]*>/)?.[0]).toContain('checked=""');
  });

  it.each([
    [{ done: true }, 'Thank you'],
    [{ closed: true }, 'Form closed'],
  ] as const)('replaces fields with the completed state: %j', (state, text) => {
    const html = render(state);
    expect(html).toContain(text);
    expect(html).toContain('role="status"');
    expect(html).not.toContain('<form');
  });

  it('disables sending during the action and renders server failures', () => {
    expect(render(undefined, true)).toContain('Sending…');
    expect(render(undefined, true)).toMatch(/<button[^>]*disabled=""/);
    expect(render({ error: 'Please try again.' })).toContain('Please try again.');
  });
});
