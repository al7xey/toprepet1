import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

test('ИИ-помощник: после отказа сервиса можно повторить вопрос без потери текста', async ({ page }) => {
  const api = process.env.E2E_API_URL;
  test.skip(!api, 'Требуется HTTP-сборка; ответы подменены локально.');
  const question = '  Почему 3 × 3 = 9?\nОбъясни по шагам.  ';
  const thread = { id: 'qa', title: 'Проверка' };
  const msg = (id: string, role: string, text: string) => ({ id, role, text, tutors: [], at: new Date().toISOString() });
  const messages = [msg('1', 'assistant', 'Задайте вопрос')];
  let resume!: () => void;
  const waiting = new Promise<void>(resolve => { resume = resolve; });
  const sent: string[] = [];
  await page.route(api + '/**', async route => {
    const path = route.request().url().slice(api!.length);
    if (path === '/auth/me') return route.fulfill({ json: { id: 's', name: 'Тест', role: 'student', email: 'a@example.invalid', emailVerified: true, onboarded: true, timezone: 'Europe/Moscow' } });
    if (path === '/assistant/status') return route.fulfill({ json: { photo: false } });
    if (path === '/assistant/threads') return route.fulfill({ json: [thread] });
    if (path === '/assistant/threads/qa') return route.fulfill({ json: { thread, messages } });
    if (path === '/assistant/threads/qa/messages') {
      sent.push(route.request().postDataJSON().text);
      if (sent.length === 1) {
        await waiting;
        return route.fulfill({ status: 503, json: { message: 'Сервис временно недоступен. Повторите отправку.' } });
      }
      const reply = [msg('2', 'user', sent[1]), msg('3', 'assistant', 'Сложите три тройки.')];
      messages.push(...reply);
      return route.fulfill({ json: { thread, messages: reply } });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto('/me/chats/assistant');
  const field = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
  await expect(page.getByText('Задайте вопрос', { exact: true })).toBeVisible();
  await field.fill(question);
  await field.press('Enter');
  await expect(page.getByText('Готовим ответ…')).toBeVisible();
  await page.keyboard.type('x');
  await page.keyboard.press('Enter');
  resume();
  const error = page.getByText('Сервис временно недоступен.', { exact: false });
  await expect(error).toBeInViewport();
  await expect(field).toHaveValue('x');
  const swap = page.getByRole('button', { name: 'Другой черновик' });
  await expect(swap).toBeInViewport();
  await swap.press('Enter');
  await expect(field).toHaveValue(question);
  await expect(field).toBeEditable();
  await expect(field).toBeFocused();
  await expectNoHorizontalScroll(page);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Сложите три тройки.')).toBeInViewport();
  await expect(error).toBeHidden();
  await expect(field).toHaveValue('x');
  await expect(swap).toBeHidden();
  await page.reload();
  await expect(page.getByText('Сложите три тройки.')).toBeInViewport();
  await expect(page.locator('.as-thread .tg-text')).toHaveCount(3);
  expect(sent).toEqual([question.trim(), question.trim()]);
});
