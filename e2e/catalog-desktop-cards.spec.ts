import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

test('TRD-131/136/138: в каталоге имя, отзывы и цена на своих местах даже после фильтрации', async ({
  page,
}) => {
  await page.goto('/teachers/');
  const cards = page.locator('main a.tutor-card--sketch');
  const first = cards.first();
  const rated = cards.filter({ hasText: 'Екатерина Морозова' });
  await expect(rated.locator('.rt')).toHaveText('5,0');
  await page.evaluate(() => document.fonts.ready);
  const width = (await first.boundingBox())!.width;
  if (page.viewportSize()!.width >= 1024) {
    for (const card of [first, rated]) {
      const [subject, description, name, reviews, footer] = await Promise.all(
        [
          '.tutor-card-subject-tag',
          '.tutor-card-description',
          '.trh-tutor-name',
          '.tutor-card-review-label',
          '.tutor-card-footer',
        ].map((part) => card.locator(part).first().boundingBox()),
      );
      expect(description!.x).toBeCloseTo(subject!.x, 0);
      expect(name!.x).toBeCloseTo(subject!.x, 0);
      expect(
        name!.y - description!.y - description!.height,
      ).toBeGreaterThanOrEqual(12);
      expect(reviews!.y).toBeGreaterThanOrEqual(name!.y + name!.height);
      expect(footer!.y - reviews!.y - reviews!.height).toBeGreaterThanOrEqual(
        12,
      );
    }
    const border = await first.evaluate(
      (node) => getComputedStyle(node).borderColor,
    );
    await first.hover();
    await expect(first).toHaveCSS('border-color', border);
    await expect(first).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  }
  await expectNoHorizontalScroll(page);
  const search = page.getByRole('main').getByRole('searchbox');
  await search.fill('Екатерина');
  await search.press('Enter');
  await expect(cards).toHaveCount(1);
  await expect(rated).toBeVisible();
  expect((await rated.boundingBox())!.width).toBeCloseTo(width, 0);
  await expectNoHorizontalScroll(page);
  await rated.press('Enter');
  await expect(page).toHaveURL(/\/teachers\/ekaterina-morozova\//);
});
