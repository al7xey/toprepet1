import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test.describe('Desktop Liquid Glass: fixed header', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop optics start at 961px.');
  test.use({ viewport: { width: 1440, height: 900 } });

  test('SVG optics are removed and restored when the user changes motion preference', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    const header = page.getByRole('banner');
    const optics = () => header.evaluate(el => (el as HTMLElement).style.getPropertyValue('--refraction'));
    await expect.poll(optics).toMatch(/^url\(\\?#nav-optics\)$/);
    await expect(page.locator('#nav-optics feImage')).toHaveAttribute('href', /^data:image\/png/);
    await expect(header.locator('canvas')).toHaveCount(0);
    const before = await header.boundingBox();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(optics).toBe('');
    await expect(header).toHaveCSS('background-image', /^linear-gradient/);
    expect(await header.boundingBox()).toEqual(before);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect.poll(optics).toMatch(/^url\(\\?#nav-optics\)$/);
    // Effects must not intercept actual navigation.
    await header.getByRole('navigation', { name: 'Разделы сайта' })
      .getByRole('link', { name: 'Разборы', exact: true }).click();
    await expect(page).toHaveURL(/\/learn\/?$/);
  });

  test('navigation works when both canvas renderers are unavailable', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
    });
    await page.goto('/');
    const header = page.getByRole('banner');
    const before = await header.boundingBox();
    await expect(header).toHaveCSS('background-image', /^linear-gradient/);
    await expect(header.locator('canvas')).toHaveCount(0);
    expect(await header.evaluate(el => (el as HTMLElement).style.getPropertyValue('--refraction'))).toBe('');
    await page.locator('footer').scrollIntoViewIfNeeded();
    expect(await header.boundingBox()).toEqual(before);
    await expectNoHorizontalScroll(page);
    const signIn = header.getByRole('link', { name: 'Войти', exact: true });
    await expect(signIn).toHaveCSS('background-color', 'rgb(40, 34, 31)');
    await signIn.press('Enter');
    await expect(page).toHaveURL(/\/login\/?$/);
  });
});
