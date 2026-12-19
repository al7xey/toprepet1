import { expect, test, type Page } from '@playwright/test';
import type { Conversation, Message, User } from '../frontend/src/new-design/api/types';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
const api = process.env.E2E_API_URL?.replace(/\/$/, '');
const local = (url?: string) => !!url && new URL(url).hostname === '127.0.0.1';
test.beforeEach(({ baseURL }) => test.skip(!local(api) || !local(baseURL), 'Только локальная HTTP-сборка; фактической отправки нет'));

const user: User = { id: 't-chat', role: 'tutor', tutorId: 't-chat', name: 'Проверочный репетитор', email: 'chat@example.invalid', emailVerified: true, timezone: 'Europe/Moscow', onboarded: true };
const chat = (id: string, peerName: string): Conversation => ({ id, peerName, peerPhoto: null, peerRole: 'student', lastMessage: '', updatedAt: '2026-01-15T10:00:00Z', unread: 0, tutorId: user.id, studentId: `s-${id}` });
const first = chat('primary', 'Аня Тестовая');
const second = chat('other', 'Борис Тестовый');
const peerMessage: Message = { id: 'm-chat', conversationId: first.id, authorId: first.studentId, kind: 'text', text: 'Можно перенести занятие на четверг?', at: '2026-01-15T10:00:00Z' };
const deferred = () => {
  let release!: () => void;
  const pending = new Promise<void>((ready) => { release = ready; });
  return { pending, release };
};

async function openChat(page: Page) {
  let recipientsError = false;
  let noRecipients = false;
  let outgoing: { id: string; text: string }[] = [];
  const sending = deferred();
  await page.route(api + '/**', async (route) => {
    const request = route.request();
    const path = request.url().slice(api!.length);
    if (path === '/auth/me') return route.fulfill({ json: user });
    if (path === '/me/conversations') {
      if (recipientsError && await page.getByRole('dialog', { name: 'Переслать сообщение' }).isVisible()) { recipientsError = false; return route.fulfill({ status: 503, json: { message: 'Не удалось загрузить диалоги.' } }); }
      return route.fulfill({ json: noRecipients ? [first, second].map((c) => ({ ...c, blocked: true })) : [first, second] });
    }
    if (path === '/conversations/' + first.id) return route.fulfill({ json: first });
    if (/\/conversations\/[^/]+\/messages$/.test(path) && request.method() === 'POST') {
      const id = path.split('/')[2];
      const { text } = request.postDataJSON();
      outgoing = [...outgoing, { id, text }];
      await sending.pending;
      return route.fulfill({ status: 201, json: { ...peerMessage, id: 'm-forwarded', text, authorId: user.id, conversationId: id } });
    }
    if (path === `/conversations/${first.id}/messages`) return route.fulfill({ json: [peerMessage] });
    return route.fulfill({ json: [] });
  });
  await page.goto('/tutor/chats/' + first.id);
  const log = page.getByRole('log');
  await expect(log.getByText(peerMessage.text)).toBeVisible();
  const actions = log.getByRole('button', { name: 'Действия с сообщением' });
  const forward = async () => {
    await actions.press('Enter');
    await page.getByRole('menuitem', { name: 'Переслать' }).press('Enter');
    return page.getByRole('dialog', { name: 'Переслать сообщение' });
  };
  return { actions, forward, sending, outgoing: () => outgoing, failRecipients: () => { recipientsError = true; }, clearRecipients: () => { noRecipients = true; } };
}

test('пересылка: список можно обновить после сбоя; при пустом списке есть объяснение', async ({ page }) => {
  const { forward, actions, failRecipients, clearRecipients } = await openChat(page);
  failRecipients();
  const box = await forward();
  await expect(box.getByText('Не удалось загрузить диалоги.')).toBeVisible();
  const retry = box.getByRole('button', { name: 'Повторить' });
  await retry.press('Enter', { timeout: 5000 });
  await expect(box.getByRole('button', { name: second.peerName })).toBeVisible();
  await expect(box.getByRole('region', { name: 'Диалоги для пересылки' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await expect(actions).toBeFocused();
  clearRecipients();
  await forward();
  await expect(box.getByText('Нет доступных диалогов', { exact: true })).toBeVisible();
  await expect(box.getByRole('button', { name: 'Переслать', exact: true })).toBeDisabled();
  await expectNoHorizontalScroll(page);
});

test('пересылка: подтверждённый адресат не меняется во время отправки', async ({ page }) => {
  const { forward, actions, outgoing, sending } = await openChat(page);
  const box = await forward();
  const chosen = box.getByRole('button', { name: second.peerName });
  const alternate = box.getByRole('button', { name: first.peerName });
  await chosen.press('Enter');
  const post = page.waitForRequest((req) => req.method() === 'POST' && req.url().endsWith(`/conversations/${second.id}/messages`));
  await box.getByRole('button', { name: 'Переслать', exact: true }).press('Enter');
  await post;
  try {
    await expect(alternate).toBeDisabled();
    await expect(chosen).toBeDisabled();
    await expect(chosen).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(box).toBeVisible();
  } finally { sending.release(); }
  await expect(box).toBeHidden();
  await expect(actions).toBeFocused();
  expect(outgoing()).toEqual([{ id: second.id, text: `⇢ ${first.peerName}\n${peerMessage.text}` }]);
});

test('десктопное меню сообщения поддерживает стрелки, Escape возвращает фокус', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Мобильные действия открываются в диалоге');
  const { actions } = await openChat(page);
  await actions.press('Enter');
  const menu = page.getByRole('menu', { name: 'Действия с сообщением' });
  const reply = menu.getByRole('menuitem', { name: 'Ответить' });
  const forward = menu.getByRole('menuitem', { name: 'Переслать' });
  await expect(reply).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(forward).toBeFocused({ timeout: 3000 });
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
  expect(outgoing()).toEqual([]);
});
