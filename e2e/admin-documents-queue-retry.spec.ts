import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

test('при повторе загрузки документов фокус остаётся в очереди; повторный клик не отправляет ещё один запрос', async ({ page, baseURL }, info) => {
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  const api = process.env.E2E_API_URL;
  test.skip(!local.test(baseURL ?? '') || !local.test(api ?? ''), 'Только изолированный Django');
  await login(page, 'admin');
  let requests = 0;
  let hold = true;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(api + '/admin/documents', async route => {
    requests++;
    if (hold) return route.abort('failed');
    await gate;
    return route.continue();
  });
  await page.getByRole('link', { name: 'Документы', exact: true }).click();
  const heading = page.getByRole('heading', { name: 'Проверка документов', exact: true });
  const retry = page.getByRole('button', { name: 'Повторить', exact: true });
  await expect(retry).toBeVisible();
  hold = false;
  const count = requests;
  try {
    await retry.press('Enter');
    await expect.poll(() => requests).toBe(count + 1);
    if (process.env.ADMIN_QUEUE_CAPTURE) await page.screenshot({ path: info.outputPath('document-queue.png'), animations: 'disabled' });
    await expect(heading).toBeFocused({ timeout: 2000 });
    const refresh = page.getByRole('button', { name: /Обнов.*очеред/ });
    await expect(refresh).toBeDisabled();
    // Keyboard activation must also stay inert while the first retry is waiting.
    await refresh.press('Enter');
    await refresh.press('Space');
  } finally { release(); }
  await expect(retry).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Обновить очередь', exact: true })).toBeEnabled();
  expect(requests).toBe(count + 1);
  await expectNoHorizontalScroll(page);
});
