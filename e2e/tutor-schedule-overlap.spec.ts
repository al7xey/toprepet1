import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });

test('Даты: позднее подтверждение выходного не отменяет особые часы соседнего дня', async ({ page, baseURL }, info) => {
  const local = /^http:\/\/127\.0\.0\.1:\d+$/;
  const api = process.env.E2E_API_URL;
  test.skip(!local.test(baseURL ?? '') || !local.test(api ?? ''), 'Только локальный стенд с тестовым расписанием');
  await login(page, 'tutor');
  await page.goto('/tutor/schedule');
  const dates = page.getByRole('tab', { name: 'Даты' });
  // The PostgreSQL fixture is shared by the five viewport projects.
  const widths = ['phone-compact', 'phone', 'tablet', 'laptop', 'desktop'];
  const firstDay = 8 + Math.max(0, widths.indexOf(info.project.name)) * 3;
  const first = page.locator('.trk-month-day').filter({ hasText: new RegExp(`^${firstDay}$`) });
  const second = page.locator('.trk-month-day').filter({ hasText: new RegExp(`^${firstDay + 1}$`) });
  const firstDateEnd = '-' + String(firstDay).padStart(2, '0');
  const save = page.getByRole('button', { name: 'Сохранить', exact: true });
  const normal = page.getByRole('button', { name: 'Как обычно', exact: true });
  const openMonth = async () => {
    await dates.press('Enter');
    await page.getByRole('button', { name: 'Следующий месяц' }).press('Enter');
  };
  await openMonth();
  await first.press('Enter');
  await page.getByRole('button', { name: 'Выходной', exact: true }).press('Enter');
  let resume!: () => void;
  const waiting = new Promise<void>(resolve => { resume = resolve; });
  // Ответ на первый день придёт после сохранения второго. База принимает обе правки сразу.
  let committed = false;
  let writes = 0;
  await page.route(api + '/tutor/schedule/exceptions/*', async route => {
    if (route.request().method() === 'PUT') writes++;
    if (committed || route.request().method() !== 'PUT' || !route.request().url().endsWith(firstDateEnd)) return route.continue();
    const response = await route.fetch();
    committed = response.ok();
    await waiting;
    await route.fulfill({ response });
  });
  await save.press('Enter');
  try {
    await expect.poll(() => committed).toBe(true);
    await second.press('Enter');
    await page.getByRole('button', { name: 'Заменить часы' }).press('Enter');
    await page.getByLabel('С', { exact: true }).selectOption('07:00');
    await save.press('Enter');
    await expect(second).toHaveAccessibleName(/часы изменены/);
    await expect(save).toBeDisabled();
    await first.press('Enter');
    await expect(page.getByRole('button', { name: 'Выходной', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(save).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('button', { name: 'Заменить часы' })).toBeDisabled();
    await expect(save).toBeDisabled();
  } finally { resume(); }
  await expect(first).toHaveAccessibleName(/выходной/);
  await expect(second).toHaveAccessibleName(/часы изменены/);
  await expect(page.getByRole('button', { name: 'Заменить часы' })).toBeEnabled();
  expect(writes).toBe(2);
  await page.getByRole('button', { name: 'Заменить часы' }).press('Enter');
  await page.getByLabel('С', { exact: true }).selectOption('06:00');
  await expect(save).toBeEnabled();
  await save.press('Enter');
  await expect(save).toBeDisabled();
  await expect(first).toHaveAccessibleName(/часы изменены/);
  await expect(second).toHaveAccessibleName(/часы изменены/);
  expect(writes).toBe(3);
  await expectNoHorizontalScroll(page);
  await page.reload();
  await openMonth();
  await expect(first).toHaveAccessibleName(/часы изменены/);
  await first.press('Enter');
  await expect(page.getByLabel('С', { exact: true })).toHaveValue('06:00');
  await expect(second).toHaveAccessibleName(/часы изменены/);
  await second.press('Enter');
  await expect(page.getByLabel('С', { exact: true })).toHaveValue('07:00');
  for (const day of [second, first]) {
    await day.press('Enter');
    await normal.press('Enter');
    await save.press('Enter');
    await expect(day).not.toHaveAccessibleName(/часы изменены|выходной/);
    await expect(save).toBeDisabled();
  }
});
