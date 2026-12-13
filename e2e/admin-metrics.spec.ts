import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('Метрики: клавиатурный повтор после обрыва и реальные числа после перезагрузки', async ({ page, baseURL }) => {
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  test.skip(!local.test(baseURL ?? '') || !local.test(process.env.E2E_API_URL ?? ''), 'Только локальный Django с синтетическими аккаунтами');
  const metricsUrl = process.env.E2E_API_URL! + '/admin/metrics';
  let calls = 0;
  await login(page, 'admin');
  await page.route(metricsUrl, route => ++calls === 1 ? route.abort('failed') : route.continue());
  await page.goto('/admin/metrics');
  const heading = page.getByRole('heading', { name: 'Метрики', exact: true });
  const retry = page.getByRole('button', { name: 'Повторить', exact: true });
  await expect(page.getByRole('alert')).toContainText('Что-то пошло не так');
  const [response] = await Promise.all([
    page.waitForResponse(metricsUrl),
    retry.press('Enter'),
  ]);
  expect(response.ok()).toBe(true);
  const { tutors } = await response.json() as { tutors: { published: number; readyNow: number } };
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('alert')).toHaveCount(0);

  const stats = page.getByRole('region', { name: 'Люди', exact: true });
  const published = stats.getByText('анкет опубликовано', { exact: true }).locator('..').locator('b');
  const ready = stats.getByText('готовы помочь сейчас', { exact: true }).locator('..').locator('b');
  await expect(published).toHaveText(String(tutors.published));
  await expect(ready).toHaveText(String(tutors.readyNow));
  await expectNoHorizontalScroll(page);
  const clipped = await stats.locator('.lh-stats span').evaluateAll(nodes =>
    nodes.filter(node => node.scrollWidth > node.clientWidth + 2).map(node => node.textContent));
  expect(clipped).toEqual([]);

  await page.reload();
  await expect(published).toHaveText(String(tutors.published));
  await expect(ready).toHaveText(String(tutors.readyNow));
  expect(calls).toBe(3);
  await expectNoHorizontalScroll(page);
});
