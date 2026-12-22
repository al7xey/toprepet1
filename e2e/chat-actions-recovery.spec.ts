import { expect, test, type Page } from '@playwright/test';
import type { Conversation, Message, User } from '../frontend/src/new-design/api/types';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
const api = process.env.E2E_API_URL?.replace(/\/$/, '');
const local = (url?: string) => !!url && new URL(url).hostname === '127.0.0.1';
test.beforeEach(({ baseURL }) => test.skip(!local(api) || !local(baseURL), 'Только локальная HTTP-сборка; фактической отправки нет'));

const user: User = { id: 't-chat', role: 'tutor', tutorId: 't-chat', name: 'Проверочный репетитор', email: 'chat@example.invalid', emailVerified: true, timezone: 'Europe/Moscow', onboarded: true };
const chat = (id: string, peerName: string): Conversation => ({ id, peerName, peerPhoto: null, peerRole: 'student', lastMessage: '', updatedAt: '2026-01-15T10:00:00Z', unread: 0, tutorId: user.id, studentId: `s-${id}` });
const first = {
  ...chat('primary', 'Аня Тестовая'),
  lastMessage: '⇢ Ирина Тестовая\nМожно перенести занятие на четверг?',
};
const peerMessage: Message = { id: 'm-chat', conversationId: first.id, authorId: first.studentId, kind: 'text', text: first.lastMessage, at: '2026-01-15T10:00:00Z' };

async function openChat(page: Page) {
  const outgoing: string[] = [];
  await page.route(api + '/**', async (route) => {
    const request = route.request();
    const path = request.url().slice(api!.length);
    if (path === '/auth/me') return route.fulfill({ json: user });
    if (path === '/me/conversations') return route.fulfill({ json: [first] });
    if (path === '/conversations/' + first.id) return route.fulfill({ json: first });
    if (path === `/conversations/${first.id}/messages`) {
      if (request.method() === 'POST') {
        outgoing.push(request.postDataJSON().text);
        return route.fulfill({ status: 201, json: { ...peerMessage, id: 'm-sent', text: outgoing.at(-1), authorId: user.id } });
      }
      return route.fulfill({ json: [peerMessage] });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto('/tutor/chats/' + first.id);
  const log = page.getByRole('log');
  await expect(log.locator('.tg-msg')).toContainText('Можно перенести занятие на четверг?', { timeout: 15_000 });
  const actions = log.getByRole('button', { name: 'Действия с сообщением' });
  return { actions, log, outgoing };
}

test('чат репетитора: старое пересланное читается, а действия переслать нет', async ({ page }) => {
  const { actions, log } = await openChat(page);
  await expect(log.locator('.tg-forwarded')).toHaveText('Переслано от Ирина Тестовая');
  await expect(log).not.toContainText('⇢');
  await actions.press('Enter');
  const menu = page.getByRole('menu', { name: 'Действия с сообщением' });
  await expect(menu.getByRole('menuitem')).toHaveText(['Ответить', 'Копировать']);
  await page.goto('/tutor/chats');
  const preview = page.locator('.tg-row .tg-last-message').first();
  await expect(preview).toContainText('Переслано от Ирина Тестовая: Можно перенести занятие на четверг?');
  await expect(preview).not.toContainText('⇢');
});

test('десктопное меню сообщения поддерживает стрелки, Escape возвращает фокус', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Мобильные действия открываются в диалоге');
  const { actions } = await openChat(page);
  await actions.press('Enter');
  const menu = page.getByRole('menu', { name: 'Действия с сообщением' });
  const reply = menu.getByRole('menuitem', { name: 'Ответить' });
  const copy = menu.getByRole('menuitem', { name: 'Копировать' });
  await expect(reply).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(copy).toBeFocused({ timeout: 3000 });
  await page.keyboard.press('Home');
  await expect(reply).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(actions).toBeFocused();
});

test('закрытие цитаты возвращает фокус и сохраняет черновик', async ({ page }) => {
  const { actions, outgoing } = await openChat(page);
  const composer = page.getByRole('textbox', { name: 'Сообщение', exact: true });
  await composer.fill('Черновик для ученика');
  await actions.press('Enter');
  await page.getByRole('menuitem', { name: 'Ответить' }).press('Enter');
  await expect(composer).toBeFocused();
  const removeQuote = page.getByRole('button', { name: 'Отменить ответ' });
  await removeQuote.press('Enter');
  await expect(removeQuote).toBeHidden();
  await expect(composer).toBeFocused({ timeout: 3000 });
  await expect(composer).toHaveValue('Черновик для ученика');
  expect(outgoing).toEqual([]);
});
