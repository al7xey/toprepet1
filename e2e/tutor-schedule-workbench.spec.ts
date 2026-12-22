import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_CHROMIUM_PATH) test.use({ launchOptions: { executablePath: process.env.E2E_CHROMIUM_PATH } });

test('Предложенный интервал заполняет только черновик, не пересекается с текущим и сохраняется после подтверждения', async ({ page, baseURL }) => {
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? '') || !!process.env.E2E_API_URL, 'Изоляция демоданных');
  await login(page, 'tutor');
  await page.goto('/tutor/schedule');
  await page.getByRole('tab', { name: 'Неделя', exact: true }).click();
  const day = page.locator('.trk-weekday').first();
  const times = day.locator('select');
  const suggested = day.getByRole('button', { name: 'Добавить время: 21:00–23:00', exact: true });
  await expect(suggested).toHaveText('Добавить время: 21:00–23:00');
  await expect(suggested.locator('svg,.i')).toHaveCount(0);
  await expect(times).toHaveCount(2);
  const preset = day.getByRole('button', { name: 'Другие интервалы', exact: true });
  await preset.press('Enter');
  await expect(preset).toHaveAttribute('aria-expanded', 'true');
  await expect(day.getByRole('button', { name: /Вечер/ })).toHaveCount(0); // 18:00–21:00 overlaps 17:00–21:00.
  await day.getByRole('button', { name: /Утро/ }).press('Enter');
  await expect(times).toHaveCount(4);
  await expect(times.nth(0)).toHaveValue('09:00');
  await expect(times.nth(1)).toHaveValue('12:00');
  await expect(times.nth(2)).toHaveValue('17:00');
  await expect(times.nth(3)).toHaveValue('21:00');
  await expect(page.getByText('Есть несохранённые изменения')).toBeVisible();
  await page.getByRole('button', { name: 'Сбросить изменения' }).click();
  await expect(times).toHaveCount(2);
  await preset.press('Enter');
  await day.getByRole('button', { name: /Утро/ }).press('Enter');
  await page.getByRole('button', { name: 'Сохранить расписание', exact: true }).press('Enter');
  await expect(page.getByText('Расписание сохранено', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('tab', { name: 'Неделя', exact: true }).click();
  await expect(times).toHaveCount(4);
  await expect(times.first()).toHaveValue('09:00');
  await expectNoHorizontalScroll(page);
});

test('Окна исключения оформлены так же; быстрое добавление не меняет другой день', async ({ page, baseURL }) => {
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? '') || !!process.env.E2E_API_URL, 'Изоляция демоданных');
  await login(page, 'tutor');
  await page.goto('/tutor/schedule');
  await page.getByRole('tab', { name: 'Даты', exact: true }).click();
  await page.locator('.trk-month-day.today').click();
  await page.getByRole('button', { name: 'Заменить часы', exact: true }).click();
  const ranges = page.locator('.trk-day-windows select');
  await expect(ranges).toHaveCount(2);
  await page.getByRole('button', { name: /^Добавить окошко: \d{2}:\d{2}–\d{2}:\d{2}$/ }).press('Enter');
  await expect(ranges).toHaveCount(4);
  await expectNoHorizontalScroll(page);
});
