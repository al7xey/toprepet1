import { expect, test, type Page } from '@playwright/test';
import { login, expectNoHorizontalScroll } from './helpers';

if(process.env.E2E_NEW_BROWSER==='webkit')test.use({browserName:'webkit'});

async function heading(page: Page, path: string, name: string, checkAxis=true) {
  await page.goto(path);
  const title = page.getByRole('heading', { name, exact: true, level: 1 });
  await expect(title).toBeVisible();
  const box = (await title.boundingBox())!;
  const main = (await page.locator('.trk-app main').boundingBox())!;
  if(checkAxis) expect(Math.abs(box.x - main.x), 'заголовок на левой оси рабочей области').toBeLessThan(2);
  return box;
}

for (const width of [320, 390, 980, 1440]) {
  test('стеклянная сетка: заголовок кабинета не смещается на ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await login(page, 'student');
    const start = await heading(page, '/me/account', 'Профиль');
    const settings = await heading(page, '/me/account/settings', 'Настройки', false);

    expect(Math.abs(settings.y - start.y)).toBeLessThan(2);
    const back = page.locator('main .trk-pagehead .trk-back');
    await expect(back).toBeVisible();
    const backBox = (await back.boundingBox())!;
    expect(backBox.width).toBeGreaterThanOrEqual(44);
    expect(backBox.x + backBox.width).toBeLessThan(settings.x);
    expect(Math.abs(backBox.x - start.x)).toBeLessThan(2);
    await back.focus();
    await expect(back).toBeFocused();
  });

  test('стеклянная сетка: меню не сдвигает заголовок в админке на ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await login(page, 'admin');
    const disputes = await heading(page, '/admin/disputes', 'Споры');
    const profiles = await heading(page, '/admin/profiles', 'Анкеты репетиторов');
    expect(Math.abs(profiles.y - disputes.y)).toBeLessThan(2);
    const menu = page.getByLabel('Администратор', {exact:true});
    await expect(menu).toBeVisible();
    const menuBox = (await menu.boundingBox())!;
    expect(Math.min(menuBox.width,menuBox.height)).toBeGreaterThanOrEqual(44);
    if(width<=760) expect(menuBox.y).toBeCloseTo(profiles.y,0);
    await menu.press('Enter');
    const exit=page.getByRole('button', {name:'Выйти',exact:true});
    await expect(exit).toBeVisible();
    await expect(exit).toBeInViewport({ratio:1});
    if(width<=760){
      const metrics=page.getByRole('link',{name:'Метрики',exact:true});
      await expect(metrics).toBeVisible();
      await metrics.click();
      await expect(page).toHaveURL(/admin\/metrics/);
      await page.goto('/admin/profiles');
      await menu.click();
      await expect(exit).toBeVisible();
    }
    await page.keyboard.press('Escape');
    await expect(exit).toBeHidden();
    await expect(menu).toBeFocused();
    if(width<=760){
      // A later document page has two distinct actions, not one overlaid row.
      await page.goto('/admin/documents?cursor=synthetic-next');
      const controls=page.locator('.trk-pagehead-actions > button:visible');
      await expect(controls).toHaveCount(2);
      const boxes=await Promise.all((await controls.all()).map(el=>el.boundingBox()));
      expect(boxes).toHaveLength(2);
      expect(boxes[1]!.y).toBeGreaterThanOrEqual(boxes[0]!.y+boxes[0]!.height);
      await expectNoHorizontalScroll(page);
    }
    await menu.click();
    await exit.click();
    await expect(page).not.toHaveURL(/admin\//);
  });
}
