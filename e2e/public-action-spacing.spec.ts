import { expect, test, type Locator } from '@playwright/test';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

function metrics(button: Locator) {
  return button.evaluate(node => {
    const frame = node.closest('form,header')!.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    const css = getComputedStyle(node);
    return {
      start: box.left - frame.left, width: box.width, top: box.top - frame.top, bottom: frame.bottom - box.bottom, end: frame.right - box.right,
      height: box.height, layoutHeight: (node as HTMLElement).offsetHeight, minHeight: css.minHeight,
      font: css.fontSize, weight: css.fontWeight,
      padding: css.paddingInline, radius: css.borderRadius,
    };
  });
}

test('Войти и Найти одинаково вписаны в стекло шапки и поиска', async ({ page, isMobile }) => {
  for (const width of isMobile ? [320, 390, 768] : [980, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const url of width > 760 ? ['/', '/teachers/'] : ['/']) {
      await page.goto(url);
      const signIn = page.locator('.trh-public-nav header .trh-actions .btn');
      const find = page.locator('.sky-search button, .catalog-search-main .btn');
      await expect(find).toBeEnabled();
      await expect(signIn).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const input = page.getByRole('searchbox');
      await expect(input).toBeEnabled();
      expect((await input.boundingBox())!.width).toBeGreaterThanOrEqual(140);
      const ref = await metrics(signIn);
      const action = await metrics(find);
      const mark = await metrics(page.locator('.trh-public-nav header .logo-mark'));
      const right = width <= 960 ? await metrics(page.locator('.trh-public-nav header .trh-burger')) : ref;
      const lens = width <= 960 ? right : await metrics(page.locator('.trh-public-nav .sky-links a[aria-current]'));
      expect(Math.abs(mark.width - mark.height)).toBeLessThan(0.5);
      expect(Math.abs(mark.top - mark.bottom)).toBeLessThan(0.5);
      if (width > 960) {
        expect(mark.width / ref.height).toBeCloseTo(34 / 44, 2);
        expect(Math.abs(mark.start - mark.top)).toBeLessThan(0.5);
      }
      if (url === '/teachers/') {
        const submit = await metrics(page.locator('.catalog-search-main .trk-search-submit'));
        expect(Math.abs(submit.start - ref.top)).toBeLessThan(0.5);
        expect(Math.abs(submit.height - ref.height)).toBeLessThan(0.5);
      }
      for (const gap of [right.end, right.top, right.bottom, ref.bottom, lens.top, lens.bottom]) {
        expect(Math.abs(gap - ref.top), url + ' ' + width + ' inset ' + gap).toBeLessThan(0.5);
      }
      expect(Math.abs(lens.height - ref.height), url + ' ' + width).toBeLessThan(0.5);
      expect(parseFloat(ref.font)).toBeCloseTo(16, 1);
      expect(Math.abs(action.top - ref.top), url + ' ' + width).toBeLessThan(0.5);
      expect(Math.abs(action.bottom - ref.bottom)).toBeLessThan(0.5);
      expect(Math.abs(action.end - ref.top)).toBeLessThan(0.5);
      expect(Math.abs(action.height - ref.height)).toBeLessThan(0.5);
      // WebKit exposes 43.987px for a 44px layout box under CSS zoom.
      // Compare visual edges above and check the actual CSS target separately.
      for (const control of [ref, action]) {
        expect(control.minHeight).toBe('44px');
        expect(control.layoutHeight).toBe(44);
      }
      for (const key of ['font', 'weight', 'padding', 'radius'] as const) {
        expect(action[key], key).toBe(ref[key]);
      }
    }
  }
});

test('У подписей кнопок на главной и в формах одна пропорция к высоте', async ({ page }) => {
  for (const url of ['/', '/login', '/signup']) {
    await page.goto(url);
    const buttons = page.locator('main .btn:not(.btn-icon):visible');
    await expect(buttons.first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const button of await buttons.all()) {
      const geometry = await button.evaluate(el => {
        const css = getComputedStyle(el);
        return { label: el.textContent, radius: parseFloat(css.borderRadius), height: (el as HTMLElement).offsetHeight, font: parseFloat(css.fontSize) };
      });
      expect(geometry.font / geometry.height, url + ' ' + geometry.label).toBeCloseTo(16 / 44, 3);
      expect(geometry.radius).toBeGreaterThanOrEqual(geometry.height / 2);
    }
  }
});
