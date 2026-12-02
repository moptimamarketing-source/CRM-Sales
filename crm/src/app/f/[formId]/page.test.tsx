import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PublicFormPage, { generateMetadata } from './page';
import PublicFormNotFound from './not-found';
import { PublicLeadForm } from '@/components/openkuasa/reach/public-lead-form';

const mocks = vi.hoisted(() => ({ client: vi.fn(), get: vi.fn(), view: vi.fn(), submit: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.client }));
vi.mock('@/lib/openkuasa/reach/public-forms', () => ({ getPublicForm: mocks.get, recordFormView: mocks.view }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('not found'); } }));
vi.mock('./actions', () => ({ submitPublicFormAction: mocks.submit }));

const id = '11111111-1111-4111-8111-111111111111';
const client = {};
const props = { params: Promise.resolve({ formId: id }) };
beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://localhost:54421');
  mocks.client.mockResolvedValue(client);
  mocks.get.mockResolvedValue({ accepting: true, name: 'Enquiry', orgName: 'Pilot', consentText: 'I agree to be contacted.' });
  mocks.view.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe('public lead-form route', () => {
  it('loads publicly, counts a view using the session client and binds the form ID for submission', async () => {
    const page = await PublicFormPage(props);
    expect(mocks.get).toHaveBeenCalledWith(client, id);
    expect(mocks.view).toHaveBeenCalledWith(client, id);
    const form = page.props.children[1];
    expect(form.type).toBe(PublicLeadForm);
    expect(form.props.consentText).toBe('I agree to be contacted.');
    expect(mocks.submit).not.toHaveBeenCalled();
    const data = new FormData();
    await form.props.action(undefined, data);
    expect(mocks.submit).toHaveBeenCalledWith(id, undefined, data);
  });

  it('keeps closed-form names out of both the page and metadata and does not count a view', async () => {
    mocks.get.mockResolvedValue({ accepting: false });
    const html = renderToStaticMarkup(await PublicFormPage(props));
    expect(html).toContain('Form closed');
    expect(html).not.toMatch(/Enquiry|Pilot|<form/);
    const metadata = await generateMetadata(props);
    expect(metadata.title).toBe('Form');
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(mocks.view).not.toHaveBeenCalled();
  });

  it('uses the active form title without counting metadata requests as views', async () => {
    const metadata = await generateMetadata(props);
    expect(metadata.title).toBe('Enquiry · Pilot');
    expect(mocks.view).not.toHaveBeenCalled();
  });

  it.each(['bad-id', 'missing-config', 'missing-form'])('shows not-found for %s without recording a view', async (reason) => {
    if (reason === 'missing-config') vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    if (reason === 'missing-form') mocks.get.mockResolvedValueOnce(null);
    await expect(PublicFormPage({ params: Promise.resolve({ formId: reason === 'bad-id' ? 'bad' : id }) })).rejects.toThrow('not found');
    if (reason !== 'missing-form') expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.view).not.toHaveBeenCalled();
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(renderToStaticMarkup(<PublicFormNotFound />)).toContain('Form not found');
  });
});
