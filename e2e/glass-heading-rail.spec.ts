import { expect, test, type Page } from '@playwright/test';
import { login } from './helpers';

async function heading(page: Page, path: string, name: string) {
  await page.goto(path);
  const title = page.getByRole('heading', { name, exact: true, level: 1 });
  await expect(title).toBeVisible();
  const box = (await title.boundingBox())!;
  const main = (await page.locator('.trk-app main').boundingBox())!;
  expect(Math.abs(box.x - main.x), 'заголовок на левой оси рабочей области').toBeLessThan(2);
  return box;
}

for (const width of [320, 390, 980, 1440]) {
  test('стеклянная сетка: заголовок кабинета не смещается на ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await login(page, 'student');
    const start = await heading(page, '/me/account', 'Профиль');
    const settings = await heading(page, '/me/account/settings', 'Настройки');
    expect(Math.abs(settings.x - start.x)).toBeLessThan(2);
    expect(Math.abs(settings.y - start.y)).toBeLessThan(2);
    const back = page.locator('main .trk-pagehead .trk-back');
    await expect(back).toBeVisible();
    const backBox = (await back.boundingBox())!;
    expect(backBox.width).toBeGreaterThanOrEqual(44);
    expect(backBox.x).toBeGreaterThan(settings.x);
    await back.focus();
    await expect(back).toBeFocused();
  });

  test('стеклянная сетка: меню не сдвигает заголовок в админке на ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await login(page, 'admin');
    const disputes = await heading(page, '/admin/disputes', 'Споры');
    const profiles = await heading(page, '/admin/profiles', 'Анкеты репетиторов');
    expect(Math.abs(profiles.y - disputes.y)).toBeLessThan(2);
    const menu = page.locator('.trk-pagehead summary[aria-label="Администратор"]');
    await expect(menu).toBeVisible();
    await menu.click();
    await expect(page.getByRole('button', { name: 'Выйти', exact: true })).toBeVisible();
  });
}
