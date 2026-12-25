import { expect, test, type Locator } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

// WebKit escapes a fragment hash when serializing custom-property URLs. Its
// computed string still refers to the identical SVG filter. Compare the exact
// semantic ID in both states, including when reduced motion disables it.
const refraction = (control: Locator) => control.evaluate(node =>
  getComputedStyle(node).getPropertyValue('--refraction').trim().replace(/\\#/g, '#'));

for (const [width, minimum, maximum, cards] of [
  [961, 0, 0, 2],
  [1024, 0, 0, 2],
  [1150, 0, 0, 3],
  [1440, 1220, 1280, 3],
  [1920, 1450, 1510, 3],
  [2560, 1450, 1510, 3],
]) {
  test(`Главная на ${width}px: общий край шапки и карточек, поиск соразмерен быстрым действиям`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Размер окна задаёт сценарий');
    await page.setViewportSize({ width, height: 915 });
    await page.goto('/');
    const header = page.locator('.trh-public-nav > header');
    const showroom = page.getByRole('region', { name: 'Репетиторы', exact: true });
    const first = showroom.locator('[data-tutor-id]').first();
    await expect(first).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const [bar, grid, search, paths, title, firstCard] = await Promise.all([
      header.boundingBox(),
      showroom.boundingBox(),
      page.locator('.sky-search').boundingBox(),
      page.getByRole('navigation', { name: 'Помощь с учёбой' }).boundingBox(),
      page.locator('#hero-title').boundingBox(),
      first.boundingBox(),
    ]);
    if (minimum) {
      expect(bar!.width).toBeGreaterThanOrEqual(minimum);
      expect(bar!.width).toBeLessThanOrEqual(maximum);
    } else {
      const pageFrame = await page.locator('.trh-page').boundingBox();
      expect(bar!.width).toBeCloseTo(pageFrame!.width - 96, 0);
    }
    expect(Math.abs(bar!.x - grid!.x)).toBeLessThan(2);
    expect(Math.abs(bar!.width - grid!.width)).toBeLessThan(2);
    expect(Math.abs(search!.x - paths!.x)).toBeLessThan(2);
    expect(search!.width).toBeGreaterThanOrEqual(paths!.width - 1);
    expect(title!.y).toBeGreaterThan(bar!.y + bar!.height);
    expect(search!.y + search!.height).toBeLessThan(paths!.y);
    expect(paths!.y + paths!.height).toBeLessThan(grid!.y);
    expect(Math.abs(firstCard!.x - grid!.x)).toBeLessThan(2);
    const row = await showroom.locator('[data-tutor-id]').evaluateAll(items => {
      const firstTop = items[0]!.getBoundingClientRect().top;
      return items.filter(item => Math.abs(item.getBoundingClientRect().top - firstTop) < 2 && item.clientWidth > 0).length;
    });
    expect(row).toBe(cards);
    if (width >= 1440) {
      expect(firstCard!.width).toBeGreaterThanOrEqual(width >= 1920 ? 465 : 385);
      expect(firstCard!.y + firstCard!.height).toBeLessThan(915);
    }
    const nav = await header.evaluate(el => {
      const rect = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
      return { brandRight: rect('.logo').right, navLeft: rect('.sky-links').left, navRight: rect('.sky-links').right, actionLeft: rect('.trh-actions').left };
    });
    expect(nav.brandRight).toBeLessThan(nav.navLeft);
    expect(nav.navRight).toBeLessThan(nav.actionLeft);
    await expectNoHorizontalScroll(page);
    if (width === 1920) {
      // Desktop refraction is SVG; the mobile header uses a separate renderer.
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await expect.poll(() => refraction(header)).toBe('url(#nav-optics)');
      await expect.poll(() => refraction(page.locator('.sky-search'))).toBe('url(#search-optics)');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await expect.poll(() => refraction(header)).not.toBe('url(#nav-optics)');
      await page.getByRole('searchbox', { name: 'Предмет или имя репетитора' }).fill('Математика');
      await page.getByRole('button', { name: 'Найти репетитора' }).click();
      await expect(page).toHaveURL(/\/teachers.*query=/);
      await expect(page.locator('.trh-catalog-search')).toBeVisible();
      await expect.poll(async () => (await header.boundingBox())?.width ?? 0).toBeCloseTo(bar!.width, 0);
    }
  });
}
