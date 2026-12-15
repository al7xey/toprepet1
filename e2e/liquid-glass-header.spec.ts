import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

// At 961px and above the header uses SVG displacement instead of this WebGL engine.
test.skip(({ viewport }) => (viewport?.width ?? 1440) >= 961, 'WebGL in the public header is only used below 961px.');

const header = '.trh-public-nav > header';
const scroll = async (page: import('@playwright/test').Page) => {
  await page.evaluate(() => window.scrollTo({ top: 235, behavior: 'instant' }));
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200);
};

test('Liquid Glass: мобильная шапка остаётся рабочей без WebGL2', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...args: unknown[]) {
      return kind.startsWith('webgl') ? null : Reflect.apply(getContext, this, [kind, ...args]);
    } as typeof getContext;
  });
  await page.goto('/');
  const nav = page.locator(header);
  await expect(nav.getByRole('link', { name: 'Войти', exact: true })).toBeVisible();
  await expect(nav.locator('canvas')).toHaveCount(1, { timeout: 12_000 });
  await expect(nav.locator('.trh-glass-lens')).not.toHaveAttribute('data-glass-ready', '', { timeout: 12_000 });
  await expect(nav).toHaveCSS('background-color', /^rgba?\(255, 255, 255(?:, 0\.[1-9]\d*)?\)$/);
  await scroll(page);
  await expectNoHorizontalScroll(page);
  await nav.getByRole('link', { name: 'Войти', exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/login\/?$/);
  await expect(page.locator(header).locator('canvas')).toHaveCount(0);
});

test('Liquid Glass: при уменьшенном движении не загружаем движок', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const requests: string[] = [];
  page.on('request', request => {
    if (/glass-layer[-.]/.test(request.url())) requests.push(request.url());
  });
  await page.goto('/');
  // Ждём подтверждения гостя: пустая шапка пререндера ещё не проверяет отключение эффекта.
  await expect(page.locator(header)).toHaveClass(/trh-glass-home/);
  await expect(page.locator(header)).toHaveCSS('background-color', /^rgba?\(255, 255, 255(?:, 0\.[1-9]\d*)?\)$/);
  await scroll(page);
  await expect(page.locator(header).getByRole('link', { name: 'Войти', exact: true })).toBeVisible();
  await expect(page.locator(header).locator('canvas')).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('Liquid Glass: линза не перехватывает меню и ссылки', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const nav = page.locator(header);
  const lens = nav.locator('canvas');
  await expect(lens).toHaveCount(1, { timeout: 12_000 });
  if (await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))) {
    await expect(nav.locator('.trh-glass-lens')).toHaveAttribute('data-glass-ready', '', { timeout: 12_000 });
  }
  const before = (await nav.boundingBox())!;
  await scroll(page);
  expect((await nav.boundingBox())!.y).toBe(before.y);
  await expectNoHorizontalScroll(page);
  await expect(lens).toHaveCSS('pointer-events', 'none');
  const menu = nav.getByRole('button', { name: 'Открыть меню', exact: true });
  if (await menu.isVisible()) {
    await menu.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Меню сайта' });
    await expect(dialog).toBeVisible();
    await expect(lens).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(menu).toBeFocused();
  }
  await nav.getByRole('link', { name: 'Войти', exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/login\/?$/);
  await expect(page.locator(header).locator('canvas')).toHaveCount(0);
});

test('Liquid Glass: при восстановлении сессии ученика движок не загружается', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await login(page, 'student');
  await expect(page.locator('.trk-app')).toBeVisible();
  const requests: string[] = [];
  page.on('request', request => {
    if (/glass-layer[-.]/.test(request.url())) requests.push(request.url());
  });
  await page.goto('/');
  const nav = page.locator(header);
  const account = nav.getByRole('link', { name: 'Кабинет', exact: true });
  await expect(account).toBeVisible();
  await expect(nav.locator('canvas')).toHaveCount(0);
  await account.click();
  await expect(page).toHaveURL(/\/me\/lessons\/?$/);
  await expect(page.locator('.trk-app')).toBeVisible();
  expect(requests).toEqual([]);
});
