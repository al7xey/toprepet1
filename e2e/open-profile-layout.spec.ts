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

    test('TRD-458: при 200% текста даты, время и цена не распадаются на цифры', async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Размеры заданы явно');
      await page.clock.setFixedTime(new Date('2029-01-15T10:00:00Z'));
      await page.goto('/teachers/anna-sokolova/');
      const calendar = page.getByRole('region', { name: 'Расписание занятий' });
      const time = calendar.locator('.slot').first();
      await expect(time).toBeVisible();
      await expect(page.locator('.trh-pf-booking .trk-price-xl')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);

      // Имитируем увеличение именно текста, без изменения ширины окна.
      await page.locator('.trh-pf *').evaluateAll(nodes => {
        const labels = nodes.filter(el => Array.from(el.childNodes).some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()));
        const sizes = labels.map(el => parseFloat(getComputedStyle(el).fontSize));
        labels.forEach((el, i) => (el as HTMLElement).style.setProperty('font-size', sizes[i] * 2 + 'px', 'important'));
      });
      const broken = await page.locator('.trh-pf :is(.date b, .slot, .trk-price-xl, .rowline > .tn, .rowline > .u-ok)').evaluateAll(nodes =>
        nodes.filter(el => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const box = el.closest('button') ?? el;
          return range.getClientRects().length > 1 || box.scrollWidth > box.clientWidth + 1;
        }).map(el => el.textContent),
      );
      expect(broken).toEqual([]);
      const small = await calendar.locator('.date, .slot').evaluateAll(nodes =>
        nodes.some(el => el.clientWidth < 44 || el.clientHeight < 44),
      );
      expect(small).toBe(false);
      await calendar.getByRole('tab', { selected: true }).press('Tab');
      await expect(time).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(time).toHaveAttribute('aria-pressed', 'true');
      await expectNoHorizontalScroll(page);
    });
  });
}
