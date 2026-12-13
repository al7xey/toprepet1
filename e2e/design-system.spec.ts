import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('единая шкала и перенос длинного заголовка в публичной части, входе и кабинете', async ({ page }) => {
  const size = page.viewportSize()!.width > 760 ? '28px' : '24px';
  for (const url of ['/help/', '/login', '/blog/', '/blog/admin/login/', '/me/lessons']) {
    if (url === '/me/lessons') await login(page, 'student');
    await page.goto(url);
    const heading = page.getByRole('heading', { level: 1 }).first();
    await expect(heading).toHaveCSS('font-size', size);
    await page.evaluate(() => document.fonts.ready);
    // Stress one unbroken identifier; overflow-x:clip on the document can mask it.
    const overflow = await heading.evaluate((el) => {
      el.textContent = 'Преподаватель'.repeat(10);
      const rect = el.getBoundingClientRect();
      return Math.max(el.scrollWidth - el.clientWidth, rect.right - document.documentElement.clientWidth, -rect.left);
    });
    expect(overflow, url).toBeLessThanOrEqual(1);
    await expectNoHorizontalScroll(page);
  }
});

test('редактор и обычный вход: различимая граница отдельно от фокуса', async ({ page }) => {
  for (const url of ['/login', '/blog/admin/login/']) {
    await page.goto(url);
    const blog = url.startsWith('/blog');
    const field = page.locator(blog ? '.blog-login input' : '.trk-input-box').first();
    await expect(field).toBeVisible();
    const edge = await field.evaluate((el, editor) => editor
      ? getComputedStyle(el).borderTopColor
      : getComputedStyle(el, '::after').boxShadow, blog);
    expect(edge).toContain('rgb(130, 139, 153)');
    await page.locator(blog ? '.blog-login input' : '.trk-input-box input').first().focus();
    await expect(field).toHaveCSS('outline-style', 'solid');
  }
});

test('порядковые номера не зависят от сигнала наблюдателя прокрутки', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    window.IntersectionObserver = class extends IntersectionObserver { override observe() {} };
  });
  await page.goto('/');
  const number = page.locator('#how .trh-steps > li > i').first();
  await expect(number).toBeVisible();
  await number.scrollIntoViewIfNeeded();
  await expect(number).toHaveCSS('opacity', '1');
});
