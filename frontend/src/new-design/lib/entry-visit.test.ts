import { webcrypto } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { COOKIE_CONSENT_KEY } from '../../shared/lib/cookie-consent';
import { createHttpApi } from '../api/http';
import { rememberEntry } from './contact-entry';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('tracks only consented tab/source starts and attaches no token before consent', async () => {
  vi.useFakeTimers();
  const map = new Map<string, string>();
  const store = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => map.set(key, value),
    removeItem: (key: string) => { map.delete(key); },
  };
  vi.stubGlobal('window', {});
  vi.stubGlobal('sessionStorage', store);
  vi.stubGlobal('localStorage', store);
  vi.stubGlobal('crypto', webcrypto);
  const transactions: [string, Record<string, unknown>][] = [];
  const api = createHttpApi('http://localhost:8417', async (url, init) => {
    transactions.push([String(url), JSON.parse(String(init?.body))]);
    return new Response(null, { status: 204 });
  });
  await api.recordHomepageVisit('learn');
  expect(transactions).toEqual([]);
  store.setItem(COOKIE_CONSENT_KEY, JSON.stringify({ version: 1, choice: 'necessary', at: Date.now() }));
  await api.recordHomepageVisit('learn');
  expect(transactions).toEqual([]);
  store.setItem(COOKIE_CONSENT_KEY, JSON.stringify({ version: 1, choice: 'all', at: Date.now() }));
  rememberEntry('learn');
  await api.recordHomepageVisit('learn');
  await api.recordHomepageVisit('learn');
  await api.recordHomepageVisit('search');
  expect(transactions).toHaveLength(3);
  const token = transactions[0][1].visitToken;
  expect(token).toMatch(/^[a-f0-9-]{36}$/);
  expect(transactions[1][1].visitToken).toBe(token);
  expect(transactions[2][1].visitToken).not.toBe(token);
  await api.sendMessage('test-chat', 'Контрольный текст');
  expect(transactions[3][1]).toEqual({ text: 'Контрольный текст', entrySource: 'learn', entryVisit: token });
  store.setItem(COOKIE_CONSENT_KEY, JSON.stringify({ version: 1, choice: 'necessary', at: Date.now() }));
  await api.sendMessage('test-chat', 'Другой текст');
  expect(transactions[4][1]).toEqual({ text: 'Другой текст' });
});
