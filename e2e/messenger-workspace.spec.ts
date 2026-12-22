import { expect, test, type Page } from '@playwright/test';
import type { Conversation, Message, User } from '../frontend/src/new-design/api/types';

const api = process.env.E2E_API_URL?.replace(/\/$/, '');
const local = (url?: string) => !!url && new URL(url).hostname === '127.0.0.1';
test.beforeEach(({ baseURL }) => test.skip(!local(api) || !local(baseURL), 'Только локальные синтетические данные.'));
const name = 'Александра-Екатерина Константинопольская Александровна';
const peer: Conversation = { id: 'check', peerName: name, peerPhoto: null, peerRole: 'tutor', tutorId: 'tutor', studentId: 'student', unread: 2, updatedAt: '2020-03-04T10:00:00Z', lastMessage: 'Обсудим пример' };
const rows = [peer, ...Array.from({ length: 28 }, (_, i) => ({ ...peer, id: 'other' + i, peerName: 'Репетитор ' + i }))];
const user: User = { id: 'student', role: 'student', name: 'Проверочный ученик', timezone: 'Europe/Moscow', emailVerified: true, onboarded: true, email: 'qa@example.invalid' };
const msgs: Message[] = Array.from({ length: 44 }, (_, i) => ({ id: 'm' + i, kind: 'text', text: 'Обсудим решение задачи. '.repeat(5), conversationId: peer.id, authorId: 'tutor', at: new Date(Date.UTC(2020, 2, 4, 10, i)).toISOString() }));
msgs.push({ ...msgs[43], id: 'proposal', kind: 'proposal', text: '', card: { title: 'Заявка на урок', rows: [['Предмет', 'Математика']] } });

async function mock(page: Page, state: 'normal' | 'blocked' | 'denied') {
  await page.route(api + '/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/me')) return route.fulfill({ json: user });
    if (path.endsWith('/me/conversations')) return route.fulfill({ json: rows });
    if (path.endsWith('/conversations/check')) return state === 'denied'
      ? route.fulfill({ status: 403, json: { message: 'Доступ закрыт.' } })
      : route.fulfill({ json: { ...peer, blocked: state === 'blocked' } });
    if (path.endsWith('/messages')) return route.fulfill({ json: state === 'normal' ? msgs : [] });
    return route.fulfill({ json: [] });
  });
}

test('Телефон: после диалога восстанавливается ранее отфильтрованный список', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await mock(page, 'normal');
  await page.goto('/me/chats');
  const field = page.getByLabel('Поиск диалогов по имени или последнему сообщению', { exact: true });
  await field.fill('Константинопольская');
  const links = page.getByRole('navigation', { name: 'Список переписок' }).getByRole('link');
  await expect(links).toHaveCount(1);
  await links.first().click();
  await expect(page.getByRole('log')).toBeVisible();
  const header = page.locator('.tg-head');
  const identity = header.locator('.tg-identity');
  await expect.poll(async () => identity.evaluate(el => {
    const hit = el.getBoundingClientRect(); const text = el.querySelector('b')!.getBoundingClientRect();
    return text.top >= hit.top - 1 && text.bottom <= hit.bottom + 1;
  })).toBe(true);
  await page.getByRole('link', { name: 'Назад к списку' }).click();
  await expect(field).toHaveValue('Константинопольская');
  await expect(links).toHaveCount(1);
  await expect(page).not.toHaveURL(/Константинопольская/);
});

test('Компьютер: поиск остаётся на месте, из истории можно вернуться к последней заявке и ответить именно на неё', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop');
  await mock(page, 'normal');
  await page.goto('/me/chats/check');
  const list = page.locator('.tg-rows');
  await list.getByRole('link').last().scrollIntoViewIfNeeded();
  await expect(page.getByLabel('Поиск диалогов по имени или последнему сообщению')).toBeInViewport({ ratio: 1 });
  const log = page.getByRole('log');
  await log.locator('.tg-day').first().scrollIntoViewIfNeeded();
  await expect(log.locator('.tg-day')).toContainText('2020');
  await page.getByRole('button', { name: 'К последним сообщениям' }).click();
  await expect(log.getByText('Заявка на урок')).toBeInViewport();
  await log.getByRole('button', { name: 'Действия с сообщением' }).last().press('Enter');
  await page.getByRole('menuitem', { name: 'Ответить' }).click();
  await expect(page.locator('.tg-reply')).toContainText('Заявка на урок');
});

for (const state of ['blocked', 'denied'] as const) {
  test('Недоступная отправка не предлагает написать: ' + state, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop');
    await mock(page, state);
    const details = page.waitForResponse(response => response.url() === api + '/conversations/check');
    await page.goto('/me/chats/check');
    await details;
    await expect(page.getByText(state === 'denied' ? 'Диалог недоступен' : 'Диалог заблокирован: писать в него нельзя.')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Сообщение', exact: true })).toHaveCount(0);
    await expect(page.locator('.tg-note')).toHaveCount(0);
  });
}
