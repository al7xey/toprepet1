import { expect, test } from '@playwright/test';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test.describe('Desktop Liquid Glass: public entry', () => {
  test.skip(({ isMobile }) => isMobile, 'This desktop redesign starts at 961 px.');
  for (const width of [961, 980, 1280, 1440, 1920]) {
    test(`steady shell, black actions and readable cards at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      const main = page.getByRole('main');
      const heading = main.getByRole('heading', { level: 1 });
      const search = main.getByRole('search');
      const submit = search.getByRole('button', { name: 'Найти репетитора' });
      await expect(heading).toHaveText(/Найдите своего.*репетитора/);
      await expect(main.getByRole('link', { name: 'Создать заявку' })).toContainText('Получайте отклики бесплатно');
      await expect(main.getByRole('link', { name: 'Спросить ИИ' })).toBeVisible();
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
          logoFill: getComputedStyle(document.querySelector('header .logo-mark')!).backgroundColor,
          loginFill: getComputedStyle(document.querySelector('header .trh-actions .btn')!).backgroundColor,
          searchFill: getComputedStyle(document.querySelector('.sky-search button')!).backgroundColor,
        };
      });
      expect(metrics.scroll).toBeLessThanOrEqual(metrics.viewport);
      expect(Math.abs(metrics.header.x - metrics.main.x)).toBeLessThan(2);
      expect(metrics.header.width).toBeLessThanOrEqual(1185);
      expect(metrics.header.width).toBeGreaterThan(Math.min(860, width - 116));
      expect(metrics.headingSize).toBeGreaterThanOrEqual(56);
      expect(metrics.searchFill).toBe('rgb(40, 34, 31)');
      expect(metrics.loginFill).toBe(metrics.searchFill);
      expect(metrics.logoFill).toBe('rgb(242, 106, 46)');
      const login = page.getByRole('banner').getByRole('link', { name: 'Войти', exact: true });
      await expect(login).toHaveAttribute('href', '/login');
      for (const action of [submit, login]) {
        await expect(action).toHaveCSS('color', 'rgb(255, 255, 255)');
        await action.hover();
        await expect(action).toHaveCSS('background-color', metrics.searchFill);
        await expect(action).toHaveCSS('color', 'rgb(255, 255, 255)');
      }

      await search.getByRole('searchbox').fill('Математика');
      await submit.click();
      await expect(page).toHaveURL(/\/teachers\/?\?query=/);
      const card = page.locator('.tutor-card--sketch').first();
      await expect(card).toBeVisible();
      await expect.poll(async () => (await card.boundingBox())?.width ?? 0).toBeGreaterThan(325);
      await expect(card.locator('.trh-tutor-name')).toHaveCSS('font-size', '21px');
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
