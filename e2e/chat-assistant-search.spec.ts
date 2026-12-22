import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

for (const role of ['student', 'tutor'] as const) {
  test('Поиск человеческих диалогов отдельно от ИИ-помощника, ' + role, async ({ page }) => {
    await login(page, role);
    await page.goto(role === 'student' ? '/me/chats' : '/tutor/chats');
    const field = page.getByLabel('Поиск диалогов по имени или последнему сообщению', { exact: true });
    const row = page.locator('.tg-rows .as-row');
    const other = page.locator('.tg-rows .tg-row:not(.as-row)').first();
    const empty = page.getByText('Диалоги не найдены.', { exact: true });
    await expect(other).toBeVisible();
    const name = await other.locator('b').innerText();
    await field.fill('ИИ-помощник');
    await expect(row).toHaveCount(0);
    await expect(empty).toBeVisible();
    await field.fill(name);
    await expect(other.locator('b')).toHaveText(name);
    await expect(row).toHaveCount(0);
    await field.fill('неттакогодиалога');
    await expect(empty).toBeVisible();
    await page
      .getByRole('button', { name: 'Показать все диалоги' })
      .press('Enter');
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
    await field.fill('ещё');
    await page
      .getByRole('button', { name: 'Очистить', exact: true })
      .press('Enter');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');
    await expect(other).toBeVisible();
    if (role === 'student') {
      await page.goto('/me/chats/assistant');
      await expect(page).toHaveURL(/\/me\/chats\/assistant$/);
      await page.reload();
      await expect(
        page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' }),
      ).toBeVisible();
    }
    await expectNoHorizontalScroll(page);
  });
}
