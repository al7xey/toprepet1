import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

for (const role of ['student', 'tutor'] as const) {
  test('Поиск диалогов: ИИ-помощник и собеседники, ' + role, async ({ page }) => {
    await login(page, role);
    await page.goto(role === 'student' ? '/me/chats' : '/tutor/chats');
    const field = page.getByLabel('Поиск по сообщениям', { exact: true });
    const row = page.locator('.tg-rows .as-row');
    const other = page.locator('.tg-rows .tg-row:not(.as-row)').first();
    const empty = page.getByText('Диалоги не найдены.', { exact: true });
    await expect(other).toBeVisible();
    const name = await other.locator('b').innerText();
    await field.fill('ИИ-помощник');
    await expect(row).toHaveCount(role === 'student' ? 1 : 0);
    await expect(empty).toHaveCount(role === 'student' ? 0 : 1);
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
      await field.fill('ИИ');
      await expect(row).toBeVisible();
      await expect(row).toBeInViewport({ ratio: 0.999 });
      await expectNoHorizontalScroll(page);
      await row.press('Enter');
      await expect(page).toHaveURL(/\/me\/chats\/assistant$/);
      await page.reload();
      await expect(
        page.getByRole('textbox', { name: 'Сообщение ИИ-помощнику' }),
      ).toBeVisible();
    }
    await expectNoHorizontalScroll(page);
  });
}
