import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test.describe('Десктоп: все действия каталога помещаются', () => {
  test.skip(({ isMobile }) => isMobile, 'Десктоп без эмуляции телефона');
  for (const width of [961, 1024, 1101, 1280, 1440, 1920]) {
    test(`фильтры и переход к готовым помочь на ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/teachers/');
      const filters = page.getByRole('region', { name: 'Фильтры каталога' });
      const ready = filters.getByRole('link', { name: 'Готовы помочь сейчас' });
      await expect(ready).toBeVisible();
      await expect(page.getByRole('region', { name: 'Преподаватели', exact: true })).toHaveAttribute('aria-busy', 'false');
      await page.evaluate(() => document.fonts.ready);
      if (width === 1440 && process.env.E2E_CATALOG_SHOT) {
        await page.screenshot({ path: testInfo.outputPath('filters.png') });
      }
      const geometry = await filters.evaluate(el => {
        const bar = el.getBoundingClientRect();
        const controls = [...el.querySelectorAll('button, a[href]')].map(control => {
          const box = control.getBoundingClientRect();
          return { name: control.getAttribute('aria-label') || control.textContent, width: box.width, height: box.height, top: box.top,
            clipped: box.left < bar.left - 1 || box.right > Math.min(bar.right, innerWidth) + 1 };
        });
        return { overflows: el.scrollWidth - el.clientWidth, controls };
      });
      expect(geometry.controls.map(x => x.name)).toHaveLength(6);
      expect(geometry.controls.filter(x => x.clipped)).toEqual([]);
      expect(geometry.overflows).toBeLessThanOrEqual(1);
      expect(geometry.controls.every(x => x.width >= 44 && x.height >= 44)).toBe(true);
      if (width >= 1280) expect(new Set(geometry.controls.map(x => Math.round(x.top))).size).toBe(1);
      await expectNoHorizontalScroll(page);

      await filters.getByRole('button', { name: 'Цена', exact: true }).press('Enter');
      await expect(page.getByRole('dialog', { name: 'Цена', exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(filters.getByRole('button', { name: 'Цена', exact: true })).toBeFocused();
      await ready.press('Enter');
      await expect(page).toHaveURL(/\/ready\/?$/);
    });
  }
});
