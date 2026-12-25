import { expect, test } from '@playwright/test';
import { login } from './helpers';

const sizes = [[320,568], [390,844], [768,1024], [1440,900], [844,390]] as const;
for (const [width, height] of sizes) {
  test(`Несуществующие страницы не оставляют пустой экран: ${width}×${height}`, async ({ page, baseURL }) => {
    const local = /^http:\/\/127\.0\.0\.1:\d+$/;
    test.skip(!local.test(baseURL ?? ''), 'Только локальный стенд');
    const origins = new Set([new URL(baseURL!).origin]);
    if (local.test(process.env.E2E_API_URL ?? '')) origins.add(new URL(process.env.E2E_API_URL!).origin);
    await page.route(url => url.protocol.startsWith('http') && !origins.has(url.origin), route => route.abort());
    await page.setViewportSize({ width, height });
    for (const route of ['/missing-path-fixture/', '/blog/admin/missing-path-fixture/']) {
      await page.goto(route);
      const main = page.getByRole('main');
      await expect(main).toHaveCount(1);
      const card = main.locator('.tr-route-card');
      await expect(card.getByRole('heading', { name: 'Страница не найдена', level: 1 })).toBeVisible();
      const action = card.getByRole('link', { name: 'На главную', exact: true });
      await expect(card.getByRole('link')).toHaveCount(1);
      await expect(action).toBeInViewport({ ratio: 1 });
      const { x, y, width: cardWidth, height: cardHeight } = (await card.boundingBox())!;
      expect(x).toBeGreaterThanOrEqual(12);
      expect(x + cardWidth).toBeLessThanOrEqual(width - 12);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y + cardHeight).toBeLessThanOrEqual(height);
      expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await action.focus();
      await page.keyboard.press('Enter');
      await expect.poll(() => new URL(page.url()).pathname).toBe('/');
      await expect(page.getByRole('heading', { name: 'Найдите своего репетитора', exact: true })).toBeVisible();
    }
  });
}

test('Урок: одинаковый безопасный выход для запрета и отсутствия, повтор только при временной ошибке', async ({page, baseURL}) => {
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  const api = process.env.E2E_API_URL;
  test.skip(!api || !local.test(api) || !local.test(baseURL ?? ''), 'Только изолированный Django');
  for (const role of ['student', 'tutor'] as const) {
    await login(page, role);
    const base = role === 'student' ? '/me' : '/tutor';
    const target = api + '/lessons/missing-route-fixture';
    let status = 403;
    let requests = 0;
    await page.route(target, route => {
      requests++;
      return route.fulfill({ status, json: { message: 'Не показывать служебные сведения' } });
    });
    for (status of [403, 404]) {
      await page.goto(base + '/lessons/missing-route-fixture');
      await expect(page.getByRole('heading', { name: 'Урок недоступен', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Повторить', exact: true })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'К моим урокам', exact: true })).toHaveAttribute('href', base + '/lessons');
      await expect(page.getByRole('main')).not.toContainText('Не показывать служебные сведения');
    }
    status = 503;
    await page.goto(base + '/lessons/missing-route-fixture');
    const retry = page.getByRole('button', { name: 'Повторить', exact: true });
    await expect(retry).toBeVisible();
    status = 404;
    await retry.click();
    await expect(page.getByRole('heading', { name: 'Урок недоступен', exact: true })).toBeVisible();
    expect(requests).toBe(4);
    await page.getByRole('link', { name: 'К моим урокам', exact: true }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(base + '/lessons');
    await page.unroute(target);
    // Session and cookies are intentionally isolated when switching roles.
    await page.context().clearCookies();
  }
});
