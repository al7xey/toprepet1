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
    const input = blog ? field : field.locator('input');
    const expectIdleEdge = async () => {
      if (blog) {
        await expect(field).toHaveCSS('border-top-style', 'solid');
        await expect(field).toHaveCSS('border-top-width', '1px');
        await expect(field).toHaveCSS('border-top-color', 'rgb(130, 139, 153)');
      } else {
        const edge = await field.evaluate(el => getComputedStyle(el, '::after').boxShadow);
        expect(edge).toMatch(/rgb\(130, 139, 153\) 0px 0px 0px 1px inset/);
      }
    };
    await expect(input).toBeVisible();
    await expectIdleEdge();
    await expect(field).not.toHaveCSS('outline-style', 'solid');
    const idle = (await field.boundingBox())!;
    await page.keyboard.press('Tab');
    await input.focus();
    await expect(input).toBeFocused();
    await expect(field).toHaveCSS('outline-style', 'solid');
    await expect(field).toHaveCSS('outline-width', '2px');
    expect(parseFloat(await field.evaluate(el => getComputedStyle(el).outlineOffset))).toBeGreaterThanOrEqual(2);
    const focused = (await field.boundingBox())!;
    expect([focused.width, focused.height]).toEqual([idle.width, idle.height]);
    await input.blur();
    await expectIdleEdge();
  }
});

test('три порядковых номера видны без сигнала наблюдателя прокрутки', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    window.IntersectionObserver = class extends IntersectionObserver { override observe() {} };
  });
  await page.goto('/');
  const guide = page.getByRole('region', { name: 'Как это работает', exact: true });
  const steps = guide.getByRole('list');
  await expect(steps.getByRole('listitem')).toHaveCount(3);
  const numbers = steps.locator('li > span[aria-hidden=true]');
  await expect(numbers).toHaveText(['1', '2', '3']);
  for (const number of await numbers.all()) {
    await number.scrollIntoViewIfNeeded();
    await expect(number).toBeInViewport({ ratio: 1 });
    expect(await number.evaluate(el => {
      for (let item: Element | null = el; item; item = item.parentElement) {
        const style = getComputedStyle(item);
        if (style.opacity !== '1' || style.visibility !== 'visible') return false;
      }
      return true;
    })).toBe(true);
  }
});
