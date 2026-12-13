import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const api = process.env.E2E_API_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
test.use({ timezoneId: 'Pacific/Kiritimati', ...(process.env.E2E_NEW_BROWSER === 'webkit' ? { browserName: 'webkit' as const } : {}) });

test.beforeEach(async ({ baseURL, page }) => {
  test.skip(!loopback.test(baseURL ?? '') || (!!api && !loopback.test(api)), 'Только локальные тестовые данные');
  await page.context().route('**/*', route => [baseURL, api].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
  await login(page, 'tutor');
  await page.goto('/tutor/schedule');
  await expect(page.locator('.trk-tt-row.today')).toBeVisible();
  await expect(page.getByText('Время по МСК', { exact: true })).toBeVisible();
});

test('недельный черновик остаётся при сверке с записями, сброс отменяет правки', async ({ page }) => {
  const week = page.getByRole('tab', { name: 'Неделя' });
  await week.press('Enter');
  const start = page.getByLabel('Понедельник, начало').first();
  const original = await start.inputValue();
  const change = original === '17:00' ? '16:00' : '17:00';
  await start.selectOption(change);
  await page.getByRole('tab', { name: 'Записи' }).click();
  await expect(page.locator('.trk-tt-row.today')).toBeVisible();
  await week.click();
  await expect(start).toHaveValue(change, { timeout: 2500 });
  const reset = page.getByRole('button', { name: 'Сбросить изменения' });
  await reset.click();
  await expect(start).toHaveValue(original);
  await expect(reset).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test('неделя: после подтверждения нет несохранённых правок, данные остаются после обновления', async ({ page }) => {
  const week = page.getByRole('tab', { name: 'Неделя' });
  await week.click();
  const start = page.getByLabel('Понедельник, начало').first();
  const change = await start.inputValue() === '17:00' ? '16:00' : '17:00';
  await start.selectOption(change);
  const save = page.getByRole('button', { name: 'Сохранить расписание' });
  if (api) {
    await page.route(api + '/tutor/schedule', route => route.request().method() === 'PUT' ? route.abort() : route.continue());
    await save.click();
    await expect(page.getByText(/Проверьте соединение и попробуйте ещё раз/)).toBeVisible();
    await expect(start).toHaveValue(change);
    await expect(save).toBeEnabled();
    await page.unroute(api + '/tutor/schedule');
  }
  await save.click();
  await expect(page.getByText('Расписание сохранено', { exact: true })).toBeVisible();
  await expect(save).toBeDisabled({ timeout: 2500 });
  await expect(page.getByRole('button', { name: 'Сбросить изменения' })).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  await page.reload();
  await week.click();
  await expect(start).toHaveValue(change);
  await expect(save).toBeDisabled();
});

test('при переходе между месяцами старое число не редактируется; выходной сохраняется и снимается', async ({ page }) => {
  const dates = page.getByRole('tab', { name: 'Даты' });
  const next = page.getByRole('button', { name: 'Следующий месяц' });
  const day = page.locator('.trk-month-day').filter({ hasText: /^8$/ });
  const save = page.getByRole('button', { name: 'Сохранить', exact: true });
  await dates.click();
  await next.click();
  await day.click();
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await next.press('Enter');
  await expect(save).toHaveCount(0, { timeout: 2500 });
  await expect(page.getByText('Выберите дату', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Предыдущий месяц' }).click();
  await day.press('Enter');
  await page.getByRole('button', { name: 'Выходной', exact: true }).click();
  await save.click();
  await expect(day).toHaveAccessibleName(/выходной/);
  await page.reload();
  await dates.click();
  await next.click();
  await expect(day).toHaveAccessibleName(/выходной/);
  await day.click();
  await page.getByRole('button', { name: 'Как обычно', exact: true }).click();
  await save.click();
  await expect(day).not.toHaveAccessibleName(/выходной/);
  await expect(save).toBeDisabled();
  await expectNoHorizontalScroll(page);
  await page.reload();
  await dates.click();
  await next.click();
  await expect(day).toHaveAccessibleName(/есть время по расписанию|нет времени/);
});

test('ошибка интервала связана с полем, удаление добавленного интервала возвращает исходную неделю', async ({ page }) => {
  await page.getByRole('tab', { name: 'Неделя' }).click();
  const monday = page.locator('.trk-weekday').first();
  const start = monday.getByLabel('Понедельник, начало');
  const save = page.getByRole('button', { name: 'Сохранить расписание' });
  await expect(start).toHaveCount(1);
  await monday.getByRole('button', { name: 'Добавить время' }).click();
  await expect(start).toHaveCount(2);
  await start.last().selectOption('20:00');
  await expect(start.last()).toHaveAccessibleDescription(/интервалы пересекаются/);
  await expect(save).toBeDisabled();
  await expectNoHorizontalScroll(page);
  await start.last().selectOption('21:00');
  await expect(monday.getByRole('alert')).toHaveCount(0);
  await expect(save).toBeEnabled();
  await monday.getByRole('button', { name: 'Понедельник: убрать интервал' }).last().click();
  await expect(start).toHaveCount(1);
  await expect(save).toBeDisabled();
});

test('новый рабочий интервал в выходной можно открыть и убрать после перезагрузки', async ({ page }) => {
  const week = page.getByRole('tab', { name: 'Неделя' });
  const sunday = page.locator('.trk-weekday').last();
  const start = sunday.getByLabel('Воскресенье, начало');
  const save = page.getByRole('button', { name: 'Сохранить расписание' });
  await week.click();
  await expect(sunday.getByText('Выходной')).toBeVisible();
  await sunday.getByRole('button', { name: 'Добавить время' }).click();
  await start.selectOption('18:00');
  await save.click();
  await expect(page.getByText('Расписание сохранено', { exact: true })).toBeVisible();
  await page.reload();
  await week.click();
  await expect(start).toHaveValue('18:00');
  await sunday.getByRole('button', { name: 'Воскресенье: убрать интервал' }).click();
  await save.click();
  await expect(page.getByText('Расписание сохранено', { exact: true })).toBeVisible();
  await page.reload();
  await week.click();
  await expect(sunday.getByText('Выходной')).toBeVisible();
  await expect(start).toHaveCount(0);
  await expect(save).toBeDisabled();
  await expectNoHorizontalScroll(page);
});
