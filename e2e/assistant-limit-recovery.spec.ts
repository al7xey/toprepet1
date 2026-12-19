import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

for (const sameQuestion of [true, false]) {
  const title = sameQuestion
    ? 'TRD-369: после приёма фото не показываем старое предупреждение о лимите'
    : 'TRD-369: приём фото не стирает отказ и черновик другого вопроса';
  test(title, async ({ page }) => {
    const api = process.env.E2E_API_URL;
    test.skip(!api, 'Нужна HTTP-сборка; ответы подменены локально.');
    const question = 'Как найти площадь квадрата?';
    const limit = 'Лимит помощника на этот час исчерпан. Попробуйте позже.';
    const failure = sameQuestion ? limit : 'Сообщение не отправлено. Повторите отправку.';
    let resume!: () => void;
    const waiting = new Promise<void>(resolve => { resume = resolve; });
    const thread = { id: 'qa', title: 'Проверка' };
    const msg = (id: string, role: string, text: string) => ({ id, role, text, tutors: [], at: '2026-01-05T14:00:00Z' });
    const messages = [msg('1', 'assistant', 'Задайте вопрос')];
    const reply = [msg('2', 'user', 'Фото задания'), msg('3', 'assistant', 'Умножьте длину стороны на саму себя.')];
    const posts: string[] = [];
    await page.route(api + '/**', async route => {
      const path = route.request().url().slice(api!.length);
      if (path === '/auth/me') return route.fulfill({ json: { id: 's', name: 'Тест', role: 'student', email: 'a@example.invalid', emailVerified: true, onboarded: true, timezone: 'Europe/Moscow' } });
      if (path === '/assistant/status') return route.fulfill({ json: { photo: true, ai: true } });
      if (path === '/assistant/threads') return route.fulfill({ json: [thread] });
      if (path === '/assistant/threads/qa') return route.fulfill({ json: { thread, messages } });
      if (path === '/assistant/threads/qa/messages') {
        posts.push('text');
        if (!sameQuestion && posts.length === 1) {
          await waiting;
          return route.fulfill({ status: 503, json: { message: failure } });
        }
        return route.fulfill({ status: 429, json: { message: limit, code: 'throttled' } });
      }
      if (path === '/assistant/threads/qa/photo') {
        posts.push('photo');
        // Both requests share the account limit; only the second photo attempt is in a new hour.
        if (posts.length === 2) return route.fulfill({ status: 429, json: { message: limit, code: 'throttled' } });
        return route.fulfill({ status: 202, json: { id: 'photo-1' } });
      }
      if (path === '/assistant/threads/qa/photo/photo-1') {
        messages.push(...reply);
        return route.fulfill({ json: { messages: reply } });
      }
      return route.fulfill({ json: [] });
    });
    await page.goto('/me/chats/assistant');
    const field = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
    await expect(page.getByText('Задайте вопрос', { exact: true })).toBeVisible();
    const other = 'Как найти периметр?';
    await field.fill(sameQuestion ? question : other);
    await field.press('Enter');
    if (!sameQuestion) {
      await expect(page.getByText('Готовим ответ…')).toBeVisible();
      await field.fill(question);
      resume();
    }
    const error = page.locator('.as-compose').getByText(failure);
    await expect(error).toBeInViewport();
    await expect(field).toHaveValue(question);
    await expectNoHorizontalScroll(page);
    const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1]);
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Прикрепить фото задания' }).press('Enter'),
    ]);
    await chooser.setFiles({ name: 'square.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await expect(page.getByLabel('Подпись к фото')).toHaveValue(question);
    const send = page.getByRole('button', { name: 'Отправить фото', exact: true });
    await expect(send).toBeEnabled();
    await send.press('Enter');
    await expect(page.getByRole('dialog').getByText(limit)).toBeVisible();
    await expect(error).toBeAttached();
    await expect(page.getByLabel('Подпись к фото')).toHaveValue(question);
    await send.press('Enter');
    const answer = page.getByText(reply[1].text);
    await expect(answer).toBeInViewport();
    await expect(field).toHaveValue('');
    if (sameQuestion) {
      await expect(error).toBeHidden();
    } else {
      await expect(error).toBeInViewport();
      await page.getByRole('button', { name: 'Другой черновик' }).press('Enter');
      await expect(field).toHaveValue(other);
    }
    await expectNoHorizontalScroll(page);
    await page.reload();
    await expect(answer).toBeInViewport();
    await expect(page.locator('.as-thread .tg-text')).toHaveCount(3);
    await field.fill('А как найти периметр?');
    await field.press('Enter');
    await expect(page.getByText(limit)).toBeInViewport();
    await expect(field).toHaveValue('А как найти периметр?');
    expect(posts).toEqual(['text', 'photo', 'photo', 'text']);
  });
}
