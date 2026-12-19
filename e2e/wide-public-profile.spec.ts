import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

for (const width of [1024, 1440, 1920]) {
  test(`Анкета не держит пустую колонку перед расписанием, ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Разделы сайта' })
      .getByRole('link', { name: 'Репетиторы', exact: true }).click();
    const card = page.getByRole('region', { name: 'Преподаватели', exact: true })
      .locator('[data-tutor-id="anna-sokolova"]');
    await card.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Анна Соколова' })).toBeVisible();

    const [frame, details, calendar] = await page.locator('.trh-pf-main').evaluate((node) => {
      const px = (value: string) => Number.parseFloat(value);
      const total = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      const left = total.left + px(style.borderLeftWidth) + px(style.paddingLeft);
      const right = total.right - px(style.borderRightWidth) - px(style.paddingRight);
      const box = (el: Element) => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        return { left, right, top, bottom };
      };
      return [{ left, right }, box(node.querySelector('.trh-pf-top')!), box(node.querySelector('.trh-pf-scheduling')!)] as const;
    });
    if (width < 1081) {
      expect(frame.right - details.right).toBeLessThan(2);
      expect(calendar.top).toBeGreaterThan(details.bottom);
    } else {
      expect(calendar.left).toBeGreaterThan(details.right);
      expect(Math.abs(calendar.top - details.top)).toBeLessThan(2);
    }
    await expectNoHorizontalScroll(page);
  });
}
