import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login, logout, expectProfileScheduleOpen } from './helpers';

const api = process.env.E2E_API_URL;
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;
test.use({ timezoneId: 'Pacific/Kiritimati', ...(process.env.E2E_NEW_BROWSER === 'webkit' ? { browserName: 'webkit' as const } : {}) });

test.beforeEach(async ({ baseURL, page }) => {
  test.skip(!loopback.test(baseURL ?? '') || (!!api && !loopback.test(api)), 'Только локальные тестовые данные');
  await page.context().route('**/*', route => [baseURL, api].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
  await login(page, 'tutor');
  await expect(page.getByRole('heading', {name:'Профиль',exact:true})).toBeVisible();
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
    await expect(page.getByRole('alert').filter({hasText:'сохранение расписания'})).toBeVisible();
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

test('особые часы: ошибка у неверного интервала исчезает после исправления, сброс не меняет дату', async ({ page }) => {
  await page.getByRole('tab', { name: 'Даты' }).click();
  await page.getByRole('button', { name: 'Следующий месяц' }).click();
  const day = page.locator('.trk-month-day').filter({ hasText: /^9$/ });
  await day.click();
  const save = page.getByRole('button', { name: 'Сохранить', exact: true });
  await page.getByRole('button', { name: 'Заменить часы' }).click();
  await page.getByRole('button', { name: 'Добавить окошко' }).click();
  const row = page.locator('.trk-window');
  const end = row.first().getByLabel('До', { exact: true });
  const start = row.last().getByLabel('С', { exact: true });
  await end.selectOption('09:00');
  // The text of a native select may be clipped even when there is no horizontal scroll.
  await page.evaluate(() => document.fonts.ready);
  const clipped = await row.locator('select').evaluateAll(fields => fields.some(field => {
    const select = field as HTMLSelectElement;
    const style = getComputedStyle(select);
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = style.font;
    return ctx.measureText(select.value).width > select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  }));
  expect(clipped).toBeFalsy();
  await expect(end).toHaveAccessibleDescription(/позже/, { timeout: 1500 });
  await expect(save).toBeDisabled();
  await end.selectOption('15:00');
  await expect(end).not.toHaveAttribute('aria-invalid', 'true');
  await expect(start).toHaveAccessibleDescription(/пересека/);
  await expect(save).toBeDisabled();
  await expectNoHorizontalScroll(page);
  await start.selectOption('15:00');
  await expect(row.locator('[aria-invalid=true]')).toHaveCount(0);
  await expect(save).toBeEnabled();
  await page.getByRole('button', { name: 'Как обычно', exact: true }).click();
  await expect(save).toBeDisabled();
  await expect(day).not.toHaveAccessibleName(/часы изменены/);
});

test('особые часы: после сохранения в обратном порядке нет ложных изменений, часы остаются после обновления', async ({ page }) => {
  const dates = page.getByRole('tab', { name: 'Даты' });
  const next = page.getByRole('button', { name: 'Следующий месяц' });
  const day = page.locator('.trk-month-day').filter({ hasText: /^10$/ });
  await dates.click();
  await next.click();
  await day.click();
  const save = page.getByRole('button', { name: 'Сохранить', exact: true });
  await page.getByRole('button', { name: 'Заменить часы' }).click();
  await page.getByRole('button', { name: 'Добавить окошко' }).click();
  const row = page.locator('.trk-window');
  await row.last().getByLabel('С', { exact: true }).selectOption('06:00');
  await row.last().getByLabel('До', { exact: true }).selectOption('08:00');
  await save.click();
  await expect(day).toHaveAccessibleName(/часы изменены/);
  await expect(save).toBeDisabled({ timeout: 1500 });
  await page.reload();
  await dates.click();
  await next.click();
  await day.click();
  await expect(row.first().getByLabel('С', { exact: true })).toHaveValue('06:00');
  await expect(row.last().getByLabel('С', { exact: true })).toHaveValue('10:00');
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Как обычно', exact: true }).click();
  await save.click();
  await expect(day).not.toHaveAccessibleName(/часы изменены/);
});

test('особые часы: ученик и репетитор видят одинаковое утро по МСК из другого часового пояса', async ({ page, browser, baseURL }) => {
  const offset = 2;
  const day = new Date(Date.now() + offset * 86400000);
  const number = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric' });
  const date = number.format(day);
  const selectDate = async () => {
    await page.getByRole('tab', { name: 'Даты' }).click();
    if (Number(date) < Number(number.format(new Date()))) await page.getByRole('button', { name: 'Следующий месяц' }).click();
    await page.locator('.trk-month-day').filter({ hasText: new RegExp('^' + date + '$') }).click();
  };
  await selectDate();
  const save = page.getByRole('button', { name: 'Сохранить', exact: true });
  await page.getByRole('button', { name: 'Заменить часы' }).click();
  await page.getByLabel('С', { exact: true }).selectOption('07:00');
  await page.getByLabel('До', { exact: true }).selectOption('11:00');
  await save.click();
  await expect(page.getByText('Сохранено', { exact: true })).toBeVisible();
  await page.reload();
  // The chosen calendar view persists in the URL; verify the saved date in the bookings view.
  await page.getByRole('tab', { name: 'Записи', exact: true }).click();
  await expect(page.locator('.trk-tt-row').nth(offset)).toContainText('07:00–11:00');
  const student = api ? await browser.newPage({ baseURL, viewport: page.viewportSize(), timezoneId: 'Pacific/Kiritimati' }) : page;
  try {
    if (!api) await logout(page);
    else await student.route('**/*', route => [baseURL, api].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    await login(student, 'student');
    await student.goto('/teachers/ekaterina-morozova/');
    await expectProfileScheduleOpen(student);
    const calendar = student.locator('.trh-pf-calendar');
    await calendar.getByRole('tab').filter({ has: student.locator('b').filter({ hasText: new RegExp('^' + date + '$') }) }).click({timeout: 5000});
    const times = calendar.locator('button.slot');
    await expect(times.first()).toBeVisible();
    const available = await times.allTextContents();
    expect(available.length).toBeGreaterThanOrEqual(3);
    expect(available.every(time => /^(07|08|09|10):00$/.test(time)), available.join(', ')).toBeTruthy();
    await expectNoHorizontalScroll(student);
  } finally {
    if (api) {
      await student.close();
      await selectDate();
      await page.getByRole('button', { name: 'Как обычно', exact: true }).click();
      await save.click();
      await expect(save).toBeDisabled();
    }
  }
});

test('даты: черновик особых часов не исчезает при сверке с неделей и записями', async ({ page }) => {
  test.skip(!!api, 'Локальная демоверсия с отдельным хранилищем');
  const dates = page.getByRole('tab', { name: 'Даты' });
  const next = page.getByRole('button', { name: 'Следующий месяц' });
  const day = page.locator('.trk-month-day').filter({ hasText: /^8$/ });
  const start = page.getByLabel('С', { exact: true });
  const save = page.getByRole('button', { name: 'Сохранить', exact: true });
  await dates.press('Enter');
  await next.press('Enter');
  await day.press('Enter');
  const label = (await day.getAttribute('aria-label')) ?? '';
  await page.getByRole('button', { name: 'Заменить часы' }).press('Enter');
  await start.selectOption('08:00');
  await expect(save).toBeEnabled();
  await page.getByRole('tab', { name: 'Неделя' }).press('Enter');
  await expect(page.getByLabel('Понедельник, начало').first()).toBeVisible();
  await expect(save).toBeHidden();
  await page.getByRole('tab', { name: 'Записи' }).press('Enter');
  await expect(page.locator('.trk-tt-row.today')).toBeVisible();
  await dates.press('Enter');
  // Saved hours are unchanged; the separate draft marker honestly identifies the unsaved date.
  await expect(day).toHaveAttribute('aria-label', label+', черновик');
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await expect(start).toHaveValue('08:00');
  await expect(save).toBeEnabled();
  await expectNoHorizontalScroll(page);
  await save.press('Enter');
  await expect(day).toHaveAccessibleName(/часы изменены/);
  await page.reload();
  await dates.press('Enter');
  await next.press('Enter');
  await day.press('Enter');
  await expect(start).toHaveValue('08:00');
  await expect(save).toBeDisabled();
});

test('даты: часы нельзя изменить до ответа на сохранение', async ({ page }) => {
  test.skip(!!api, 'Управляем временем ответа локальной демоверсии');
  await page.getByRole('tab', { name: 'Даты' }).click();
  await page.getByRole('button', { name: 'Следующий месяц' }).click();
  await page.locator('.trk-month-day').filter({ hasText: /^12$/ }).click();
  const mode = page.getByRole('button', { name: 'Заменить часы' });
  await mode.click();
  const from = page.getByLabel('С', { exact: true });
  const save = page.getByRole('button', { name: 'Сохранить', exact: true });
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await save.dispatchEvent('click');
  await expect(save).toBeDisabled({ timeout: 1000 });
  await expect(mode).toBeDisabled({ timeout: 1000 });
  await expect(from).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Добавить окошко' })).toBeDisabled();
  await page.clock.resume();
  await expect(mode).toBeEnabled();
  await expect(from).toBeEnabled();
  await expect(save).toBeDisabled();
});

test('настройка из профиля ведёт на редактируемую неделю, а не список записей', async ({page}) => {
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/tutor/account');
  const shortcut = page.getByRole('link', {name:'Настроить расписание'});
  await shortcut.click();
  const week = page.getByRole('tab', {name:'Неделя'});
  await expect(week).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Понедельник, начало').first()).toBeVisible();
  await page.reload();
  await expect(week).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', {name:'Даты'}).click();
  await page.goBack();
  await expect(shortcut).toBeVisible();
  await page.goto('/tutor/schedule');
  await expect(page.getByRole('tab', {name:'Записи'})).toHaveAttribute('aria-selected','true');
});

test('прошедшие часы сегодняшнего дня не обещаны как свободные слоты', async ({page}) => {
  test.skip(Boolean(api), 'Фиксированная дата проверяет синтетическое расписание');
  await page.clock.setFixedTime(new Date('2026-12-22T20:30:00Z')); // 23:30 МСК, вторник
  await page.reload();
  const actual = page.locator('.trk-tt-row.today .trk-tt-empty');
  await expect(actual).toHaveText('Часы работы: 17:00–21:00');
});
