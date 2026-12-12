import { afterEach, expect, it, vi } from 'vitest';
import { createHttpApi } from '../api/http';
import { contactEntry, rememberEntry } from './contact-entry';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function tab(choice?: 'all' | 'necessary') {
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', { getItem: () => choice ? JSON.stringify({ version: 1, choice, at: Date.now() }) : null });
  let stored: string | null = null;
  vi.stubGlobal('sessionStorage', {
    getItem: () => stored,
    setItem: (_key: string, value: string) => { stored = value; },
    removeItem: () => { stored = null; },
  });
}

it('keeps only the latest valid entry and expires it after 30 minutes', () => {
  tab('all');
  vi.useFakeTimers();
  expect(contactEntry()).toBeUndefined();
  rememberEntry('learn');
  expect(contactEntry()).toBe('learn');
  rememberEntry('search');
  expect(contactEntry()).toBe('search');
  vi.advanceTimersByTime(1800000);
  expect(contactEntry()).toBeUndefined();
  sessionStorage.setItem('toprepet-contact-entry', JSON.stringify({ source: 'other', at: Date.now() }));
  expect(contactEntry()).toBeUndefined();
});

it('does not track an opted-out tab or require storage', () => {
  vi.stubGlobal('sessionStorage', undefined);
  rememberEntry('search');
  expect(contactEntry()).toBeUndefined();
  tab();
  rememberEntry('learn');
  expect(contactEntry()).toBeUndefined();
  tab('necessary');
  rememberEntry('learn');
  expect(contactEntry()).toBeUndefined();
});

it('adds the source to first-party text and photo sends only, and clears it on logout', async () => {
  tab('all');
  const calls: RequestInit[] = [];
  const api = createHttpApi('/api', async (_url, init) => {
    calls.push(init!);
    return new Response('{}');
  });
  rememberEntry('learn');
  await api.openConversation('tutor');
  await api.sendMessage('chat', 'Задача');
  await api.sendPhoto('chat', new File(['test'], 'photo.jpg', { type: 'image/jpeg' }));
  expect(JSON.parse(String(calls[0].body))).toEqual({ tutorId: 'tutor' });
  expect(JSON.parse(String(calls[1].body))).toEqual({ text: 'Задача', entrySource: 'learn' });
  expect((calls[2].body as FormData).get('entrySource')).toBe('learn');
  await api.logout();
  expect(contactEntry()).toBeUndefined();
});
