import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

const layouts = [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 430, height: 932 }];

for (const { width, height } of layouts) {
  test(`каталог: один материал для открытия и закрытия мобильного меню, ${width}px`, async ({ page, context, browserName, baseURL }, info) => {
    test.skip(info.project.name !== 'phone' || browserName !== 'chromium', 'Нужны сенсорный ввод и эмуляция уменьшения прозрачности в Chromium');
    const origin = new URL(baseURL!).origin;
    await page.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.setViewportSize({ width, height });
    await page.goto('/teachers/');
    const nav = page.locator('.trh-public-nav');
    const header = nav.locator('header');
    const open = header.getByRole('button', { name: 'Открыть меню', exact: true });
    const signIn = header.getByRole('link', { name: 'Войти', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Меню сайта' });
    const close = dialog.getByRole('button', { name: 'Закрыть меню', exact: true });
    await expect(page.getByRole('heading', { name: 'Репетиторы', exact: true, level: 1 })).toBeVisible();
    await expect(open).toBeVisible();
    const [barRect, toggleRect] = await Promise.all([header.boundingBox(), open.boundingBox()]);
    const material = await open.evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(material).toMatch(/linear-gradient\(.*rgba\(/);
    await expect(signIn).toHaveCSS('color', 'rgb(255, 255, 255)');
    const primaryMaterial = await signIn.evaluate((el) => getComputedStyle(el).backgroundImage);
    await page.evaluate(() => window.scrollTo({ top: 670, behavior: 'instant' }));
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300);
    await expect(header.boundingBox()).resolves.toEqual(barRect);
    expect(await open.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })).toBe(true);
    await open.press('Enter');
    await expect(close).toBeFocused();
    await expect(close.boundingBox()).resolves.toEqual(toggleRect);
    await expect(close).toHaveCSS('background-image', material);
    for (const layer of [dialog.locator('.trh-menu'), dialog.locator('.trh-menu-lens')]) {
      await expect(layer).toBeVisible();
      const stops = await layer.evaluate(el => [...getComputedStyle(el).backgroundImage
        .matchAll(/rgba\([^)]*,\s*([0-9.]+)\)/g)].map(m => Number(m[1])));
      expect(stops.length).toBeGreaterThanOrEqual(2);
      expect(Math.max(...stops), 'no opaque matte center').toBeLessThan(.89);
      expect(Math.min(...stops), 'enough light tint to separate the panel and lens').toBeGreaterThan(.58);
      await expect(layer).toHaveCSS('backdrop-filter', /blur\(/);
      await expect(layer).toHaveCSS('box-shadow', 'none');
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();
    await expect(signIn).toHaveCSS('background-image', primaryMaterial);

    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-reduced-transparency', value: 'reduce' }] });
    expect(await page.evaluate(() => matchMedia('(prefers-reduced-transparency: reduce)').matches)).toBe(true);
    await expect(header).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(header).toHaveCSS('backdrop-filter', 'none');
    await expect(header.boundingBox()).resolves.toEqual(barRect);
    await open.tap();
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS('background-image', 'none');
    await expect(close).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await close.tap();
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();
    await expect(signIn).toHaveCSS('background-image', primaryMaterial);
    await expectNoHorizontalScroll(page);
  });
}
