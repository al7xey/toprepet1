import { expect, test } from '@playwright/test';
import { ACCOUNTS, expectNoHorizontalScroll, login } from './helpers';

for (const role of ['student', 'tutor'] as const) {
  test(`${role}: отклонённое сообщение можно исправить после возврата в диалог`, async ({ page }) => {
    await login(page, role);
    const chats = role === 'student' ? '/me/chats' : '/tutor/chats';
    await page.goto(chats + '/c-1');
    const box = page.getByLabel('Сообщение', { exact: true });
    const error = page.locator('.tg-compose').getByText(/Телефоны, ссылки/);
    const rejected = 'Обсудим задачу https://example.invalid';
    const back = page.locator('.tg-head .tg-back');
    const open = (id: string) => page.locator(`.tg-rows a[href$="/chats/${id}"]`).click();

    await box.fill(rejected);
    await box.press('Enter');
    await expect(error).toBeVisible();
    await expect(box).toHaveValue(rejected);
    await back.click();
    if (role === 'student') {
      await open('c-2');
      await expect(box).toHaveValue('');
      await expect(error).toHaveCount(0);
      await box.fill('Другой разговор');
      await back.click();
    }
    await open('c-1');
    await expect(box).toHaveValue(rejected);
    await expect(error).toBeVisible();
    const corrected = 'Обсудим задачу на уроке?';
    await box.fill(corrected);
    await box.press('Enter');
    const sent = page.getByRole('log').getByText(corrected, { exact: true });
    await expect(sent).toHaveCount(1);
    await expect(box).toHaveValue('');
    await expect(error).toHaveCount(0);
    await expectNoHorizontalScroll(page);
    await back.click();
    await open('c-1');
    await expect(sent).toHaveCount(1);
    await expect(box).toHaveValue('');
    if (role === 'student') {
      await back.click();
      await open('c-2');
      await expect(box).toHaveValue('Другой разговор');
    }
  });
}

test('смена экрана при медленном ответе не разрешает дубль и не стирает следующий текст', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Управляем моментом ответа демонстрационного чата');
  await login(page, 'student');
  await page.goto('/me/chats/c-1');
  const box = page.getByLabel('Сообщение', { exact: true });
  const button = page.getByRole('button', { name: 'Отправить', exact: true });
  const first = 'Подойдёт четверг?';
  const next = 'Можно и в пятницу';
  await box.fill(first);
  // Мок записывает сообщение сразу, а ответ возвращает через 150 мс.
  // Отпускаем его явно, только после повторного открытия диалога.
  await page.evaluate(() => {
    const original = window.setTimeout.bind(window);
    Object.defineProperty(window, 'setTimeout', { value: (handler: TimerHandler, delay?: number, ...args: unknown[]) => {
      if (delay !== 150 || typeof handler !== 'function') return original(handler, delay, ...args);
      window.addEventListener('release-chat-response', () => handler(...args), { once: true });
      return 0;
    } });
  });
  await box.press('Enter');
  await expect(button).toBeDisabled();
  await page.locator('.tg-head .tg-back').click();
  await page.locator('.tg-rows a[href$="/chats/c-1"]').click();
  await expect(box).toHaveValue(first);
  await expect(button).toBeDisabled();
  await box.press('Enter');
  await box.fill(next);
  await page.evaluate(() => window.dispatchEvent(new Event('release-chat-response')));
  await expect(button).toBeEnabled();
  await expect(box).toHaveValue(next);
  await expect(page.getByRole('log').getByText(first, { exact: true })).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole('log').getByText(first, { exact: true })).toHaveCount(1);
  await expect(box).toHaveValue('');
});

test('вход из закрытого чата и выход: при повторном входе старый черновик не появляется', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(page.url() + ': ' + error.message));
  const signIn = async () => {
    await page.getByLabel('Почта', { exact: true }).fill(ACCOUNTS.student);
    await page.getByLabel('Пароль', { exact: true }).fill('demo');
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
  };
  await page.goto('/me/chats/c-1');
  await expect(page).toHaveURL(/\/login\?next=/);
  await signIn();
  const box = page.getByLabel('Сообщение', { exact: true });
  await box.fill('Текст только на время входа');
  const started = await page.evaluate(() => performance.timeOrigin);
  await page.locator('.tg-head .tg-back').click();
  await page.locator('a[href="/me/account"]:visible').first().click();
  await page.getByRole('link', { name: 'Настройки', exact: true }).click();
  await page.getByRole('button', { name: 'Выйти', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Выйти', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole('link', { name: 'Войти', exact: true }).first().click();
  await signIn();
  await page.locator('a[href="/me/chats"]:visible').first().click();
  await page.locator('.tg-rows a[href$="/chats/c-1"]').click();
  await expect(box).toHaveValue('');
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(started);
  expect(pageErrors).toEqual([]);
});
