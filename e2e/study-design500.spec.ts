import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('TRD-322/326/327: прогресс, исправление и повтор без потери фокуса', async ({ page }) => {
  await page.goto('/learn/math/percent/');
  const status = page.locator('.p-study-score');
  await expect(status).toHaveText('Осталось ответить: 1 из 1');
  await page.getByText('130', { exact: true }).click();
  await expect(status).toHaveText('Все ответы выбраны. Можно проверить.');
  const check = page.getByRole('button', { name: 'Проверить', exact: true });
  await check.click();
  await expect(status).toHaveText('Верных ответов: 0 из 1');
  await page.getByText('30', { exact: true }).click();
  await expect(page.getByText(/Правильный ответ:/)).toHaveCount(0);
  await check.click();
  await expect(status).toHaveText('Верных ответов: 1 из 1');
  await page.getByRole('button', { name: 'Пройти ещё раз' }).click();
  await expect(page.getByRole('radio').first()).toBeFocused();
  await expect(check).toBeDisabled();
  await expectNoHorizontalScroll(page);
});

test('TRD-338/371/372/373: длинное условие не обрезается, отмена сохраняет историю', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Демонстрационная история');
  await login(page, 'student');
  await page.goto('/me/chats/assistant');
  await expect(page.locator('.as-thread .tg-text').first()).toBeVisible();
  const field = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
  await expect.poll(() => field.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  await field.fill('Условие задачи');
  await field.press('Shift+Enter');
  await field.pressSequentially('123');
  await expect(field).toHaveValue('Условие задачи\n123');
  await expect.poll(() => field.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  const question = 'а'.repeat(1501);
  await field.fill(question);
  await field.press('Enter');
  await expect(field).toHaveValue(question);
  await expect(field).toHaveAccessibleDescription(/Сократите вопрос.*1501 \/ 1500/);
  const send = page.locator('.as-compose .tg-send');
  await expect(send).toBeDisabled();
  await field.fill(question.slice(0, 1500));
  await expect(send).toBeEnabled();
  await page.getByRole('button', { name: 'История разговоров с ИИ-помощником' }).click();
  const current = page.locator('.as-history-list li[aria-current="true"]');
  await expect(current).toHaveCount(1);
  await expect(page.getByText(/без фото задания/)).toBeVisible();
  await current.getByRole('button', { name: 'Удалить текущий разговор' }).click();
  await expect(page.locator('.as-delete-title')).not.toBeEmpty();
  await page.getByRole('button', { name: 'Отмена', exact: true }).click();
  await expect(current).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('TRD-386: можно исправить длинную почту после запроса ссылки', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Не отправлять настоящие письма');
  await page.goto('/reset-password');
  const email = 'a'.repeat(55) + '@example.invalid';
  const address = page.getByLabel('Почта', { exact: true });
  await address.fill(email);
  await page.getByRole('button', { name: 'Отправить ссылку' }).click();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Изменить почту' }).click();
  await expect(address).toHaveValue(email);
});
