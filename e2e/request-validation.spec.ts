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

test('после открытия второго шага без данных выбор предмета не пропускает уровень и цель', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/me/requests/new?step=2');
  await expect(page).toHaveURL(/\/me\/requests\/new$/);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Математика').press('Enter');
  await expect(button('Математика')).toHaveAttribute('aria-pressed', 'true');
  await button('Дальше').click();
  await expect(button('Дошкольник')).toBeFocused();
  await expect(page.getByText('Укажите, кто будет заниматься')).toBeInViewport();
  await button('Студент').press('Enter');
  await button('Домашние задания').press('Enter');
  await button('Дальше').click();
  await expect(button('Выходные')).toBeVisible();
});

test('неполный черновик возвращается к цели, заполненный сохраняет второй шаг', async ({ page }) => {
  await login(page, 'student');
  await page.evaluate(() => sessionStorage.setItem('toprepet-request-draft', JSON.stringify({
    picked: ['Математика'], level: 'Студент', goals: [], custom: '', customGoal: '',
    budget: [null, null], schedule: ['Выходные'], description: 'Повторить уравнения',
  })));
  await page.goto('/me/requests/new?step=2');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(button('Математика')).toHaveAttribute('aria-pressed', 'true');
  await button('Домашние задания').press('Enter');
  await button('Дальше').click();
  await expect(button('Выходные')).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.getByLabel('Описание задачи')).toHaveValue('Повторить уравнения');
  await expect(button('Выходные')).toHaveAttribute('aria-pressed', 'true');
});
