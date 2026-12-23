import { expect, test } from '@playwright/test';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const [width, height] of [[320,568],[390,844],[768,1024],[1024,768],[1440,900]]) {
  test.describe(`Первый экран анкеты · ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: width <= 390, hasTouch: width <= 390 });
    test('связь видна полностью, открывает чат выбранного преподавателя, описание не потеряно', async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Каждый размер задан явно');
      for (const id of ['anna-sokolova', 'maria-lebedeva']) {
        await page.goto('/teachers/' + id + '/');
        const write = page.getByRole('button', { name: 'Написать', exact: true });
        await expect(page.locator('#tutor-name')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await expect(write).toBeInViewport({ ratio: 1 });
        // WebKit's DOM rect can be expressed in the unzoomed element space.
        // Hit-test the same viewport point the real mouse/touch below will use.
        const rect = (await write.boundingBox())!;
        const middle = {x:rect.x+rect.width/2, y:rect.y+rect.height/2};
        expect(rect.height).toBeGreaterThanOrEqual(44);
        expect(await write.evaluate((el, point) =>
          el.contains(document.elementFromPoint(point.x,point.y)), middle)).toBe(true);
        const intro = page.locator('.trh-pf-intro');
        await expect(intro).toHaveCount(1);
        if (width <= 390) {
          expect((await intro.boundingBox())!.y).toBeGreaterThan(middle.y);
          await page.touchscreen.tap(middle.x,middle.y);
        } else {
          await page.mouse.click(middle.x,middle.y);
        }
        await expect(page).toHaveURL(u=>u.pathname==='/me/chats/new'&&u.searchParams.get('tutor')===id);
        await page.getByLabel('Ваше сообщение').fill('Хочу уточнить расписание.');
        await page.getByRole('button',{name:'Войти и продолжить'}).click();
        await expect(page).toHaveURL(/\/login\?next=/);
        const next=new URL(new URL(page.url()).searchParams.get('next')!,page.url());
        expect(next.pathname).toBe('/me/chats/new');expect(next.searchParams.get('tutor')).toBe(id);
        expect(next.searchParams.get('draft')).toBeTruthy();
      }
    });
  });
}
