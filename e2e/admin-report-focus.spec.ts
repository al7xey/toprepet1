import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout } from './helpers';

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!!process.env.E2E_API_URL || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(baseURL ?? ''), 'Только локальная демоверсия');
  await login(page, 'student');
  await page.goto('/me/chats/c-1');
  await page.getByRole('button', { name: 'Пожаловаться на диалог' }).click();
  const reason = 'Проверка очереди жалоб по номеру';
  await page.getByLabel('Причина жалобы').fill(reason);
  await page.getByRole('button', { name: 'Отправить жалобу' }).click();
  const receipt = page.getByRole('dialog', { name: 'Жалоба отправлена' });
  await expect(receipt).toBeVisible();
  await logout(page);
  await login(page, 'admin');
  await page.goto('/admin/disputes');
  await page.getByRole('link', { name: 'Жалобы на чаты' }).click();
  await expect(page.getByText('Новая', { exact: true })).toBeVisible();
});

test('После решения последней жалобы фокус возвращается к очереди', async ({ page }) => {
  await page.getByRole('button', { name: 'Взять в работу' }).press('Enter');
  await expect(page.getByText('В работе', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Номер: /)).toBeFocused();
  const decline = page.getByRole('button', { name: 'Не подтвердить' });
  await decline.press('Enter');
  await page.getByRole('dialog').getByRole('button', { name: 'Сохранить решение' }).press('Enter');
  await expect(page.getByText('Жалоб в этом списке пока нет')).toBeVisible();
  await expectNoHorizontalScroll(page);
  await expect(page.getByRole('heading', { name: 'Жалобы на чаты' })).toBeFocused();
});

test('Ответ по жалобе не забирает фокус из поиска', async ({ page }) => {
  const search = page.getByLabel('Номер обращения');
  for (const name of ['Взять в работу', 'Не подтвердить']) {
    const button = page.getByRole('button', { name });
    if (name === 'Не подтвердить') await button.press('Enter');
    const submit = name === 'Не подтвердить' ? page.getByRole('dialog').getByRole('button', { name: 'Сохранить решение' }) : button;
    await submit.evaluate((element) => {
      element.addEventListener('click', () => {
        queueMicrotask(() => document.querySelector<HTMLInputElement>('input[name="id"]')?.focus());
      }, { once: true });
    });
    await submit.press('Enter');
    await expect(button).toHaveCount(0);
    await expect(search).toBeFocused();
  }
});
