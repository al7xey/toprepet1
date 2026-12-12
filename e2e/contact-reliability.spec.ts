import { expect, test } from '@playwright/test';
import { login, logout } from './helpers';

test('при медленной отправке новый черновик остаётся в поле и неизвестное присутствие скрыто', async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.setTimeout.bind(window);
    Object.defineProperty(window, 'setTimeout', { value: (handler: TimerHandler, delay?: number, ...args: unknown[]) => original(handler, delay === 150 ? 1600 : delay, ...args) });
  });
  await login(page, 'student');
  await page.goto('/me/chats/c-1');
  const box = page.getByLabel('Сообщение', { exact: true });
  const button = page.getByRole('button', { name: 'Отправить', exact: true });
  await box.fill('Первое сообщение для проверки');
  await button.click();
  await expect(button).toBeDisabled();
  await box.fill('Второй черновик во время отправки');
  await expect(page.locator('.tg-thread').getByText('Первое сообщение для проверки', { exact: true })).toBeVisible();
  await expect(box).toHaveValue('Второй черновик во время отправки');
  await expect(page.locator('.tg-peer').getByText('не в сети', { exact: true })).toHaveCount(0);
  await button.click();
  await expect(page.locator('.tg-thread').getByText('Второй черновик во время отправки', { exact: true })).toHaveCount(1);
  await expect(box).toHaveValue('');
});

test('ответ вне экрана и неактивная вкладка не отмечаются просмотром', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(document, 'hasFocus', { value: () => sessionStorage.getItem('tr-chat-active') === 'yes' });
  });
  await login(page, 'student');
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('toprepet-mock-v5')!);
    for (let n = 0; n < 36; n++) state.messages.push({
      id: 'check-visibility-' + n, conversationId: 'c-1', authorId: 'u-tutor',
      kind: 'text', text: 'Контрольное сообщение ' + n, read: false,
      at: new Date(Date.now() - (36 - n) * 1000).toISOString(),
    });
    localStorage.setItem('toprepet-mock-v5', JSON.stringify(state));
  });
  await page.goto('/me/chats/c-1');
  const last = page.getByText('Контрольное сообщение 35', { exact: true });
  const persistedRead = (n: number) => page.evaluate((id) => {
    const state = JSON.parse(localStorage.getItem('toprepet-mock-v5')!);
    return state.messages.find((m: { id: string }) => m.id === id).read;
  }, 'check-visibility-' + n);
  await expect(last).toBeInViewport();
  expect(await persistedRead(35)).toBe(false);
  await page.locator('.tg-thread').evaluate((node) => { node.scrollTop = 0; });
  await expect(last).not.toBeInViewport();
  await page.evaluate(() => {
    sessionStorage.setItem('tr-chat-active', 'yes');
    window.dispatchEvent(new Event('focus'));
  });
  await expect.poll(() => persistedRead(0)).toBe(true);
  expect(await persistedRead(35)).toBe(false);
  await page.locator('.tg-thread').evaluate((node) => { node.scrollTop = node.scrollHeight; });
  await expect.poll(() => persistedRead(35)).toBe(true);
});

test('две стороны подают жалобу, модератор находит её по номеру и сохраняет решение', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/chats/c-1');
  await page.getByRole('button', { name: 'Пожаловаться на диалог' }).click();
  await page.getByLabel('Причина жалобы').fill('Контрольная жалоба ученика');
  await page.getByText('Также заблокировать отправку сообщений', { exact: false }).click();
  await page.getByRole('button', { name: 'Отправить жалобу' }).click();
  const receipt = page.getByRole('dialog', { name: 'Жалоба отправлена' });
  await expect(receipt).toBeVisible();
  const caseId = await receipt.locator('p b').innerText();
  await receipt.getByRole('button', { name: 'Готово' }).click();
  await expect(page.getByText('Диалог заблокирован: писать в него нельзя.')).toBeVisible();
  await logout(page);
  await login(page, 'tutor');
  await page.goto('/tutor/chats/c-1');
  await expect(page.getByLabel('Сообщение', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Пожаловаться на диалог' }).click();
  await page.getByLabel('Причина жалобы').fill('Контрольная жалоба репетитора');
  await page.getByRole('button', { name: 'Отправить жалобу' }).click();
  await expect(page.getByRole('dialog', { name: 'Жалоба отправлена' })).toBeVisible();
  await logout(page);
  await login(page, 'admin');
  await page.goto('/admin/disputes');
  await page.getByRole('link', { name: 'Жалобы на чаты' }).click();
  await expect(page.getByText('Контрольная жалоба репетитора')).toBeVisible({ timeout: 20000 });
  await page.getByLabel('Номер обращения').fill(caseId);
  await page.getByRole('button', { name: 'Найти' }).click();
  await expect(page.getByText('Контрольная жалоба ученика')).toBeVisible();
  await expect(page.getByText('Контрольная жалоба репетитора')).toHaveCount(0);
  await page.getByRole('button', { name: 'Взять в работу' }).click();
  await page.getByRole('button', { name: 'Не подтвердить' }).click();
  await expect(page.getByText('Нарушение не подтверждено', { exact: false })).toBeVisible();
});
