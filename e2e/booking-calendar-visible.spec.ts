import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const tutor = 'ekaterina-morozova';
const start = '2026-12-22T14:00:00.000Z';
const unavailable = '2026-12-22T14:37:00.000Z';
const booking = (time?: string) => '/book/' + tutor + '?' + new URLSearchParams({ kind: 'regular', ...(time ? { start: time } : {}) });

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(Boolean(process.env.E2E_API_URL) || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL ?? ''), 'Локальные синтетические записи');
  const origin = new URL(baseURL!).origin;
  await page.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => route.abort());
  await page.clock.setFixedTime(new Date('2026-12-21T17:00:00Z'));
  await login(page, 'student');
});

async function seedOverlappingDemoLesson(page: Page) {
  // Seed the demo fixture before reopening the page, not a real booking.
  await page.evaluate(start => {
    const key = 'toprepet-mock-v5';
    const db = JSON.parse(localStorage.getItem(key)!);
    db.lessons.push({ ...db.lessons[0], id: 'test-time-conflict', status: 'confirmed', start,
      durationMin: 60, tutorId: 'another-demo-tutor', studentId: db.sessionUserId });
    localStorage.setItem(key, JSON.stringify(db));
  }, start);
}

test('Из анкеты выбранный слот сразу виден в календаре, кнопка заполняет ширину итога', async ({ page, viewport, baseURL }, info) => {
  const origin = new URL(baseURL!).origin;
  await page.goto('/teachers/' + tutor + '/');
  const profile = page.getByRole('region', { name: 'Расписание занятий', exact: true });
  const firstSlot = profile.getByRole('button', { name: '17:00', exact: true });
  const mobile = Boolean(viewport && viewport.width < 600);
  if (mobile) await page.getByRole('button', { name: 'Расписание', exact: true }).tap();
  if (mobile) await firstSlot.tap();
  else await firstSlot.click();
  const next = page.getByRole('link', { name: 'Записаться на урок', exact: true });
  const href = (await next.getAttribute('href'))!;
  expect(Date.parse(new URL(href, origin).searchParams.get('start')!)).toBe(Date.parse(start));
  await next.click();

  const main = page.getByRole('main');
  const review = main.getByRole('region', { name: 'Итог', exact: true });
  const calendar = main.getByRole('region', { name: 'Когда', exact: true });
  const reviewCard = main.locator('.trk-summary');
  const choices = main.locator('.p-book-choices');
  const chosen = calendar.getByRole('button', { name: '17:00', exact: true });
  const submit = review.getByRole('button', { name: 'Записаться', exact: true });
  const consent = review.getByRole('checkbox', { name: /Согласен/ });
  await expect(review).toContainText('17:00', { timeout: 15_000 });
  await expect(review.locator('.trk-total')).toContainText(/1\s?200/);
  const proof = process.env.BOOKING_CALENDAR_PROOF_DIR;
  const baseline = Boolean(process.env.BOOKING_CALENDAR_BASELINE);
  if (proof) {
    await page.evaluate(() => document.fonts.ready);
    if (baseline) await expect(review.getByRole('button', { name: 'Изменить время' })).toBeVisible();
    else await expect(chosen).toHaveAttribute('aria-pressed', 'true');
    await page.screenshot({path: `${proof}/${info.project.name}-entry.png`, animations:'disabled'});
  }
  const action = (await submit.boundingBox())!;
  const card = (await reviewCard.boundingBox())!;
  if (proof) {
    await submit.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.screenshot({path: `${proof}/${info.project.name}-confirm.png`, animations:'disabled'});
    console.log(JSON.stringify({ project: info.project.name, action, card, calendar: await calendar.count() }));
  }
  const reviewContent = (await review.locator('.trk-total').boundingBox())!;
  expect(Math.abs(action.x - reviewContent.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(action.width - reviewContent.width)).toBeLessThanOrEqual(2);
  expect(action.width).toBeLessThan(card.width);
  const reviewBounds = (await review.boundingBox())!;
  const mainBounds = (await main.boundingBox())!;
  if (mobile) expect(mainBounds.width - reviewBounds.width).toBeLessThan(35);
  else expect(reviewBounds.width).toBeLessThan(mainBounds.width * .65);
  expect(action.height).toBeGreaterThanOrEqual(44);
  await expect(chosen).toHaveAttribute('aria-pressed', 'true');
  await expect(consent).not.toBeChecked();
  if (!mobile) {
    const left = (await choices.boundingBox())!;
    const right = (await review.boundingBox())!;
    expect(left.x + left.width).toBeLessThan(right.x);
    expect(Math.abs(left.y - right.y)).toBeLessThan(2);
  }
  await expectNoHorizontalScroll(page);

  await calendar.getByRole('button', { name: '20:00', exact: true }).click();
  await expect(review).toContainText('20:00');
  await expect(consent).not.toBeChecked();
});

test('Выбранный слот подтверждается только после согласия', async ({ page }) => {
  await page.goto(booking(start));
  const review = page.getByRole('region', { name: 'Итог', exact: true });
  const calendar = page.getByRole('region', { name: 'Когда', exact: true });
  const submit = review.getByRole('button', { name: 'Записаться', exact: true });
  await expect(calendar.getByRole('button', { name: '17:00', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
  await submit.click();
  await expect(review.getByText('Подтвердите согласие', { exact: true })).toBeVisible();
  await expect(calendar).toBeVisible();
  await expect(page).not.toHaveURL(/\/done/);
  await review.locator('label.trk-check').click();
  await submit.click();
  await expect(page.getByRole('heading', { name: 'Запись подтверждена', exact: true })).toBeVisible();
  await expect(page.getByRole('main')).toContainText('17:00');
  await expect(page.getByRole('main')).toContainText(/1\s?200/);
});

test('Без слота, с недоступным слотом и при изменении длительности календарь открыт', async ({ page }) => {
  const calendar = page.getByRole('region', { name: 'Когда', exact: true });
  await page.goto(booking());
  await expect(calendar.getByRole('button', { name: '17:00', exact: true })).toBeVisible({ timeout: 15_000 });
  await page.goto(booking(unavailable));
  await expect(calendar.getByText('Это время больше недоступно. Выберите другое.', { exact: true })).toBeVisible({ timeout: 15_000 });
  await page.evaluate(tutor => {
    const key = 'toprepet-mock-v5';
    const db = JSON.parse(localStorage.getItem(key)!);
    db.tutors.find((row: { id: string }) => row.id === tutor).durations = [60, 45];
    localStorage.setItem(key, JSON.stringify(db));
  }, tutor);
  await page.goto(booking(start));
  await expect(calendar.getByRole('button', { name: '17:00', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
  await page.getByLabel('Длительность занятия', { exact: true }).selectOption('45');
  await expect(calendar.getByRole('tab', { selected: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.trk-summary')).toContainText('45 минут');
  await expectNoHorizontalScroll(page);
});

test('Расписание сразу видно при пересечении с другим уроком ученика', async ({ page }) => {
  await seedOverlappingDemoLesson(page);
  await page.goto(booking(start));
  const calendar = page.getByRole('region', { name: 'Когда', exact: true });
  await expect(calendar.getByText('В это время у вас уже есть запись.', { exact: false })).toBeVisible({ timeout: 15_000 });
  await expect(calendar.getByRole('checkbox', { name: 'Всё равно записаться', exact: true })).not.toBeChecked();
});

test('409 занятого слота возвращает к выбору времени без потери согласия', async ({ page }, info) => {
  await page.goto(booking(start));
  await expect(page.getByRole('region', { name: 'Когда', exact: true }).getByRole('button', { name: '17:00', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
  const review = page.getByRole('region', { name: 'Итог', exact: true });
  const consent = review.getByRole('checkbox', { name: /Согласен/ });
  await review.locator('label.trk-check').click();
  // The chosen slot is still in the future, but the demo's two-hour booking window has closed.
  await page.clock.setFixedTime(new Date('2026-12-22T13:00:00Z'));
  await review.getByRole('button', { name: 'Записаться', exact: true }).click();
  const calendar = page.getByRole('region', { name: 'Когда', exact: true });
  const warning = calendar.getByRole('alert').filter({ hasText: 'Это время уже занято. Выберите другое.' });
  await expect(warning).toBeVisible({ timeout: 15_000 });
  await expect(warning.locator('..')).toBeFocused();
  await expect(calendar.getByRole('button', { name: '20:00', exact: true })).toBeVisible();
  await expect(review).toContainText('Время не выбрано');
  await expect(consent).toBeChecked();
  await expect(page).not.toHaveURL(/\/done/);
  if (process.env.BOOKING_TIME_PROOF) {
    await page.screenshot({path: `${process.env.BOOKING_TIME_PROOF}/${info.project.name}-409.png`, animations: 'disabled'});
  }
});
