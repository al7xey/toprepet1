import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('Мобильная главная: после поиска сразу три стеклянных действия', async ({ page }, info) => {
  // Desktop project verifies keyboard order at 320; phone project also covers touch at 390.
  const width = info.project.name === 'desktop' ? 320 : 390;
  await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
  await page.goto('/');
  const hero = page.getByRole('region', { name: 'Найдите своего репетитора' });
  const shortcuts = hero.getByRole('navigation', { name: 'Помощь с учёбой' });
  const actions = shortcuts.getByRole('link');
  const search = hero.getByRole('search').locator('form');
  await expect(actions).toHaveCount(3);
  await expect(hero.getByRole('link', { name: 'Математика', exact: true })).toHaveCount(0);
  for (const [index, title, route] of [
    [0, /^Создать заявку/, '/me/requests/new'],
    [1, /^ИИ-помощник/, '/assistant'],
    [2, /^Разборы заданий/, '/learn'],
  ] as const) {
    await expect(actions.nth(index)).toHaveAccessibleName(title);
    await expect(actions.nth(index)).toHaveAttribute('href', route);
  }

  const searchBox = (await search.boundingBox())!;
  const shortcutsBox = (await shortcuts.boundingBox())!;
  expect(shortcutsBox.y - searchBox.y - searchBox.height).toBeGreaterThanOrEqual(10);
  expect(shortcutsBox.y - searchBox.y - searchBox.height).toBeLessThanOrEqual(22);
  expect(Math.abs(shortcutsBox.x - searchBox.x)).toBeLessThan(1);
  expect(Math.abs(shortcutsBox.width - searchBox.width)).toBeLessThan(1);
  const boxes = await actions.evaluateAll(nodes => nodes.map(node => {
    const css = getComputedStyle(node);
    const { left, right, top, bottom, height } = node.getBoundingClientRect();
    const channels = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number);
    const colors = (value: string) => (value.match(/rgba?\([^)]+\)/g) ?? []).map(channels);
    const backdrop = colors(getComputedStyle(node.closest('.trh-page')!).backgroundImage)
      .filter(rgb => (rgb[3] ?? 1) > 0);
    // Taking the darkest channel across the canvas gives a conservative lower
    // bound even where the highlights fade or overlap behind a shortcut.
    const floor = [0, 1, 2].map(channel => Math.min(...backdrop.map(c => c[channel])));
    const luma = (rgb: number[]) => rgb.reduce((sum, channel, index) => {
      const v = channel / 255;
      return sum + (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index];
    }, 0);
    const label = luma(channels(css.color));
    const subtitle = luma(channels(getComputedStyle(node.querySelector('small')!).color));
    const stops = colors(css.backgroundImage);
    const minLuma = Math.min(...stops.map(color =>
      luma(floor.map((v, index) => color[index] * (color[3] ?? 1) + v * (1 - (color[3] ?? 1)))),
    ));
    const filter = css.backdropFilter || css.getPropertyValue('-webkit-backdrop-filter');
    return {
      left, right, top, bottom, height,
      radius: parseFloat(css.borderTopLeftRadius),
      filter, translation: css.transform,
      gradientStops: stops.length, violet: backdrop.some(rgb => rgb[2] - rgb[1] > 45 && rgb[0] - rgb[1] > 12),
      contrast: (minLuma + 0.05) / (Math.max(label, subtitle) + 0.05),
    };
  }));
  for (const [index, box] of boxes.entries()) {
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(width);
    expect(box.height).toBeGreaterThanOrEqual(64);
    expect(box.radius).toBeGreaterThanOrEqual(28);
    expect(box.gradientStops).toBeGreaterThanOrEqual(2);
    expect(box.filter).toContain('blur(');
    expect(box.violet).toBe(true);
    expect(Number.isFinite(box.contrast) && box.contrast).toBeGreaterThanOrEqual(4.5);
    expect(box.translation).toBe('none');
    if (index) expect(box.top).toBeGreaterThan(boxes[index - 1].bottom);
  }
  await expect(actions.last()).toBeInViewport({ ratio: 1 });
  if (info.project.name === 'desktop') {
    await search.getByRole('button', { name: 'Найти репетитора' }).focus();
    await page.keyboard.press('Tab');
    await expect(actions.first()).toBeFocused();
    await expect(actions.first()).toHaveCSS('outline-width', '2px');
    await expect(actions.first()).toHaveCSS('outline-offset', '3px');
  }
  await expectNoHorizontalScroll(page);

  await page.emulateMedia({ contrast: 'more', reducedMotion: 'reduce' });
  await expect(actions.first()).toHaveCSS('background-image', 'none');
  await expect(actions.first()).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(actions.first()).toHaveCSS('backdrop-filter', 'none');
  await actions.last().click();
  await expect(page).toHaveURL(/\/learn\/?$/);
  await expectNoHorizontalScroll(page);
});
