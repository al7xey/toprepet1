import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

for (const width of [980, 1440]) {
  test(`Desktop study: wider index and readable article at ${width}px`, async ({ page, isMobile }) => {
    test.skip(Boolean(isMobile), 'Desktop viewport');
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/learn/');
    const index = page.locator('.p-study-overview');
    await expect(index.getByRole('heading', { name: 'Разобраться с заданием' })).toBeVisible();
    await expect(index.getByRole('link', { name: 'Спросить ИИ' })).toBeVisible();
    expect((await index.boundingBox())!.width).toBeGreaterThan(880);
    await expectNoHorizontalScroll(page);
    await index.getByLabel('Предмет', { exact: true }).selectOption('Математика');
    const topic = index.getByRole('link', { name: 'Проценты от числа' });
    await topic.press('Enter');
    const article = page.getByRole('article');
    await expect(article).toBeVisible();
    expect((await article.boundingBox())!.width).toBeLessThanOrEqual(880);
    await expectNoHorizontalScroll(page);
    await page.getByRole('link', { name: 'Репетиторы: Математика' }).click();
    await expect(page).toHaveURL(/\/teachers\/?\?subject=/);
  });
}
