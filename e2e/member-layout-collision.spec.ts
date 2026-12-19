import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

if (process.env.E2E_NEW_BROWSER === 'webkit') test.use({ browserName: 'webkit' });
if (process.env.E2E_CHROMIUM_PATH) test.use({ launchOptions: { executablePath: process.env.E2E_CHROMIUM_PATH } });
test.beforeEach(({ baseURL }) => {
  test.skip(!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? '') || !!process.env.E2E_API_URL, 'Только локальная демо-сборка');
});

test('Уроки: колонка ученика не исчезает между временем и статусом при 768 и 1024 px', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/lessons');
  const pending = page.locator('.ll-fit .trk-lesson').filter({ hasText: 'Нужно подтвердить' }).first();
  await expect(pending).toBeVisible();
  for (const width of [768,1024,1440]) {
    await page.setViewportSize({ width, height: 560 });
    const dimensions = await pending.evaluate(el => {
      const row = el.getBoundingClientRect();
      const digits = el.querySelector('.lesson-when')!.getBoundingClientRect();
      const identity = el.querySelector('.trk-person-text')!.getBoundingClientRect();
      const state = el.querySelector('.trk-lesson-status')!.getBoundingClientRect();
      const actions = el.querySelector('.trk-lesson-actions')!.getBoundingClientRect();
      const overlap = Math.min(digits.bottom, identity.bottom) - Math.max(digits.top, identity.top) > 1
        && Math.min(digits.right, identity.right) - Math.max(digits.left, identity.left) > 1;
      return { overflow: el.scrollWidth - el.clientWidth, overlap, identity: identity.width, height: row.height, actions: actions.top - Math.max(digits.bottom,identity.bottom,state.bottom) };
    });
    expect(dimensions.height).toBeLessThan(350);
    expect(dimensions.identity).toBeGreaterThan(110);
    expect(dimensions.actions).toBeGreaterThanOrEqual(6);
    expect(dimensions.overlap).toBe(false);
    expect(dimensions.overflow).toBeLessThanOrEqual(1);
    await expectNoHorizontalScroll(page);
  }
  await pending.getByRole('link').press('Enter');
  await expect(page).toHaveURL(/\/tutor\/lessons\//);
});

test('В анкете длинное название диплома не сдвигает статус за границу', async ({ page }) => {
  await login(page, 'tutor');
  await page.evaluate(() => {
    const key = 'toprepet-mock-v5';
    const store = JSON.parse(localStorage.getItem(key) ?? '{}');
    const tutor = store.users.find((u: { id: string }) => u.id === store.sessionUserId);
    store.documents[tutor.tutorId][0].title = 'СинтетическоеНазваниеДиплома'.repeat(7);
    localStorage.setItem(key, JSON.stringify(store));
  });
  await page.goto('/tutor/profile');
  const row = page.locator('.p-owner-doclist > li').first();
  await expect(row).toContainText('СинтетическоеНазваниеДиплома');
  for (const width of [320,390,768,1024,1440]) {
    await page.setViewportSize({ width, height: 560 });
    expect(await row.evaluate(el => {
      const r = el.getBoundingClientRect();
      return [...el.children].every(c => c.getBoundingClientRect().right <= r.right + 1 && c.scrollWidth <= c.clientWidth + 1);
    })).toBe(true);
    await expectNoHorizontalScroll(page);
  }
});

test('Неделя: в узком окне для часов, минуты и стрелки хватает места, удаление не накрывает часы', async ({ page }) => {
  await login(page, 'tutor');
  await page.goto('/tutor/schedule');
  await page.getByRole('tab', { name: 'Неделя' }).click();
  const interval = page.locator('.ms-week-card .trk-interval').first();
  await expect(interval).toBeVisible();
  for (const width of [320,390,768,1024,1440]) {
    await page.setViewportSize({ width, height: 560 });
    const widths = await interval.evaluate(el => {
      const [first, second] = [...el.querySelectorAll('select')].map(e => e.getBoundingClientRect());
      const remove = el.querySelector('button')!.getBoundingClientRect();
      return [first.width, second.width, remove.left - second.right, el.scrollWidth - el.clientWidth];
    });
    expect(widths[0]).toBeGreaterThanOrEqual(78);
    expect(widths[1]).toBeGreaterThanOrEqual(78);
    expect(widths[2]).toBeGreaterThanOrEqual(3);
    expect(widths[3]).toBeLessThanOrEqual(1);
    await expectNoHorizontalScroll(page);
  }
  const times = interval.locator('select');
  await times.nth(1).selectOption('22:00');
  await expect(times.nth(1)).toHaveValue('22:00');
});

test('Даты: название месяца центрируется, изменения часов остаются доступны в коротком окне', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 440 });
  await login(page, 'tutor');
  await page.goto('/tutor/schedule');
  await page.getByRole('tab', { name: 'Даты' }).click();
  const title = page.locator('.ms-month-card .trk-month-title');
  await expect(title).toBeVisible();
  expect(await title.evaluate(e => {
    const r = e.getBoundingClientRect(), p = e.parentElement!.getBoundingClientRect();
    return Math.abs(r.x+r.width/2-p.x-p.width/2);
  })).toBeLessThan(2);
  await page.locator('.trk-month-day.today').click();
  await page.getByRole('button', { name: 'Заменить часы', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'С', exact: true })).toBeVisible();
  const save = page.getByRole('button', { name: 'Сохранить', exact: true });
  await save.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport();
  await expectNoHorizontalScroll(page);
});

test('Модерация: длинная анкета прокручивается внутри короткого окна, не скрывая действия и закрытие', async ({ page }) => {
  await login(page, 'admin');
  const specimen = 'ПроверкаДлинногоИмени'.repeat(6);
  await page.evaluate((name) => {
    const key = 'toprepet-mock-v5';
    const store = JSON.parse(localStorage.getItem(key) ?? '{}');
    const tutor = store.tutors.find((t: { status: string }) => t.status === 'published');
    Object.assign(tutor, { name, headline: 'Идентификатор'.repeat(80) });
    if (store.profiles[tutor.id]) Object.assign(store.profiles[tutor.id], { name, headline: tutor.headline });
    localStorage.setItem(key, JSON.stringify(store));
  }, specimen);
  await page.goto('/admin/profiles');
  await page.setViewportSize({ width: 320, height: 390 });
  const row = page.locator('.trk-admin-row').filter({ hasText: specimen });
  await row.click();
  const dialog = page.getByRole('dialog');
  const close = dialog.getByRole('button', { name: 'Закрыть', exact: true });
  const hide = dialog.getByRole('button', { name: 'Скрыть', exact: true });
  await expect(dialog.getByText(specimen, { exact: true })).toBeVisible();
  expect(await dialog.locator('.trk-modal-body').evaluate(body => body.scrollHeight - body.clientHeight)).toBeGreaterThan(30);
  await expect(close).toBeInViewport({ ratio: 1 });
  await expect(hide).toBeInViewport({ ratio: 1 });
  await hide.press('Enter');
  await expect(dialog.getByRole('textbox', { name: 'Комментарий для репетитора' })).toBeFocused();
  await expect(close).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Назад', exact: true })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
});
