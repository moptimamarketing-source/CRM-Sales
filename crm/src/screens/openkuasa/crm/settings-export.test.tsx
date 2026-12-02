import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExportContactsButton } from './settings';

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  return { ...react, useState: vi.fn(react.useState) };
});

const setBusy = vi.fn();
const setNote = vi.fn();
const fetchExport = vi.fn();
const link = { href: '', download: '', hidden: false, click: vi.fn(), remove: vi.fn() };

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(useState).mockReturnValueOnce([false, setBusy]).mockReturnValueOnce([null, setNote]);
  vi.stubGlobal('fetch', fetchExport);
  vi.stubGlobal('document', {
    createElement: vi.fn(() => link),
    body: { appendChild: vi.fn() },
  });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:contacts');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function exportContacts(): Promise<void> {
  const button = ExportContactsButton({ exportLimit: 50000 }).props.children[0];
  return button.props.onClick();
}

describe('contacts export control', () => {
  it.each([true, false])('downloads the CSV bytes and reports completeness (%s)', async (complete) => {
    fetchExport.mockResolvedValueOnce(new Response('\uFEFFfirst_name,phone\r\nAina,+60123456789', {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="contacts-2026-11-16.csv"',
        'X-Export-Complete': String(complete),
      },
    }));
    await exportContacts();
    expect(fetchExport).toHaveBeenCalledWith('/preview/openkuasa/settings/export', {
      cache: 'no-store', redirect: 'error',
    });
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
    expect(Array.from(new Uint8Array(await blob.arrayBuffer()).slice(0, 3))).toEqual([239, 187, 191]);
    expect(link.download).toBe('contacts-2026-11-16.csv');
    expect(link.click).toHaveBeenCalledOnce();
    expect(link.remove).toHaveBeenCalledOnce();
    expect(setBusy.mock.calls.map(([busy]) => busy)).toEqual([true, false]);
    expect(setNote).toHaveBeenLastCalledWith({
      tone: 'info',
      text: complete
        ? 'Your file is downloading.'
        : 'The workspace has more contacts than one file holds. This file has only the first 50,000.',
    });
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:contacts');
  });

  it.each([
    ['JSON failure', () => Promise.resolve(Response.json({ error: 'Export unavailable.' }, { status: 503 })), 'Export unavailable.'],
    ['non-JSON refusal', () => Promise.resolve(new Response('Forbidden', { status: 403 })), 'The export did not work. Please try again.'],
    ['network or login redirect', () => Promise.reject(new TypeError('fetch failed')), 'The export did not work. Please try again.'],
  ] as const)('shows %s without downloading an error response', async (_name, response, message) => {
    fetchExport.mockImplementationOnce(response);
    await exportContacts();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(link.click).not.toHaveBeenCalled();
    expect(setNote).toHaveBeenLastCalledWith({ tone: 'error', text: message });
    expect(setBusy).toHaveBeenLastCalledWith(false);
  });
});
