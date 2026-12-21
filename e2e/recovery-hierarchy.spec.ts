import { expect, test } from '@playwright/test';

const cases = [
  ['/missing-route', 'Страница не найдена', 'На главную', '/'],
  ['/teachers/absent-fixture', 'Анкета не найдена', 'К репетиторам', '/teachers'],
  ['/legal/absent-fixture/', 'Документ не найден', 'Все документы', '/legal/'],
  ['/blog/articles/absent-fixture', 'Статья не найдена', 'В блог', '/blog/'],
  ['/blog/rubrics/absent-fixture', 'Рубрика не найдена', 'В блог', '/blog/'],
  ['/learn/math/absent-fixture', 'Разбор не найден', 'Все темы', '/learn'],
] as const;

for (const [source, heading, label, dest] of cases) {
  test(`После 404 одно действие возвращает в раздел: ${heading}`, async ({ page }) => {
    await page.goto(source);
    const recovery = page.locator('.trh-notfound');
    // Await the lazy route (and its missing-record request) before judging its hierarchy.
    await recovery.waitFor();
    await expect(recovery.getByRole('heading', { level: 1 })).toHaveText(heading);
    await expect(recovery.getByRole('link')).toHaveCount(1);
    const link = recovery.getByRole('link', { name: label, exact: true });
    const panel = await recovery.boundingBox();
    const box = await link.boundingBox();
    expect(box!.width).toBeLessThan(panel!.width - 16);
    expect(box!.height).toBeGreaterThanOrEqual(44);
    const labelSize = await link.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    const titleSize = await recovery.getByRole('heading', { level: 1 }).evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(labelSize).toBeLessThan(titleSize);
    expect(labelSize).toBeLessThanOrEqual(17);
    await link.click();
    await expect.poll(() => new URL(page.url()).pathname.replace(/\/$/, '')).toEqual(dest.replace(/\/$/, ''));
  });
}
