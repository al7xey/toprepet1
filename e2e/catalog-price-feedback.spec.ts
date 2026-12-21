import { expect, test } from '@playwright/test';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

for (const viewport of [
  { width: 844, height: 390 },
  { width: 320, height: 568 },
  { width: 1280, height: 600 },
]) {
  const hasTouch = viewport.width < 1024;
  test.describe(`Фильтр цены · ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, hasTouch, isMobile: hasTouch });

    test('причина недоступности «Применить» полностью видна сразу под полями', async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'Размеры заданы явно');
      await page.goto('/teachers/');
      const filters = page.getByRole('button', { name: 'Фильтры', exact: true });
      if (hasTouch) await filters.tap();
      else await filters.click();
      const dialog = page.getByRole('dialog', { name: 'Фильтры', exact: true });
      const from = dialog.getByLabel('От, ₽', { exact: true });
      const to = dialog.getByLabel('До, ₽', { exact: true });
      await expect(to).toHaveValue('2200');
      await from.fill('2100');
      await to.fill('999');
      const apply = dialog.getByRole('button', { name: 'Применить', exact: true });
      await expect(apply).toBeDisabled();
      await expect(to).toHaveAttribute('aria-invalid', 'true');
      const error = dialog.locator('.trk-error');
      await expect(error).toBeVisible();

      // The sticky footer can clip content that is technically "visible" to Playwright.
      const bounds = await error.evaluate((message) => {
        const rect = message.getBoundingClientRect();
        const fields = message.closest('dialog')!.querySelector('.trh-filter-prices')!.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        return {
          fullyVisible: [rect.top + 2, rect.bottom - 2].every((y) => message.contains(document.elementFromPoint(x, y))),
          gapBelowFields: rect.top - fields.bottom,
        };
      });
      expect(bounds.fullyVisible, 'весь текст ошибки доступен без прокрутки').toBe(true);
      expect(bounds.gapBelowFields, 'объяснение не оторвано от полей').toBeLessThan(20);
      await expect(to).toHaveAccessibleDescription('Цена «От» не должна превышать цену «До».');
      await expect(to).toBeFocused();

      await to.fill('2200');
      await expect(error).toHaveCount(0);
      await expect(to).not.toHaveAttribute('aria-invalid', 'true');
      await expect(apply).toBeEnabled();
      if (hasTouch) await apply.tap();
      else await apply.click();
      await expect(page).toHaveURL(/[?&]priceMin=2100/);
    });
  });
}
