import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('История ИИ-помощника: черновик остаётся в своём разговоре и исчезает после удаления', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_API_URL), 'Изолированное демо: не удаляем историю общего аккаунта.');
  await login(page, 'student');
  await page.goto('/me/chats/assistant');
  const field = page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' });
  const history = page.getByRole('button', { name: 'История разговоров с ИИ-помощником' });
  const showHistory = async () => {
    if (!(await page.locator('.as-history-list').isVisible())) await history.click();
  };
  const messages = page.locator('.as-thread .tg-text');
  const question = 'Объясни условие задачи';
  const draft = 'Как понять второй шаг?';
  await expect(messages).toHaveCount(1);
  await field.fill(question);
  await field.press('Enter');
  await expect(messages).toHaveCount(3);
  await page.reload();
  await expect(messages.nth(1)).toHaveText(question);
  await expect(page.locator('.as-thread .as-matches')).toHaveCount(0);
  await field.fill(draft);
  await showHistory();
  await page.getByRole('button', { name: 'Новый разговор', exact: true }).click();
  await expect(messages).toHaveCount(1);
  await expect(field).toHaveValue('');
  await expectNoHorizontalScroll(page);

  await showHistory();
  await page.getByRole('button', { name: question, exact: true }).click();
  await expect(messages.nth(1)).toHaveText(question);
  await expect(field).toHaveValue(draft);
  await showHistory();
  const remove = page.getByRole('button', { name: 'Удалить текущий разговор' });
  await remove.click();
  await page.getByRole('button', { name: 'Отмена', exact: true }).click();
  await expect(page.locator('.as-history-list [aria-current=true]')).toHaveText(new RegExp(question));
  await remove.click();
  await page.getByRole('button', { name: 'Удалить разговор', exact: true }).click();
  await expect(messages).toHaveCount(1);
  await expect(field).toHaveValue('');
  await expectNoHorizontalScroll(page);
  await page.reload();
  await expect(messages).toHaveCount(1);
  await showHistory();
  await expect(page.locator('.as-history-list li')).toHaveCount(2);
  await expect(page.locator('.as-history-list')).not.toContainText(question);
});
