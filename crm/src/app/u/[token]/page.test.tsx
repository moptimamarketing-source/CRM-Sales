import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import UnsubscribePage, { metadata } from './page';
import UnsubscribeNotFound from './not-found';
import { UnsubscribeForm } from './unsubscribe-form';

const mocks = vi.hoisted(() => ({ verify: vi.fn(), target: vi.fn(), confirm: vi.fn() }));
vi.mock('@/lib/openkuasa/crm/unsubscribe', () => ({
  decodeToken: (value: string) => { try { return decodeURIComponent(value); } catch { return null; } },
  verifyUnsubscribeToken: mocks.verify, unsubscribeTarget: mocks.target,
}));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('not found'); } }));
vi.mock('./actions', () => ({ confirmUnsubscribeAction: mocks.confirm }));

const page = (token = 'signed.token') => UnsubscribePage({ params: Promise.resolve({ token }) });
beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://localhost:54421');
  mocks.verify.mockReturnValue('recipient');
  mocks.target.mockResolvedValue({ status: 'ok', target: { orgName: 'Pilot workspace', already: false } });
});
afterEach(() => vi.unstubAllEnvs());

describe('public unsubscribe UI', () => {
  it('only reads on GET and binds the decoded token to the confirmation action', async () => {
    const result = await page('signed%2Etoken');
    const form = result.props.children;
    expect(form.type).toBe(UnsubscribeForm);
    expect(mocks.verify).toHaveBeenCalledWith('signed.token');
    expect(mocks.target).toHaveBeenCalledWith('recipient');
    expect(mocks.confirm).not.toHaveBeenCalled();
    const data = new FormData();
    await form.props.action(undefined, data);
    expect(mocks.confirm).toHaveBeenCalledWith('signed.token', undefined, data);
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  it.each(['invalid encoding', 'invalid signature', 'missing configuration'])('rejects %s before reading a target', async (reason) => {
    if (reason === 'invalid signature') mocks.verify.mockReturnValueOnce(null);
    if (reason === 'missing configuration') vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    await expect(page(reason === 'invalid encoding' ? '%' : 'bad.token')).rejects.toThrow('not found');
    expect(mocks.target).not.toHaveBeenCalled();
    expect(mocks.confirm).not.toHaveBeenCalled();
    const html = renderToStaticMarkup(<UnsubscribeNotFound />);
    expect(html).toContain('Link not valid');
    expect(html).not.toContain('<form');
  });

  it.each([
    [{ status: 'failed' }, 'Something went wrong', 'you are still subscribed'],
    [{ status: 'gone' }, 'Nothing to unsubscribe', 'no longer has a list'],
    [{ status: 'ok', target: { orgName: 'Pilot workspace', already: true } }, 'You are unsubscribed', 'will not send broadcast emails'],
  ])('renders the truthful state without a confirmation form: %j', async (target, title, detail) => {
    mocks.target.mockResolvedValueOnce(target);
    const html = renderToStaticMarkup(await page());
    expect(html).toContain(title);
    expect(html).toContain(detail);
    expect(html).toContain('Powered by PTMO CRM');
    expect(html).not.toMatch(/<form|OpenKuasa|CRM preview/);
    expect(mocks.confirm).not.toHaveBeenCalled();
  });
});
