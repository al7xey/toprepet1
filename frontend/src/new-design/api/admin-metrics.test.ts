import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('TRD-290/297: границы отмены, ±30 дней занятий и истёкшие заявки после перезапуска демо', async () => {
  // Смещаем только Date, не таймеры асинхронных ответов демо.
  const now = Date.parse('2026-03-01T10:00:00Z');
  const hour = 3_600_000;
  const month = 30 * 24 * hour;
  const iso = (offset: number) => new Date(now + offset).toISOString();
  vi.useFakeTimers({ toFake: ['Date'], now });
  const storage = new Map<string, string>();
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => storage.get(name) ?? null,
    setItem: (name: string, value: string) => storage.set(name, value),
  });
  const api = (await import('./mock')).createMockApi();
  await api.login('admin@toprepet.ru', 'demo');
  const key = 'toprepet-mock-v5';
  const state = JSON.parse(storage.get(key)!);
  const lesson = state.lessons[0];
  const request = state.requests[0];
  state.lessons = [
    { ...lesson, id: 'outside-past', start: iso(-month - 1), status: 'completed' },
    { ...lesson, id: 'inside-past', start: iso(-month), status: 'completed' },
    { ...lesson, id: 'inside-future', start: iso(month), status: 'confirmed' },
    { ...lesson, id: 'outside-future', start: iso(month + 1), status: 'confirmed' },
    ...[4 * hour - 1, 4 * hour, null].map((delta, idx) => ({
      ...lesson, id: 'cancel-' + idx, start: iso(0), status: 'cancelled',
      cancelledBy: 'student', cancelledAt: delta === null ? null : iso(-delta),
    })),
  ];
  state.requests = [-1, 0, 1].map((offset) => ({
    ...request, id: 'request-' + offset, status: 'open', expiresAt: iso(offset),
  }));
  storage.set(key, JSON.stringify(state));
  vi.resetModules();
  const restarted = (await import('./mock')).createMockApi();
  const metrics = await restarted.adminMetrics();
  expect(metrics.lessonWindow).toEqual({ from: iso(-month), to: iso(month) });
  expect(metrics.lessons).toMatchObject({ completed: 1, confirmed: 1, cancelled: 3 });
  expect(metrics.requests).toEqual({ open: 1, total: 3 });
  const cancellations = await restarted.adminCancellations();
  expect(cancellations.map(c => c.late)).toEqual([true, false, null]);
});
