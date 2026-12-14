import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const viewport of [
  { width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 },
  { width: 1024, height: 768 }, { width: 1440, height: 900 },
]) {
  test.describe(`Открытая анкета · ${viewport.width}px`, () => {
    test.use({ viewport, hasTouch: viewport.width < 500, isMobile: viewport.width < 500 });

    test('TRD-154/155: знакомство с преподавателем и доступ к расписанию', async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Размеры заданы явно');
      await page.goto('/teachers/');
      await page.locator('a.tutor-card').filter({ hasText: 'Анна Соколова' }).click();
      await expect(page.getByRole('heading', { name: 'Анна Соколова', level: 1 })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expectNoHorizontalScroll(page);

      const contact = page.getByRole('button', { name: 'Написать', exact: true });
      const schedule = page.getByRole('region', { name: 'Расписание занятий' });
      await expect(contact).toBeInViewport({ ratio: 1 });
      const action = (await contact.boundingBox())!;
      expect(action.height).toBeGreaterThanOrEqual(44);
      if (viewport.height >= 720) {
        const intro = (await page.locator('.trh-pf-intro').boundingBox())!;
        expect(action.y).toBeGreaterThanOrEqual(intro.y + intro.height + 12);
      }

      if (viewport.width <= 1080) {
        const jump = page.getByRole('button', { name: 'Расписание', exact: true });
        await expect(jump).toBeInViewport({ ratio: 1 });
        expect(Math.abs((await jump.boundingBox())!.y - action.y)).toBeLessThan(4);
        await jump.click();
        await expect(schedule).toBeFocused();
      } else {
        expect(action.width).toBeLessThan(240);
        const photo = (await page.locator('.trh-pf-photo').boundingBox())!;
        expect(photo.y).toBeCloseTo((await page.locator('.trh-pf-scheduling').boundingBox())!.y, 0);
      }
      await expect(schedule).toBeInViewport();
      const lesson = page.getByRole('link', { name: 'Записаться на урок', exact: true });
      await expect(lesson).toHaveAttribute('href', /kind=regular/);
      await expect(lesson).toHaveCSS('color', 'rgb(255, 255, 255)');
    });
  });
}
