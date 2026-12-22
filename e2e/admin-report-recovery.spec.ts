import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('Жалобы: после потери подтверждения и в соседней вкладке виден сохранённый результат', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  const api = process.env.E2E_API_URL;
  test.skip(!local.test(baseURL ?? '') || !local.test(api ?? ''), 'Только изолированный Django с тестовым диалогом c-1');
  await login(page, 'student');
  await page.goto('/me/chats/c-1');
  await page.getByRole('button', { name: 'Пожаловаться на диалог' }).press('Enter');
  await page.getByLabel('Причина жалобы').fill('Прошу проверить сообщения в диалоге.');
  await page.getByRole('button', { name: 'Отправить жалобу' }).press('Enter');
  const id = await page.getByRole('dialog', { name: 'Жалоба отправлена' }).locator('b').innerText();

  await page.context().clearCookies();
  await login(page, 'admin');
  await page.goto('/admin/chat-reports');
  const query = page.getByLabel('Номер обращения');
  await query.fill(id);
  await query.press('Enter');
  await expect(page).toHaveURL(new RegExp('id=' + id));
  // The URL can update before the previous, unfiltered list is replaced.
  const numbers = page.locator('[data-report-number]');
  await expect(numbers).toHaveCount(1);
  await expect(numbers).toHaveText('Номер: ' + id);
  const report = page.locator('.trk-card').filter({ has: numbers.getByText(id, { exact: true }) });
  await page.route(api + '/admin/chat-reports/' + id, async route => {
    if (route.request().method() !== 'POST') return route.continue();
    await route.fetch();
    await route.abort('failed');
  }, { times: 1 });
  await report.getByRole('button', { name: 'Взять в работу' }).press('Enter');
  await expect(page.getByText(/^Номер: /)).toBeFocused();
  const second = await page.context().newPage();
  await second.goto(page.url());
  const confirm = second.getByRole('button', { name: 'Подтвердить нарушение' });
  await expect(confirm).toBeVisible();

  let checks = 0;
  await page.route(api + '/admin/chat-reports?id=' + id, async route => {
    if (++checks === 1) return route.abort('failed');
    await route.continue();
  });
  let requests = 0;
  let committed = '';
  await page.route(api + '/admin/chat-reports/' + id, async route => {
    if (route.request().method() !== 'POST') return route.continue();
    if (++requests === 3) {
      // Первые два запроса не дошли до сервера. В третий раз пропал только ответ.
      const response = await route.fetch();
      committed = (await response.json()).outcome;
    }
    await route.abort('failed');
  });
  const decline = page.getByRole('button', { name: 'Не подтвердить' });
  // Сверка недоступна, затем доступна, но решения ещё нет. Обе попытки ручные.
  for (const attempt of [1, 2]) {
    await decline.press('Enter');
    await page.getByRole('dialog').getByRole('button', { name: 'Сохранить решение' }).press('Enter');
    await expect.poll(() => checks).toBe(attempt);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(decline).toBeEnabled();
    await expect(page.getByText('В работе', { exact: true })).toBeVisible();
    expect(requests).toBe(attempt);
  }
  await decline.press('Enter');
    await page.getByRole('dialog').getByRole('button', { name: 'Сохранить решение' }).press('Enter');
  await expect.poll(() => committed).toBe('not_confirmed');
  const outcome = 'Нарушение не подтверждено';
  await expect(page.locator('main')).toContainText(outcome);
  await expect(decline).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText(/^Номер: /)).toBeFocused();
  await expect(page.getByText(/^Номер: /)).toBeInViewport();
  await expectNoHorizontalScroll(page);
  expect(requests).toBe(3);
  expect(checks).toBe(3);

  // Устаревший выбор в другой вкладке не должен заменять итог первого решения.
  await confirm.press('Enter');
  await second.getByRole('dialog').getByRole('button', { name: 'Сохранить решение' }).press('Enter');
  await expect(second.locator('main')).toContainText(outcome);
  await expect(confirm).toHaveCount(0);
  await second.close();
  await page.reload();
  await expect(page.locator('main')).toContainText(outcome);
  await page.getByRole('button', { name: 'Сбросить поиск' }).press('Enter');
  await page.getByRole('tab', { name: 'Рассмотренные' }).press('Enter');
  const card = page.locator('.trk-card').filter({ hasText: id });
  await expect(card).toContainText(outcome);
  await expectNoHorizontalScroll(page);
});
