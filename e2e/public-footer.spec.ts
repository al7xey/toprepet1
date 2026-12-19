import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

test('TRD-426: ссылки в подвале не пересекаются и доступны для касания', async ({ page }) => {
  await page.goto('/help');
  const nav = page.getByRole('navigation', { name: 'Ссылки в подвале' });
  await nav.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const links = nav.getByRole('link');
  await expect(links).toHaveCount(4);
  const boxes = await links.evaluateAll(items => items.map(item => item.getBoundingClientRect().toJSON()));
  for (const [index, box] of boxes.entries()) {
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    for (const other of boxes.slice(index + 1)) {
      expect(box.right <= other.left || other.right <= box.left ||
        box.bottom <= other.top || other.bottom <= box.top).toBe(true);
    }
    await links.nth(index).click({ trial: true });
  }
  await expectNoHorizontalScroll(page);
  await expect(nav.getByRole('link', { name: 'Блог' })).toHaveCount(0);
  await nav.getByRole('link', { name: 'Документы' }).click();
  await expect(page).toHaveURL(/\/legal\/?$/);
});
