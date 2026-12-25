import { expect, test } from '@playwright/test';
import { openProfileSchedule, login, expectNoHorizontalScroll } from './helpers';

test('Отключённое знакомство не становится платным уроком', async ({
  page,
}) => {
  await login(page, 'student');
  await page.goto('/teachers/ekaterina-morozova/');
  await openProfileSchedule(page);
  const oldLink = await page
    .locator('.trh-pf-booking')
    .getByRole('link', { name: /Бесплатное знакомство/ })
    .getAttribute('href');
  expect(oldLink).toContain('kind=intro');
  await page.evaluate(() => {
    const k = 'toprepet-mock-v5';
    const db = JSON.parse(localStorage.getItem(k)!);
    db.tutors.find(
      (t: { id: string }) => t.id === 'ekaterina-morozova',
    ).introMinutes = 0;
    localStorage.setItem(k, JSON.stringify(db));
  });
  await page.goto(oldLink!);
  await expect(
    page.getByText('Знакомство недоступно', { exact: true }),
  ).toBeVisible({ timeout: 10000 });
  await expect(
    page.getByRole('button', { name: 'Записаться', exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('.trk-total')).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  const back = page.getByRole('link', { name: 'К анкете', exact: true });
  await expect(back).toHaveCount(1);
  await back.press('Enter');
  await expect(page).toHaveURL(/teachers\/ekaterina-morozova/);
  const schedule=page.getByRole('button',{name:/^(Скрыть расписание|Расписание)$/});
  await expect(schedule).toBeVisible();
  if(await schedule.getAttribute('aria-expanded')==='false')await openProfileSchedule(page);

  await expect(
    page
      .locator('.trh-pf-booking')
      .getByRole('link', { name: 'Записаться на урок' }),
  ).toBeVisible();
});
test('Анкета и запись совпадают при единственной длительности 45 минут', async ({
  page,
}) => {
  await login(page, 'student');
  await page.evaluate(() => {
    const k = 'toprepet-mock-v5';
    const db = JSON.parse(localStorage.getItem(k)!);
    db.tutors.find(
      (t: { id: string }) => t.id === 'ekaterina-morozova',
    ).durations = [45];
    localStorage.setItem(k, JSON.stringify(db));
  });
  await page.goto('/teachers/ekaterina-morozova/');
  await openProfileSchedule(page);
  const offer = page.locator('.trh-pf-booking');
  await expect(offer).toContainText('45 минут');
  await expect(offer).toContainText('900 ₽');
  await offer.getByRole('link', { name: 'Записаться на урок' }).click();
  await expect(page.locator('.trk-summary .trk-rows')).toContainText(
    '45 минут',
    { timeout: 10000 },
  );
  await expect(page.locator('.trk-total')).toContainText('900 ₽');
  await expectNoHorizontalScroll(page);
  await page.locator('.slot:not([disabled])').first().click();
  await page.getByText('Согласен(на) с правилами').click();
  await page.getByRole('button', { name: 'Записаться', exact: true }).click();
  await expect(page).toHaveURL(/\/done/);
  const lesson = new URL(page.url()).searchParams.get('lesson');
  await page.reload();
  await expect(
    page.getByRole('link', { name: 'Открыть запись' }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      (id) =>
        JSON.parse(localStorage.getItem('toprepet-mock-v5')!).lessons.find(
          (l: { id: string }) => l.id === id,
        ),
      lesson,
    ),
  ).toMatchObject({ durationMin: 45, price: 900 });
});
