import { expect, test } from '@playwright/test';

test('аналитика только по выбору, страницы входа и восстановления не учитываются', async ({ page, baseURL }) => {
  const vendor: string[] = [];
  if (!baseURL || !/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/?$/.test(baseURL)) {
    test.skip(true, 'Только изолированное локальное демо');
    return;
  }
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'mc.yandex.ru') {
      vendor.push(url.pathname);
      return route.fulfill({ contentType: 'application/javascript', body:
        'window.requests = [...(window.ym?.a || [])]; window.ym = (...a) => window.requests.push(a);',
      });
    }
    if (url.hostname !== 'toprepet.ru') return route.abort();
    return route.fulfill({ response: await route.fetch({ url: new URL(url.pathname + url.search, baseURL).href }) });
  });
  await page.goto('https://toprepet.ru/');
  await expect(page.getByRole('complementary', { name: 'Настройки аналитики' })).toBeVisible();
  expect(vendor).toEqual([]);
  await page.getByRole('button', { name: 'Без аналитики' }).click();
  await page.reload();
  await expect(page.getByRole('complementary', { name: 'Настройки аналитики' })).toHaveCount(0);
  expect(vendor).toEqual([]);
  await page.goto('https://toprepet.ru/legal/cookies/');
  await page.getByRole('button', { name: 'Включить аналитику' }).click();
  await expect.poll(() => vendor.length).toBe(1);
  await page.getByRole('link', { name: 'Войти', exact: true }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByRole('link', { name: 'Забыли пароль?' }).click();
  await expect(page).toHaveURL(/\/reset-password/);
  const hits = await page.evaluate(() => (window as unknown as { requests?: unknown[][] }).requests ?? []);
  expect(JSON.stringify(hits)).not.toMatch(/login|reset-password|signup_submit|reset_request/);
  expect(vendor).toHaveLength(1);
  await page.goto('https://toprepet.ru/legal/cookies/');
  await page.getByRole('button', { name: 'Отключить аналитику' }).click();
  const after = vendor.length;
  await page.reload();
  await expect(page.getByText('Аналитика отключена.', { exact: true })).toBeVisible();
  expect(vendor).toHaveLength(after);
});
