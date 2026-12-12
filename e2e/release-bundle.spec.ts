import { expect, test } from '@playwright/test';

const origin = process.env.E2E_RELEASE_ORIGIN;

test('сборка HTTP обращается к проверенному API и не подменяет его демо при 503', async ({ page, baseURL }) => {
  test.skip(!origin, 'только проверка публикационной HTTP-сборки в изолированном CI');
  const app = new URL(baseURL!).origin;
  await page.context().route('**/*', async route => {
    const target = new URL(route.request().url());
    if (target.origin === app) return route.continue();
    if (target.origin !== origin) return route.abort();
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': app, 'Access-Control-Allow-Credentials': 'true' },
      json: { detail: 'Тестовый сбой API' },
    });
  });
  const catalog = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.origin === origin && url.pathname.replace(/\/$/, '') === '/tutors' && response.status() === 503;
  });
  await page.goto('/teachers/');
  await catalog;
  await expect(page.getByRole('button', { name: 'Повторить' })).toBeVisible();
  await expect(page.locator('a.tutor-card')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('toprepet-mock-v5'))).toBeNull();

  await page.goto('/login');
  await expect(page.locator('input[type=email]')).toBeVisible();
  await expect(page.getByText('Быстрый демо-вход')).toHaveCount(0);
});
