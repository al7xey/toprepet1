import { expect, it } from 'vitest';
import { createHttpApi } from './http';

it('sends the booking retry key as a header, with a bounded request', async () => {
  let request: RequestInit | undefined;
  const api = createHttpApi('https://example.test', async (_url, init) => {
    request = init;
    return new Response('{}', { headers: { 'Content-Type': 'application/json' } });
  });
  await api.createBooking({ tutorId: 't', kind: 'regular', start: '2030-01-01T12:00:00Z', durationMin: 60, subject: 'English', idempotencyKey: 'stable-retry-key' });
  expect(new Headers(request?.headers).get('Idempotency-Key')).toBe('stable-retry-key');
  expect(JSON.parse(String(request?.body))).not.toHaveProperty('idempotencyKey');
  expect(request?.signal).toBeInstanceOf(AbortSignal);
});

it('passes stable tutor topic keys, preserves omission, and sends an explicit clear', async () => {
  const calls: { url: string; method: string | undefined; body: string | null }[] = [];
  const api = createHttpApi('https://example.test', async (url, init) => {
    calls.push({ url: String(url), method: init?.method, body: init?.body == null ? null : String(init.body) });
    return new Response('{"studyTopicKeys":["math/percent"]}', { headers: { 'Content-Type': 'application/json' } });
  });
  const result = await api.getMyProfile();
  expect(result.studyTopicKeys).toEqual(['math/percent']);
  await api.saveMyProfile({ headline: 'Объясняю математику' });
  await api.saveMyProfile({ studyTopicKeys: ['math/percent'] });
  await api.saveMyProfile({ studyTopicKeys: [] });
  expect(calls.map(({ url, method }) => [url, method])).toEqual(['GET', 'PATCH', 'PATCH', 'PATCH'].map((method) => ['https://example.test/tutor/profile', method]));
  expect(calls.slice(1).map(({ body }) => JSON.parse(body ?? '{}'))).toEqual([
    { headline: 'Объясняю математику' },
    { studyTopicKeys: ['math/percent'] },
    { studyTopicKeys: [] },
  ]);
});

it('opts into assistant history pagination without changing the existing list call', async () => {
  const calls: string[] = [];
  const cursor = '2026-12-19T07:00:00.123456+00:00|at-thread';
  const api = createHttpApi('https://example.test', async (url) => {
    calls.push(String(url));
    const query = new URL(String(url)).searchParams;
    return Response.json(query.get('cursor') === '' ? { items: [], nextCursor: cursor } : []);
  });
  expect(await api.listAssistantThreads()).toEqual([]);
  expect(await api.listAssistantHistory()).toEqual({ items: [], nextCursor: cursor });
  expect(await api.listAssistantHistory(cursor)).toEqual({ items: [], nextCursor: null });
  expect(calls.map((url) => new URL(url).search)).toEqual(['', '?cursor=', '?cursor=' + encodeURIComponent(cursor)]);
});

it('sends a bounded guest conversation to the separate endpoint without account cookies', async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const reply = { text: 'Умножьте число на долю.', source: 'gigachat', subjectCatalogUrl: '/teachers?subject=math' };
  const api = createHttpApi('https://example.test', async (url, init) => {
    calls.push({ url: String(url), init });
    return Response.json(reply);
  });
  const input = {
    text: 'А как найти 5%?',
    history: [
      { role: 'user' as const, text: 'Что такое процент?' },
      { role: 'assistant' as const, text: 'Одна сотая.' },
    ],
  };
  await expect(api.sendGuestAssistantMessage(input)).resolves.toEqual(reply);
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe('https://example.test/assistant/guest/messages');
  expect(calls[0].init?.method).toBe('POST');
  expect(calls[0].init?.credentials).toBe('omit');
  expect(JSON.parse(String(calls[0].init?.body))).toEqual(input);
  expect(calls[0].init?.signal).toBeInstanceOf(AbortSignal);
  await api.sendAssistantMessage('at-test', 'Другой диалог');
  expect(calls[1].init?.credentials).toBe('include');
});

it('preserves guest quota and provider errors without inventing a model reply', async () => {
  for (const [status, code] of [[429, 'throttled'], [503, 'assistant_unavailable']] as const) {
    const api = createHttpApi('https://example.test', async () =>
      Response.json({ message: 'Повторите позже.', code }, { status }));
    await expect(api.sendGuestAssistantMessage({ text: 'Как решить?', history: [] }))
      .rejects.toMatchObject({ status, code, message: 'Повторите позже.' });
  }
});
