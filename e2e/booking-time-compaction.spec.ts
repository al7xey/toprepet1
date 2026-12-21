import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, login } from './helpers';

const tutor = 'ekaterina-morozova';
const start = '2026-12-22T14:00:00.000Z';
const unavailable = '2026-12-22T14:37:00.000Z';
const booking = (time?: string) => '/book/' + tutor + '?' + new URLSearchParams({ kind: 'regular', ...(time ? { start: time } : {}) });

test.beforeEach(async ({ page }) => {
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

test('Слот из анкеты показан в итоге: «Изменить время» сохраняет выбор и открывает календарь', async ({ page, viewport }, info) => {
  await page.goto(booking(start));
  const main = page.getByRole('main');
  const review = main.getByRole('region', { name: 'Итог', exact: true });
  const calendar = main.getByRole('region', { name: 'Когда', exact: true });
  const edit = review.getByRole('button', { name: 'Изменить время', exact: true });
  const consent = review.getByRole('checkbox', { name: /Согласен/ });
  if (process.env.BOOKING_TIME_OBSERVE_BASELINE && process.env.BOOKING_TIME_PROOF) {
    await expect(calendar.getByRole('button', { name: '17:00', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({path: `${process.env.BOOKING_TIME_PROOF}/${info.project.name}-before.png`, animations: 'disabled'});
  }
  await expect(edit).toBeVisible({ timeout: 15_000 });
  await expect(calendar).toHaveCount(0);
  await expect(review).toContainText('17:00');
  await expect(review.locator('.trk-total')).toContainText(/1\s?200/);
  await expect(consent).not.toBeChecked();
  const bounds = await edit.evaluate(button => button.getBoundingClientRect().height);
  expect(bounds).toBeGreaterThanOrEqual(44);
  await expectNoHorizontalScroll(page);
  if (viewport?.width === 390 && viewport.height === 844) {
    await expect(review.locator('.p-book-compact-slot b')).toBeInViewport({ ratio: 1 });
    await expect(review.locator('.trk-total')).toBeInViewport({ ratio: 1 });
    const action = review.getByRole('button', { name: 'Записаться', exact: true });
    const firstViewport = await action.evaluate(button => {
      const box = button.getBoundingClientRect();
      const dock = document.querySelector('.trk-tabbar')?.getBoundingClientRect();
      const x = box.left + box.width / 2;
      return { height: box.height,
        hit: [box.top + 2, box.bottom - 2].every(y => button.contains(document.elementFromPoint(x, y))),
        aboveDock: box.bottom <= (dock?.top ?? innerHeight) };
    });
    expect(firstViewport).toMatchObject({ hit: true, aboveDock: true });
    expect(firstViewport.height).toBeGreaterThanOrEqual(44);
  }
  if (process.env.BOOKING_TIME_PROOF) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({path: `${process.env.BOOKING_TIME_PROOF}/${info.project.name}-after.png`, animations: 'disabled'});
  }
  if (viewport && viewport.width < 600) await edit.tap();
  else await edit.press('Enter');
  await expect(calendar).toBeFocused();
  await expect(calendar.getByRole('button', { name: '17:00', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(review).toContainText('17:00');
  if (process.env.BOOKING_TIME_PROOF) {
    await page.screenshot({path: `${process.env.BOOKING_TIME_PROOF}/${info.project.name}-edit.png`, animations: 'disabled'});
  }
  await calendar.getByRole('button', { name: '20:00', exact: true }).click();
  await expect(review).toContainText('20:00');
  await expect(calendar).toBeVisible();
  await expect(consent).not.toBeChecked();
});

test('Проверенный слот можно подтвердить не открывая календарь, но только после согласия', async ({ page }) => {
  await page.goto(booking(start));
  const review = page.getByRole('region', { name: 'Итог', exact: true });
  const calendar = page.getByRole('region', { name: 'Когда', exact: true });
  const edit = review.getByRole('button', { name: 'Изменить время', exact: true });
  const submit = review.getByRole('button', { name: 'Записаться', exact: true });
  await expect(edit).toBeVisible({ timeout: 15_000 });
  await submit.click();
  await expect(review.getByText('Подтвердите согласие', { exact: true })).toBeVisible();
  await expect(calendar).toHaveCount(0);
  await expect(page).not.toHaveURL(/\/done/);
  await review.locator('label.trk-check').click();
  await submit.click();
  await expect(page.getByRole('heading', { name: 'Запись подтверждена', exact: true })).toBeVisible();
  await expect(page.getByRole('main')).toContainText('17:00');
  await expect(page.getByRole('main')).toContainText(/1\s?200/);
});

test('Без слота, с недоступным слотом и при изменении длительности календарь открыт', async ({ page }) => {
  const calendar = page.getByRole('region', { name: 'Когда', exact: true });
  const edit = page.getByRole('button', { name: 'Изменить время', exact: true });
  await page.goto(booking());
  await expect(calendar.getByRole('button', { name: '17:00', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(edit).toHaveCount(0);
  await page.goto(booking(unavailable));
  await expect(calendar.getByText('Это время больше недоступно. Выберите другое.', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(edit).toHaveCount(0);
  await page.evaluate(tutor => {
    const key = 'toprepet-mock-v5';
    const db = JSON.parse(localStorage.getItem(key)!);
    db.tutors.find((row: { id: string }) => row.id === tutor).durations = [60, 45];
    localStorage.setItem(key, JSON.stringify(db));
  }, tutor);
  await page.goto(booking(start));
  await expect(edit).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('Длительность занятия', { exact: true }).selectOption('45');
  await expect(calendar.getByRole('tab', { selected: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.trk-summary')).toContainText('45 минут');
  await expect(edit).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test('Расписание сразу видно при пересечении с другим уроком ученика', async ({ page }) => {
  await seedOverlappingDemoLesson(page);
  await page.goto(booking(start));
  const calendar = page.getByRole('region', { name: 'Когда', exact: true });
  await expect(calendar.getByText('В это время у вас уже есть запись.', { exact: false })).toBeVisible({ timeout: 15_000 });
  await expect(calendar.getByRole('checkbox', { name: 'Всё равно записаться', exact: true })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Изменить время', exact: true })).toHaveCount(0);
});

test('409 ставшего недоступным слота возвращает календарь без потери согласия', async ({ page }, info) => {
  await page.goto(booking(start));
  await expect(page.getByRole('button', { name: 'Изменить время', exact: true })).toBeVisible({ timeout: 15_000 });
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
