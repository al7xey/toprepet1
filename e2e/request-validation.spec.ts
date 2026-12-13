import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('ошибка предмета возвращает ученика к выбору после нажатия «Дальше»', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/requests/new');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Студент').click();
  await button('Домашние задания').click();
  await button('Дальше').click();
  const error = page.getByText('Выберите хотя бы один предмет');
  await expect(error).toBeVisible();
  await expect(error).toBeInViewport();
  await expect(button('Математика')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(button('Математика')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Студент')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Домашние задания')).toHaveAttribute('aria-pressed', 'true');
  for (const chip of await page.locator('.trk-wizard .opt').all()) {
    expect(await chip.evaluate((item) => {
      const box = item.getBoundingClientRect();
      const bounds = item.closest('fieldset')!.getBoundingClientRect();
      return box.height >= 44 && box.left >= bounds.left - 1 && box.right <= bounds.right + 1;
    })).toBe(true);
  }
  await expect(error).toHaveCount(0);
  await button('Дальше').click();
  await expect(button('Выходные')).toBeVisible();
  await button('Опубликовать').click();
  await expect(button('Будни утром')).toBeFocused();
  await expect(page.getByText('Выберите хотя бы одно удобное время')).toBeInViewport();
  await page.goBack();
  await expect(button('Математика')).toHaveAttribute('aria-pressed', 'true');
});
