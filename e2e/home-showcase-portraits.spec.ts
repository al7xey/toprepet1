import { expect, test } from '@playwright/test';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test.describe('Главная: портреты и стекло на десктопе', () => {
  test.skip(({ isMobile }) => isMobile, 'Десктопный материал начинается с 961 px.');

  for (const width of [961, 980, 1280, 1440, 1920]) {
    test(`портрет рядом с именем и анкета открывается при ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      const showcase = page.getByRole('region', { name: 'Репетиторы', exact: true });
      const cards = showcase.locator('.tutor-card--sketch');
      const card = cards.first();
      const photo = card.locator('.tutor-card-photo');
      const name = card.locator('.trh-tutor-name');
      await expect(card).toBeVisible();
      await expect(photo).toHaveCSS('width', '80px');
      await expect(photo).toHaveCSS('height', '80px');
      await expect(card.locator('.tutor-card-subject')).toBeVisible();
      await expect(card.locator('.trh-price')).toBeVisible();
      await expect(page.getByRole('search').first()).not.toHaveCSS('backdrop-filter', 'none');

      const cardBox = (await card.boundingBox())!;
      const photoBox = (await photo.boundingBox())!;
      const nameBox = (await name.boundingBox())!;
      expect(cardBox.width).toBeGreaterThanOrEqual(330);
      expect(nameBox.x).toBeGreaterThan(photoBox.x + photoBox.width);
      expect(nameBox.y).toBeLessThan(photoBox.y + photoBox.height);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);

      await card.focus();
      await expect(card).toBeFocused();
      await card.press('Enter');
      await expect(page).toHaveURL(/\/teachers\/[^/?]+/);
      await page.goBack();
      await expect(card).toBeVisible();
    });
  }

  test('тёплый фон под стеклом применяется только на главной', async ({ page }) => {
    await page.goto('/');
    const backdrop = () => page.locator('.tr').first().evaluate((element) => getComputedStyle(element, '::before').backgroundImage);
    await expect.poll(backdrop).toContain('rgb(255, 183, 129)');
    await page.getByRole('link', { name: 'Все анкеты', exact: true }).click();
    await expect(page).toHaveURL(/\/teachers\/?$/);
    await expect.poll(backdrop).not.toContain('rgb(255, 183, 129)');
  });

  for (const width of [320, 390, 768, 960]) {
    test(`нет изменений мобильной витрины при ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/');
      const card = page.getByRole('region', { name: 'Репетиторы', exact: true }).locator('.tutor-card--sketch').first();
      await expect(card).toBeVisible();
      await expect(card.locator('.tutor-card-photo')).not.toHaveCSS('width', '80px');
      await expect(page.locator('.sky-topics')).toBeVisible();
      await expect(card.locator('.trh-price')).toBeVisible();
    });
  }
});
