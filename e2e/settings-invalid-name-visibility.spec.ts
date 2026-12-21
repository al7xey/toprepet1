import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('ошибка имени возвращает полностью видимое поле даже после прокрутки', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone' || Boolean(process.env.E2E_API_URL), 'Изолированный сенсорный прогон');
  await page.setViewportSize({ width: 320, height: 480 });
  await login(page, 'tutor');
  await page.locator('.trk-tabbar a[href$="/tutor/account"]').tap();
  await page.getByRole('link', { name: 'Настройки', exact: true }).tap();
  await page.getByRole('button', { name: 'Личные данные', exact: true }).tap();
  const name = page.getByRole('textbox', { name: 'Имя', exact: true });
  await name.fill(' ');
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  const error = page.getByText('Введите имя', { exact: true });
  await expect(error).toBeVisible();
  await expect(name).toBeFocused();

  // A scroll can hide part of an input without changing keyboard focus.
  await name.evaluate(element => window.scrollBy({ top: element.getBoundingClientRect().top + 14, behavior: 'instant' }));
  expect(await name.evaluate(element => element.getBoundingClientRect().top)).toBeLessThan(0);
  await page.keyboard.press('Enter');
  await expect(name).toHaveAccessibleDescription('Введите имя');
  await expect(name).toBeFocused();
  for (const element of [name, error]) {
    await expect.poll(() => element.evaluate(node => {
      const { left, width, top, bottom } = node.getBoundingClientRect();
      const x = left + width / 2;
      return [top + 2, bottom - 2].every(y => node.contains(document.elementFromPoint(x, y)));
    })).toBe(true);
  }
  await name.fill('Тестовый репетитор');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Настройки', exact: true })).toBeVisible();
});
