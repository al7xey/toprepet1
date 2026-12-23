import { test, expect } from '@playwright/test';
import { expectNoHorizontalScroll } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('На коротком горизонтальном экране все четыре входа доступны без прокрутки', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 360 });
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Помощь с учёбой' });
  await expect(nav.getByRole('link')).toHaveCount(3);
  for (const item of [page.getByRole('button', { name: 'Найти репетитора' }), ...await nav.getByRole('link').all()]) {
    await expect(item).toBeInViewport({ ratio: 1 });
    expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await expectNoHorizontalScroll(page);
  await nav.getByRole('link', { name: /^Тестирование/ }).click();
  await expect(page).toHaveURL(/\/learn\/?$/);
});

test('На 320 px обе роли регистрации однострочные, область нажатия сохранена', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/signup');
  for (const name of ['Хочу преподавать', 'Хочу учиться']) {
    const tab = page.getByRole('tab', { name, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(tab.locator('svg')).toHaveCount(0);
    const size = await tab.evaluate(el => {
      const text = document.createRange();
      text.selectNodeContents(el);
      const rects = [...text.getClientRects()].filter(r => r.width > 0);
      return { top: Math.min(...rects.map(r => r.top)), bottom: Math.max(...rects.map(r => r.bottom)), box: el.getBoundingClientRect().height };
    });
    expect(size.bottom - size.top).toBeLessThan(26);
    expect(size.box).toBeGreaterThanOrEqual(44);
  }
  await expectNoHorizontalScroll(page);
  const login = page.getByRole('main').getByRole('link', { name: 'Войти', exact: true });
  await expect(login).toHaveCSS('text-decoration-line', 'underline');
  await login.click();
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
});
