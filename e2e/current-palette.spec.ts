import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit')
  test.use({ browserName: 'webkit' });

const routes = {
  guest: [
    '/',
    '/teachers/',
    '/teachers/ekaterina-morozova/',
    '/for-repetitor/',
    '/help/',
    '/login',
    '/signup',
    '/reset-password',
    '/learn',
    '/assistant',
    '/blog/',
    '/blog/admin/login/',
  ],
  student: [
    '/me/account',
    '/me/notifications',
    '/me/lessons',
    '/me/requests',
    '/me/requests/new',
    '/me/chats',
    '/book/ekaterina-morozova?kind=regular',
  ],
  tutor: [
    '/tutor/profile',
    '/tutor/schedule',
    '/tutor/lessons',
    '/tutor/students',
    '/tutor/chats',
    '/tutor/reviews',
  ],
  admin: [
    '/admin/profiles',
    '/admin/reviews',
    '/admin/disputes',
    '/admin/cancellations',
  ],
} as const;

async function checkPalette(page: Page) {
  return page.evaluate(() => {
    const matches = (color: string) => color.match(/[\d.]+/g)?.map(Number);
    const isRetiredAccent = (color: string) => {
      const [r, g, b, a = 1] = matches(color) ?? [];
      return r === 242 && g === 106 && b === 46 && a === 1;
    };
    const isLegacyWarmPaint = (color: string) => {
      const [r, g, b, a = 1] = matches(color) ?? [];
      return (
        a > 0.9 &&
        r > g &&
        g > b &&
        r - b >= 65 &&
        (r + b) / 2 < 125 &&
        (g - b) / (r - b) >= 0.25 &&
        (g - b) / (r - b) <= 0.8
      );
    };
    const localName = (node: Element, label: string) =>
      label.trim().slice(0, 60) ||
      node.getAttribute('aria-label') ||
      node.className;
    const issues = new Set<string>();
    for (const element of document.querySelectorAll<HTMLElement>(
      '.tr :is(a,button,span,div,label,strong,b,small,p), .blog-root :is(a,button,span,div,label,strong,b,small,p)',
    )) {
      const box = element.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue;
      const style = getComputedStyle(element);
      if (style.visibility !== 'visible') continue;
      const label = Array.from(element.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join('')
        .trim();
      if (
        isRetiredAccent(style.backgroundColor) ||
        isLegacyWarmPaint(style.backgroundColor) ||
        (label && (isRetiredAccent(style.color) || isLegacyWarmPaint(style.color)))
      ) {
        issues.add('Устаревший тёплый цвет: ' + localName(element, label));
      }
      if (!label || element.closest('[aria-hidden=true]')) continue;
      // Look through transparent text wrappers but stop at their first solid surface.
      let background = style.backgroundColor;
      let current = element.parentElement;
      while (current && (matches(background)?.[3] ?? 1) === 0) {
        background = getComputedStyle(current).backgroundColor;
        current = current.parentElement;
      }
      if (
        isRetiredAccent(background) &&
        (style.color !== 'rgb(255, 255, 255)' ||
          parseFloat(style.fontSize) < 19 ||
          Number(style.fontWeight) < 700)
      ) {
        issues.add(
          'Текст на устаревшем цветовом акценте: ' +
            localName(element, label) +
            ' (' +
            [style.color, style.fontSize, style.fontWeight].join(', ') +
            ')',
        );
      }
    }
    return [...issues];
  });
}

for (const [role, pages] of Object.entries(routes)) {
  test('Цветовые роли: ' + role, async ({ page }) => {
    test.skip(
      Boolean(process.env.E2E_API_URL),
      'Матрица использует только демонстрационные данные',
    );
    test.setTimeout(150_000);
    if (role !== 'guest') await login(page, role);
    for (const route of pages) {
      await page.goto(route);
      await expect(
        page.locator('main:not(.trk-session-state)').first(),
      ).toBeVisible();
      await expect(page.locator('.trh-404'), route).toHaveCount(0);
      expect(await checkPalette(page), route).toEqual([]);
      await expectNoHorizontalScroll(page);
    }
  });
}

test('действующие семантические цвета шапки, холста и основного действия', async ({ page }) => {
  await page.goto('/');
  const search = page.locator('.sky-search button');
  await expect(search).toBeVisible();
  const theme = await search.evaluate(el => {
    const css = getComputedStyle(el);
    return { brand: css.getPropertyValue('--brand-graphite').trim(),
      action: css.getPropertyValue('--action-graphite').trim(),
      ink: css.color, paint: css.backgroundImage, panel: css.getPropertyValue('--panel').trim() };
  });
  expect(theme.brand).toBe('#303139');
  expect(theme.action).toBe('#303139');
  expect(theme.ink).toBe('rgb(255, 255, 255)');
  expect(theme.paint).toContain('rgb(72, 73, 82)');
  expect(theme.paint).toContain('rgb(36, 37, 44)');
  expect(theme.panel).toBe('linear-gradient(125deg,#ffffff80,#ffffff40)');
  await page.goto('/blog/admin/login/');
  const token = await page.locator('.blog-root').evaluate(el => getComputedStyle(el).getPropertyValue('--blog-accent').trim());
  expect(token).toBe('#303139');
});
