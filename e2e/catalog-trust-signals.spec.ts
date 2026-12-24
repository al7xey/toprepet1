import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test.skip(Boolean(process.env.E2E_API_URL), 'Uses isolated demo fixture');
if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('catalog distinguishes known verification and review states', async ({ page }) => {
  await page.goto('/teachers');
  const noReviews = page.locator('[data-tutor-id="anna-sokolova"]');
  const verified = page.locator('[data-tutor-id="ekaterina-morozova"]');
  await expect(noReviews.getByText('Пока нет отзывов', { exact: true })).toBeVisible();
  await expect(noReviews.getByText('Документы проверены', { exact: true })).toHaveCount(0);
  await expect(noReviews.locator('.rt')).toHaveCount(0);
  await expect(verified.getByText('Документы проверены', { exact: true })).toBeVisible();
  await expect(verified.getByText(/1 отзыв/)).toBeVisible();
  await expect(verified.getByLabel('Оценка 5,0 из 5')).toBeVisible();
  await expectNoHorizontalScroll(page);
  await verified.click();
  await expect(page.getByText('Документы проверены', { exact: true })).toBeVisible();
});

test('moderation empty list does not falsely limit reviews to lessons', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/admin/reviews');
  await expect(page.getByText('Здесь появятся отзывы учеников, ожидающие проверки.')).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('tutor review guidance reflects both eligible sources and moderation', async ({ page }) => {
  await login(page, 'tutor');
  // Local-only fixture: the tutor has no published reviews.
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const fixture = JSON.parse(localStorage.getItem(key) ?? '{}');
    fixture.reviews = [];
    fixture.demoReviewsSeeded = true;
    localStorage.setItem(key, JSON.stringify(fixture));
  });
  await page.goto('/tutor/reviews');
  await expect(page.getByText('Ученики могут оставить отзыв после урока или двусторонней переписки. Отзывы публикуются после проверки.')).toBeVisible();
  await expectNoHorizontalScroll(page);
});
