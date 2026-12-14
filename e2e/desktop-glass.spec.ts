import { expect, test } from '@playwright/test';

test.describe('Desktop Liquid Glass: public entry', () => {
  test.skip(({ isMobile }) => isMobile, 'This desktop redesign starts at 961 px.');
  for (const width of [961, 980, 1280, 1440, 1920]) {
    test(`wide shell, clear search and compact portraits at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      const main = page.getByRole('main');
      const heading = main.getByRole('heading', { level: 1 });
      const search = main.getByRole('search');
      const submit = search.getByRole('button', { name: 'Найти репетитора' });
      await expect(heading).toBeVisible();
      await expect(submit.locator('svg')).toBeHidden();
      await expect(main.locator('.sky-topics')).toBeHidden();
      await expect(main.getByRole('link', { name: 'Все анкеты' })).toBeVisible();
      await expect(main.getByRole('link', { name: 'Разборы заданий' })).toBeVisible();

      const metrics = await page.evaluate(() => {
        const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        return {
          scroll: document.documentElement.scrollWidth,
          viewport: document.documentElement.clientWidth,
          main: rect('#main'),
          header: rect('.trh-public-nav > header'),
          headingSize: parseFloat(getComputedStyle(document.querySelector('h1')!).fontSize),
          searchFill: getComputedStyle(document.querySelector('.sky-search button')!).backgroundColor,
        };
      });
      expect(metrics.scroll).toBeLessThanOrEqual(metrics.viewport);
      expect(Math.abs(metrics.header.x - metrics.main.x)).toBeLessThan(2);
      expect(metrics.header.height).toBeGreaterThanOrEqual(70);
      expect(metrics.header.width).toBeGreaterThan(Math.min(865, width - 95));
      expect(metrics.headingSize).toBeLessThanOrEqual(60);
      expect(metrics.searchFill).toBe('rgb(219, 101, 44)');

      await search.getByRole('searchbox').fill('Математика');
      await submit.click();
      await expect(page).toHaveURL(/\/teachers\/?\?query=/);
      const card = page.locator('.tutor-card--sketch').first();
      await expect(card).toBeVisible();
      await expect(card.locator('.tutor-card-photo')).toHaveCSS('width', '72px');
      expect(await page.locator('.trh-public-nav > header').evaluate(header => header.getBoundingClientRect().height)).toBeGreaterThanOrEqual(70);
      await card.click();
      await expect(page).toHaveURL(/\/teachers\/[^/?]+/);
    });
  }

  test('the tablet layout still displays its subject shortcuts below 961px', async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 900 });
    await page.goto('/');
    await expect(page.locator('.sky-topics').getByRole('link', { name: 'Математика', exact: true })).toBeVisible();
    await expect(page.locator('.sky-search button svg')).toBeVisible();
  });
});
