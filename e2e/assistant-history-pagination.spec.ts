import { expect, test } from '@playwright/test';
import type { AssistantThread, User } from '../frontend/src/new-design/api/types';
import { expectNoHorizontalScroll } from './helpers';

const apiOrigin = process.env.E2E_API_URL;
const student: User = {
  id: 's-history-test',
  role: 'student',
  name: 'Проверочный ученик',
  email: 'history@example.invalid',
  emailVerified: true,
  timezone: 'Europe/Moscow',
  onboarded: true,
};
const at = '2026-12-19T07:00:00.123456+00:00';
const threads: AssistantThread[] = Array.from({ length: 51 }, (_, index) => ({
  id: `at-history-${index + 1}`,
  title: `Задача ${index + 1}`,
  createdAt: at,
  updatedAt: at,
  lastText: '',
  matchedCount: 0,
  requestId: null,
}));
const nextCursor = `${at}|${threads[49].id}`;

test('История ИИ: остаётся доступной при сбое, открывается 51-й разговор', async ({ page }) => {
  test.skip(!apiOrigin || !/^http:\/\/(127\.0\.0\.1|localhost):\d+(?:\/|$)/.test(apiOrigin), 'Требуется локальная HTTP-сборка с подменёнными ответами');
  const apiUrl = new URL(apiOrigin!);
  const prefix = apiUrl.pathname.replace(/\/$/, '');
  const getAttempts: string[] = [];
  let firstAttempts = 0;
  let olderAttempts = 0;
  let openOldestAttempts = 0;
  await page.route((url) => url.origin === apiUrl.origin && (
    url.pathname.startsWith(prefix + '/auth/') || url.pathname.startsWith(prefix + '/assistant/') || url.pathname.startsWith(prefix + '/me/')
  ), async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(prefix.length);
    const headers = {
      'access-control-allow-origin': route.request().headers().origin ?? 'https://toprepet.ru',
      'access-control-allow-credentials': 'true',
    };
    const respond = (json: unknown, status = 200) => route.fulfill({ json, status, headers });
    if (path === '/auth/me') return respond(student);
    if (path === '/assistant/status') return respond({ ai: false, photo: false, matching: true });
    if (path === '/assistant/threads') {
      const cursor = url.searchParams.get('cursor');
      if (cursor === null) return respond(threads.slice(0, 50));
      if (cursor === '') {
        if (++firstAttempts === 1) return respond({ message: 'Временный сбой истории' }, 503);
        return respond({ items: threads.slice(0, 50), nextCursor });
      }
      if (cursor === nextCursor) {
        if (++olderAttempts === 1) return respond({ message: 'Временный сбой старой истории' }, 503);
        // A repeated boundary row must not create another history entry.
        return respond({ items: threads.slice(49), nextCursor: null });
      }
      return respond({ message: 'Некорректный курсор' }, 400);
    }
    if (path.startsWith('/assistant/threads/')) {
      const thread = threads.find((item) => path.endsWith('/' + item.id));
      if (!thread) return respond({ message: 'Разговор не найден' }, 404);
      getAttempts.push(thread.id);
      if (thread.id === threads[50].id && ++openOldestAttempts === 1) {
        return respond({ message: 'Временный сбой открытия разговора' }, 503);
      }
      return respond({ thread, messages: [{
        id: 'am-test', role: 'assistant', text: `Ответ: ${thread.title}`,
        at, source: 'rules', tutors: [], draft: null,
      }] });
    }
    return respond([]);
  });

  await page.goto('/me/chats/assistant');
  await expect(page.getByText('Ответ: Задача 1', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'История разговоров с ИИ-помощником' }).click();
  const docked = page.viewportSize()!.width >= 1100;
  const dialog = page.getByRole(docked ? 'complementary' : 'dialog', { name: 'История ИИ-помощника' });
  await expect(dialog.getByText('Временный сбой истории')).toBeVisible();
  await dialog.getByRole('button', { name: 'Повторить загрузку истории' }).click();
  const rows = dialog.locator('.as-history-list li');
  await expect(rows).toHaveCount(50);
  await dialog.getByRole('button', { name: 'Показать старые разговоры' }).click();
  await expect(dialog.getByText('Временный сбой старой истории')).toBeVisible();
  await expect(rows).toHaveCount(50);
  const retry = dialog.getByRole('button', { name: 'Повторить загрузку старых разговоров' });
  await retry.focus();
  await retry.press('Enter');
  await expect(rows).toHaveCount(51);
  const oldest = dialog.getByRole('button', { name: 'Задача 51', exact: true });
  await expect(oldest).toBeFocused();
  await oldest.press('Enter');
  await expect(dialog.getByText('Временный сбой открытия разговора')).toBeVisible();
  await expect(rows).toHaveCount(51);
  await dialog.getByRole('button', { name: 'Повторить открытие разговора' }).click();
  if (docked) await expect(dialog).toBeVisible();
  else await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Ответ: Задача 51', { exact: true })).toBeVisible();
  expect(getAttempts).toEqual([threads[0].id, threads[50].id, threads[50].id]);
  expect([firstAttempts, olderAttempts]).toEqual([2, 2]);
  await expectNoHorizontalScroll(page);
});
