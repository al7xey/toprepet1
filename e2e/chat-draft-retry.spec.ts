import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

// VITE_API_URL=/qa pnpm exec vite build
// E2E_API_URL=http://127.0.0.1:4173/qa pnpm exec playwright test chat-draft-retry
test('репетитор: после ошибки отправки можно вернуть первое сообщение, не теряя второе', async ({ page, baseURL }) => {
  const api = process.env.E2E_API_URL?.replace(/\/$/, '');
  const local = (url?: string) => !!url && new URL(url).hostname === '127.0.0.1';
  test.skip(!local(api) || !local(baseURL), 'Только локальная HTTP-сборка; ответы подменены.');
  const first = 'В четверг есть время в 17:00.';
  const next = 'Можно и в пятницу утром.';
  const peer = 'Когда можно позаниматься?';
  const chat = { id: 'qa', peerName: 'Аня', peerRole: 'student', tutorId: 't', studentId: 's',
    peerPhoto: null, lastMessage: peer, updatedAt: new Date().toISOString(), unread: 0 };
  const msg = (id: string, authorId: string, text: string) => ({
    id, authorId, conversationId: chat.id, kind: 'text', text, at: new Date().toISOString(),
  });
  const messages = [msg('1', 's', peer)];
  let resume!: () => void;
  const waiting = new Promise<void>(resolve => { resume = resolve; });
  const sent: string[] = [];
  const keys: string[] = [];
  await page.route(api + '/**', async route => {
    const path = route.request().url().slice(api!.length);
    if (path === '/auth/me') return route.fulfill({ json: { id: 't', name: 'Репетитор', role: 'tutor', email: 'a@example.invalid', emailVerified: true, onboarded: true, timezone: 'Europe/Moscow' } });
    if (path === '/me/conversations') return route.fulfill({ json: [chat] });
    if (path === '/conversations/qa') return route.fulfill({ json: chat });
    if (path === '/conversations/qa/messages') {
      if (route.request().method() === 'GET') return route.fulfill({ json: messages });
      const { text, clientRequestId } = route.request().postDataJSON();
      sent.push(text);
      keys.push(clientRequestId);
      if (sent.length === 1 || sent.length === 3) {
        if (sent.length === 1) await waiting;
        return route.fulfill({ status: 503, json: { message: 'Не удалось отправить сообщение.' } });
      }
      const message = msg(String(sent.length), 't', sent.at(-1)!);
      messages.push(message);
      return route.fulfill({ status: 201, json: message });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto('/tutor/chats/qa');
  const box = page.getByLabel('Сообщение', { exact: true });
  const send = page.getByRole('button', { name: 'Отправить', exact: true });
  await expect(page.getByRole('log').getByText(peer)).toBeVisible();
  await box.fill(first);
  await box.press('Enter');
  await expect(send).toBeDisabled();
  await box.fill(next);
  await box.press('Enter');
  resume();
  const error = page.locator('.tg-compose').getByText('Не удалось отправить сообщение.');
  await expect(error).toBeInViewport();
  await expect(box).toHaveValue(next);
  const swap = page.getByRole('button', { name: 'Другой черновик' });
  await expect(swap).toBeInViewport();
  await swap.click();
  await expect(box).toHaveValue(first);
  await expect(box).toBeFocused();
  await expectNoHorizontalScroll(page);
  await box.press('Enter');
  await expect(page.getByRole('log').getByText(first)).toHaveCount(1);
  await expect(box).toHaveValue(next);
  await expect(error).toBeHidden();
  await expect(swap).toBeHidden();
  // Без нового ввода ошибку исправляем прямо в поле, переключателя нет.
  await send.click();
  await expect(error).toBeInViewport();
  await expect(box).toHaveValue(next);
  await expect(swap).toBeHidden();
  await expect(send).toBeEnabled();
  expect(sent).toEqual([first, first, next]);
  await send.click();
  await expect(box).toHaveValue('');
  await page.reload();
  await expect(page.getByRole('log').getByText(first)).toHaveCount(1);
  await expect(page.getByRole('log').getByText(next)).toHaveCount(1);
  expect(sent).toEqual([first, first, next, next]);
  expect(keys[0]).toMatch(/^[a-f0-9-]{36}$/);
  expect(keys[2]).not.toBe(keys[0]);
  expect(keys).toEqual([keys[0], keys[0], keys[2], keys[2]]);
  await expectNoHorizontalScroll(page);
});
